import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { expect, it } from "vitest";
import type { Transcript } from "../../../../src/shared/contracts/transcriptions.ts";
import { openDatabase } from "../../../../src/server/db/database.ts";
import { createMediaLibrary } from "../../../../src/server/media/library.ts";
import { createMediaTools } from "../../../../src/server/media-tools/tools.ts";
import { recordingOverviews } from "../../../../src/server/overview/overview.schema.ts";
import { createOverviews } from "../../../../src/server/overview/overviews.ts";
import { summaryBasis } from "../../../../src/server/overview/summary-basis.ts";
import { createTranscriptions } from "../../../../src/server/transcriptions/jobs.ts";
import { createTranslations } from "../../../../src/server/translations/jobs.ts";
import { openLegacyDatabase } from "../../../helpers/legacy-database.ts";
import { timedWords } from "../../../helpers/timed-words.ts";

const transcript: Transcript = {
  language: "en",
  words: [
    ...timedWords(0, 900, "Welcome everyone."),
    ...timedWords(1000, 1900, "Thanks for having me.").map((word) => ({ ...word, speaker: 1 })),
    ...timedWords(2000, 2900, "Let us begin.").map((word) => ({ ...word, speaker: 2 })),
  ],
  speakers: [{ id: 1, name: "Anna" }],
};

it("keeps summaries written from the unchanged transcript up to date and leaves the rest unverified when upgrading", async () => {
  const directory = mkdtempSync(join(tmpdir(), "movo-summary-basis-migration-"));
  const path = join(directory, "app.sqlite");
  const unchanged = "11111111-1111-4111-8111-111111111111";
  const edited = "22222222-2222-4222-8222-222222222222";
  const transcribedAgain = "33333333-3333-4333-8333-333333333333";
  const renamed = "44444444-4444-4444-8444-444444444444";
  const cancelled = "55555555-5555-4555-8555-555555555555";
  try {
    const legacy = openLegacyDatabase(directory, path, 34);
    try {
      const insertMedia = legacy.prepare(
        "insert into media_items (id, title, original_name, kind, content_type, byte_size, duration_seconds, imported_at) values (?, 'Meeting', 'original.wav', 'audio', 'audio/wav', 100, 3, 1)",
      );
      const insertJob = legacy.prepare(
        "insert into transcription_jobs (media_id, model_id, status, phase, transcript, revision, result_revision, created_at, updated_at) values (?, 'parakeet-ultra-q8', 'completed', 'finished', ?, ?, ?, 1, ?)",
      );
      const insertSummary = legacy.prepare(
        "insert into recording_overviews (media_id, summary, key_points, summary_source, summary_revision, summary_result_revision, summary_updated_at, updated_at) values (?, 'Anna joins the meeting.', '[]', 'edited', 3, 1, 2, 2)",
      );
      const maria = { ...transcript, speakers: [{ id: 1, name: "Maria" }] };
      for (const [id, saved, revision, resultRevision, updatedAt] of [
        [unchanged, transcript, 3, 1, 1],
        [edited, transcript, 4, 1, 3],
        [transcribedAgain, transcript, 5, 5, 3],
        [renamed, maria, 3, 1, 3],
        [cancelled, transcript, 3, 1, 3],
      ] as const) {
        insertMedia.run(id);
        insertJob.run(id, JSON.stringify(saved), revision, resultRevision, updatedAt);
        insertSummary.run(id);
      }
    } finally {
      legacy.close();
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const database = yield* openDatabase(path);
          const config = { dataDirectory: directory };
          const tools = createMediaTools(config);
          const library = createMediaLibrary(database, directory, () => tools.resolve("ffprobe"));
          const overviews = createOverviews(database, {
            library,
            transcriptions: createTranscriptions(database, config, tools, {
              check: () => Effect.void,
              transcribe: () => Effect.never,
            }),
            translations: createTranslations(database),
          });
          const saved = database
            .select({ basis: recordingOverviews.summaryBasis })
            .from(recordingOverviews)
            .where(eq(recordingOverviews.mediaId, unchanged))
            .get();
          expect(saved?.basis).toEqual(summaryBasis(transcript));
          expect((yield* overviews.get(unchanged)).stale).toBeNull();
          for (const id of [edited, renamed, cancelled])
            expect((yield* overviews.get(id)).stale).toEqual({ reason: "unverified" });
          expect((yield* overviews.get(transcribedAgain)).stale).toEqual({
            reason: "transcribed-again",
          });
        }),
      ),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

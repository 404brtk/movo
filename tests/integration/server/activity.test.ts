import { Effect, Schema } from "effect";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { readActivity } from "../../../src/server/activity.ts";
import { transcriptCorrections } from "../../../src/server/corrections/corrections.schema.ts";
import { openDatabase, type AppDatabase } from "../../../src/server/db/database.ts";
import { downloadJobs } from "../../../src/server/downloads/downloads.schema.ts";
import { createApp } from "../../../src/server/http/app.ts";
import { mediaItems } from "../../../src/server/media/media.schema.ts";
import { transcriptionJobs } from "../../../src/server/transcriptions/transcriptions.schema.ts";
import { translations } from "../../../src/server/translations/translations.schema.ts";
import { Activity } from "../../../src/shared/contracts/activity.ts";

const withDatabase = (test: (database: AppDatabase) => Promise<void>) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const database = yield* openDatabase(":memory:");
        yield* Effect.promise(() => test(database));
      }),
    ),
  );

function addRecordings(database: AppDatabase, ids: readonly string[]) {
  database
    .insert(mediaItems)
    .values(
      ids.map<typeof mediaItems.$inferInsert>((id) => ({
        id,
        title: id,
        originalName: `${id}.wav`,
        kind: "audio",
        contentType: "audio/wav",
        byteSize: 1,
        durationSeconds: 1,
        importedAt: 1,
      })),
    )
    .run();
}

describe("background activity", () => {
  it("counts only queued and running work of each kind", () =>
    withDatabase(async (database) => {
      addRecordings(database, ["queued", "running", "done"]);
      database
        .insert(transcriptionJobs)
        .values(
          (["queued", "running", "completed"] as const).map((status, index) => ({
            mediaId: ["queued", "running", "done"][index] ?? "",
            modelId: "parakeet",
            status,
            phase: "queued" as const,
            createdAt: 1,
            updatedAt: 1,
          })),
        )
        .run();
      database
        .insert(downloadJobs)
        .values(
          (["queued", "failed", "interrupted"] as const).map((status, index) => ({
            id: `download-${index}`,
            url: `https://example.com/${index}`,
            status,
            phase: "queued" as const,
            createdAt: 1,
            updatedAt: 1,
          })),
        )
        .run();
      database
        .insert(translations)
        .values({
          mediaId: "queued",
          language: "pl",
          attempt: "translation",
          modelId: "model",
          modelName: "Model",
          scope: "all",
          fresh: true,
          status: "running",
          done: 0,
          total: 1,
          queuedAt: 1,
          sourceRevision: 0,
        })
        .run();
      database
        .insert(transcriptCorrections)
        .values({
          attempt: "correction",
          mediaId: "done",
          status: "completed",
          done: 1,
          total: 1,
          queuedAt: 1,
        })
        .run();
      expect(readActivity(database)).toEqual({
        transcriptions: 2,
        downloads: 1,
        translations: 1,
        corrections: 0,
      });
    }));

  it("serves the counts uncached over the local HTTP interface", () =>
    withDatabase(async (database) => {
      const response = await createApp(database, {
        dataDirectory: tmpdir(),
        ffprobePath: "ffprobe",
      }).request("http://127.0.0.1:4310/api/activity");
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(Schema.decodeUnknownSync(Activity)(await response.json())).toEqual({
        transcriptions: 0,
        downloads: 0,
        translations: 0,
        corrections: 0,
      });
    }));
});

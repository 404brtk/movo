import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import {
  readSpeakerModelId,
  readTranscriptionModelId,
} from "../../../../src/server/models/settings.ts";
import { transcriptionJobs } from "../../../../src/server/transcriptions/transcriptions.schema.ts";
import { openLegacyDatabase } from "../../../helpers/legacy-database.ts";
import { openTestDatabase } from "../../../helpers/test-database.ts";

it.for([
  { retired: "sortformer-4spk-q8", replacement: "nemotron-3-diarization-q8" },
  { retired: "pyannote-wespeaker", replacement: "pyannote-campplus" },
])(
  "replaces $retired in saved choices and keeps it as the author of old transcripts",
  async ({ retired, replacement }) => {
    const directory = await mkdtemp(join(tmpdir(), "movo-model-migration-"));
    onTestFinished(() =>
      rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }),
    );
    const legacy = openLegacyDatabase(directory, join(directory, "app.sqlite"), 37);
    const addMedia = legacy.prepare(
      "insert into media_items (id, title, original_name, kind, content_type, byte_size, duration_seconds, imported_at) values (?, 'Existing', 'existing.wav', 'audio', 'audio/wav', 100, 1, 1)",
    );
    const addJob = legacy.prepare(
      "insert into transcription_jobs (media_id, model_id, speaker_model_id, result_speaker_model_id, status, phase, transcript, created_at, updated_at) values (?, 'parakeet-ultra-q8', ?, ?, ?, ?, ?, 1, 1)",
    );
    try {
      legacy
        .prepare("insert into model_settings (id, speaker_model_id) values (1, ?)")
        .run(retired);
      for (const id of ["done", "waiting"]) addMedia.run(id);
      const transcript = JSON.stringify({ language: null, words: [] });
      addJob.run("done", retired, retired, "completed", "finished", transcript);
      addJob.run("waiting", retired, null, "queued", "queued", null);
    } finally {
      legacy.close();
    }
    const { database, close } = await openTestDatabase(directory);
    try {
      expect(readSpeakerModelId(database)).toBe(replacement);
      expect(readTranscriptionModelId(database)).toBe("parakeet-ultra-q8");
      expect(
        database
          .select({
            mediaId: transcriptionJobs.mediaId,
            speakerModelId: transcriptionJobs.speakerModelId,
            resultModelId: transcriptionJobs.resultModelId,
            resultSpeakerModelId: transcriptionJobs.resultSpeakerModelId,
          })
          .from(transcriptionJobs)
          .orderBy(transcriptionJobs.mediaId)
          .all(),
      ).toEqual([
        {
          mediaId: "done",
          speakerModelId: replacement,
          resultModelId: "parakeet-ultra-q8",
          resultSpeakerModelId: retired,
        },
        {
          mediaId: "waiting",
          speakerModelId: replacement,
          resultModelId: null,
          resultSpeakerModelId: null,
        },
      ]);
    } finally {
      await close();
    }
  },
);

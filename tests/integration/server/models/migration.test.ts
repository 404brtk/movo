import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { readSpeakerModelId } from "../../../../src/server/models/settings.ts";
import { transcriptionJobs } from "../../../../src/server/transcriptions/transcriptions.schema.ts";
import { openLegacyDatabase } from "../../../helpers/legacy-database.ts";
import { openTestDatabase } from "../../../helpers/test-database.ts";

it("keeps transcripts and turns speaker labels off when their model is no longer offered", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-model-migration-"));
  onTestFinished(() =>
    rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }),
  );
  const transcript = {
    language: null,
    words: [{ startMs: 0, endMs: 500, text: "Hello", speaker: 1 }],
  };
  const device = JSON.stringify({ backend: "cpu", name: "Test CPU" });
  const legacy = openLegacyDatabase(directory, join(directory, "app.sqlite"), 37);
  try {
    legacy.exec(`
      insert into model_settings (id, speaker_model_id) values (1, 'sortformer-4spk-q8');
      insert into media_items (id, title, original_name, kind, content_type, byte_size, duration_seconds, imported_at)
        values ('done', 'Existing', 'existing.wav', 'audio', 'audio/wav', 100, 1, 1);
      insert into transcription_jobs (media_id, model_id, speaker_model_id, speaker_device, result_speaker_model_id, result_speaker_device, status, phase, transcript, created_at, updated_at)
        values ('done', 'parakeet-ultra-q8', 'sortformer-4spk-q8', '${device}', 'sortformer-4spk-q8', '${device}', 'completed', 'finished', '${JSON.stringify(transcript)}', 1, 1);
    `);
  } finally {
    legacy.close();
  }
  const { database, close } = await openTestDatabase(directory);
  try {
    expect(readSpeakerModelId(database)).toBeNull();
    expect(database.select().from(transcriptionJobs).get()).toMatchObject({
      transcript,
      resultModelId: "parakeet-ultra-q8",
      speakerModelId: null,
      speakerDevice: null,
      resultSpeakerModelId: null,
      resultSpeakerDevice: null,
    });
  } finally {
    await close();
  }
});

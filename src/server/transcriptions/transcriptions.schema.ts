import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import {
  ResultSpeakerModelId,
  SpeakerModelId,
  TranscriptionModelId,
} from "../../shared/contracts/models.ts";
import {
  transcriptChangeKinds,
  transcriptChangeSources,
  transcriptionPhases,
  transcriptionStates,
  type Transcript,
  type TranscriptionDevice,
  type TranscriptPatch,
} from "../../shared/contracts/transcriptions.ts";
import { transcriptVersions } from "../../shared/contracts/translations.ts";
import { mediaItems } from "../media/media.schema.ts";

export const transcriptionJobs = sqliteTable(
  "transcription_jobs",
  {
    mediaId: text("media_id")
      .primaryKey()
      .references(() => mediaItems.id),
    modelId: text("model_id", { enum: TranscriptionModelId.literals }).notNull(),
    resultModelId: text("result_model_id", { enum: TranscriptionModelId.literals }),
    speakerModelId: text("speaker_model_id", { enum: SpeakerModelId.literals }),
    resultSpeakerModelId: text("result_speaker_model_id", { enum: ResultSpeakerModelId.literals }),
    status: text("status", { enum: transcriptionStates }).notNull(),
    phase: text("phase", { enum: transcriptionPhases }).notNull(),
    phaseProgress: integer("phase_progress"),
    transcript: text("transcript", { mode: "json" }).$type<Transcript>(),
    revision: integer("revision").notNull().default(0),
    resultRevision: integer("result_revision").notNull().default(0),
    device: text("device", { mode: "json" }).$type<TranscriptionDevice>(),
    speakerDevice: text("speaker_device", { mode: "json" }).$type<TranscriptionDevice>(),
    resultDevice: text("result_device", { mode: "json" }).$type<TranscriptionDevice>(),
    resultSpeakerDevice: text("result_speaker_device", {
      mode: "json",
    }).$type<TranscriptionDevice>(),
    error: text("error"),
    cleanupError: text("cleanup_error"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("transcription_queue_order").on(table.status, table.updatedAt)],
);

export const transcriptChanges = sqliteTable(
  "transcript_changes",
  {
    mediaId: text("media_id")
      .notNull()
      .references(() => transcriptionJobs.mediaId),
    version: text("version", { enum: transcriptVersions }).notNull(),
    revision: integer("revision").notNull(),
    kind: text("kind", { enum: transcriptChangeKinds }).notNull(),
    source: text("source", { enum: transcriptChangeSources }).notNull(),
    restoredRevision: integer("restored_revision"),
    patch: text("patch", { mode: "json" }).$type<TranscriptPatch>().notNull(),
    modelName: text("model_name"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.mediaId, table.version, table.revision] })],
);

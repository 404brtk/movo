import {
  defaultTranscriptionModelId,
  type SpeakerModelId,
  type TranscriptionModelId,
} from "../../shared/contracts/models.ts";
import type { AppDatabase } from "../db/database.ts";
import { modelSettings } from "./models.schema.ts";

type SettingsReader = Pick<AppDatabase, "select">;
type SettingsWriter = Pick<AppDatabase, "insert">;

const readSettings = (database: SettingsReader) => database.select().from(modelSettings).get();

const saveSettings = (
  database: SettingsWriter,
  changes: Partial<Omit<typeof modelSettings.$inferInsert, "id">>,
) =>
  database
    .insert(modelSettings)
    .values({ id: 1, ...changes })
    .onConflictDoUpdate({ target: modelSettings.id, set: changes })
    .run();

export const readTranscriptionModelId = (database: SettingsReader) =>
  readSettings(database)?.transcriptionModelId ?? defaultTranscriptionModelId;

export const saveTranscriptionModelId = (
  database: SettingsWriter,
  transcriptionModelId: TranscriptionModelId,
) => saveSettings(database, { transcriptionModelId });

export const readSpeakerModelId = (database: SettingsReader) =>
  readSettings(database)?.speakerModelId ?? null;

export const saveSpeakerModelId = (
  database: SettingsWriter,
  speakerModelId: SpeakerModelId | null,
) => saveSettings(database, { speakerModelId });

export const readCorrectWithAi = (database: SettingsReader) =>
  readSettings(database)?.correctWithAi ?? false;

export const saveCorrectWithAi = (database: SettingsWriter, correctWithAi: boolean) =>
  saveSettings(database, { correctWithAi });

export const readSearchByMeaning = (database: SettingsReader) =>
  readSettings(database)?.searchByMeaning ?? false;

export const saveSearchByMeaning = (database: SettingsWriter, searchByMeaning: boolean) =>
  saveSettings(database, { searchByMeaning });

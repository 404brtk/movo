import type { SpeakerModelId } from "../../shared/contracts/models.ts";
import type { AppDatabase } from "../db/database.ts";
import { modelSettings } from "./models.schema.ts";

export const readSpeakerModelId = (database: Pick<AppDatabase, "select">) =>
  database.select().from(modelSettings).get()?.speakerModelId ?? null;

export const readCorrectWithAi = (database: Pick<AppDatabase, "select">) =>
  database.select().from(modelSettings).get()?.correctWithAi ?? false;

export const saveCorrectWithAi = (database: Pick<AppDatabase, "insert">, correctWithAi: boolean) =>
  database
    .insert(modelSettings)
    .values({ id: 1, correctWithAi })
    .onConflictDoUpdate({ target: modelSettings.id, set: { correctWithAi } })
    .run();

export const readSearchByMeaning = (database: Pick<AppDatabase, "select">) =>
  database.select().from(modelSettings).get()?.searchByMeaning ?? false;

export const saveSearchByMeaning = (
  database: Pick<AppDatabase, "insert">,
  searchByMeaning: boolean,
) =>
  database
    .insert(modelSettings)
    .values({ id: 1, searchByMeaning })
    .onConflictDoUpdate({ target: modelSettings.id, set: { searchByMeaning } })
    .run();

export const saveSpeakerModelId = (
  database: Pick<AppDatabase, "insert">,
  speakerModelId: SpeakerModelId | null,
) =>
  database
    .insert(modelSettings)
    .values({ id: 1, speakerModelId })
    .onConflictDoUpdate({ target: modelSettings.id, set: { speakerModelId } })
    .run();

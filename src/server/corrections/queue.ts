import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { askSettings } from "../ask/ask.schema.ts";
import type { AppDatabase } from "../db/database.ts";
import { readCorrectWithAi } from "../models/speaker-labels.ts";
import { transcriptionJobs } from "../transcriptions/transcriptions.schema.ts";
import { correctionPassages, transcriptCorrections } from "./corrections.schema.ts";

type CorrectionDatabase = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;

export const activeCorrection = inArray(transcriptCorrections.status, ["queued", "running"]);

export function stopCorrection(database: CorrectionDatabase, mediaId: string, attempt?: string) {
  return database
    .update(transcriptCorrections)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(transcriptCorrections.mediaId, mediaId),
        attempt === undefined ? undefined : eq(transcriptCorrections.attempt, attempt),
        activeCorrection,
      ),
    )
    .returning({ attempt: transcriptCorrections.attempt })
    .get()?.attempt;
}

export const noCorrectionModel = "Connect a model in Settings to correct transcripts with AI.";

export type CorrectionModel = Pick<
  typeof askSettings.$inferSelect,
  "connectionId" | "modelId" | "modelName" | "contextTokens"
>;

export const defaultCorrectionModel = (database: Pick<AppDatabase, "select">) =>
  database
    .select({
      connectionId: askSettings.connectionId,
      modelId: askSettings.modelId,
      modelName: askSettings.modelName,
      contextTokens: askSettings.contextTokens,
    })
    .from(askSettings)
    .get();

export interface CorrectionRequest {
  model?: CorrectionModel | undefined;
  notes?: string | undefined;
}

export function queueCorrection(
  database: CorrectionDatabase,
  mediaId: string,
  { model = defaultCorrectionModel(database), notes }: CorrectionRequest = {},
) {
  database
    .insert(transcriptCorrections)
    .values({
      attempt: randomUUID(),
      mediaId,
      status: model ? ("queued" as const) : ("failed" as const),
      connectionId: model?.connectionId ?? null,
      modelId: model?.modelId ?? null,
      modelName: model?.modelName ?? null,
      contextTokens: model?.contextTokens ?? null,
      notes: notes?.trim() ?? null,
      done: 0,
      total: 0,
      error: model ? null : noCorrectionModel,
      queuedAt: Date.now(),
    })
    .run();
  return model !== undefined;
}

export function restartCorrection(database: CorrectionDatabase, mediaId: string) {
  const source = database
    .select({ mediaId: transcriptionJobs.mediaId })
    .from(transcriptionJobs)
    .where(eq(transcriptionJobs.mediaId, mediaId))
    .get();
  database.delete(transcriptCorrections).where(eq(transcriptCorrections.mediaId, mediaId)).run();
  database.delete(correctionPassages).where(eq(correctionPassages.mediaId, mediaId)).run();
  return source !== undefined && readCorrectWithAi(database) && queueCorrection(database, mediaId);
}

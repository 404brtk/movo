import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { askSettings } from "../ask/ask.schema.ts";
import type { AppDatabase } from "../db/database.ts";
import { readCorrectWithAi } from "../models/speaker-labels.ts";
import { transcriptionJobs } from "../transcriptions/transcriptions.schema.ts";
import { correctionPassages, transcriptCorrections } from "./corrections.schema.ts";

type CorrectionDatabase = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;

export const noCorrectionModel = "Connect a model in Settings to correct transcripts with AI.";

export function queueCorrection(database: CorrectionDatabase, mediaId: string) {
  const model = database.select().from(askSettings).get();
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

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { askSettings } from "../ask/ask.schema.ts";
import type { AppDatabase } from "../db/database.ts";
import { readCorrectWithAi } from "../models/speaker-labels.ts";
import { transcriptionJobs } from "../transcriptions/transcriptions.schema.ts";
import { transcriptCorrections } from "./corrections.schema.ts";

type CorrectionDatabase = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;

export const noCorrectionModel = "Connect a model in Settings to correct transcripts with AI.";

export function queueCorrection(database: CorrectionDatabase, mediaId: string, revision: number) {
  const model = database.select().from(askSettings).get();
  const next = {
    attempt: randomUUID(),
    status: model ? ("queued" as const) : ("failed" as const),
    connectionId: model?.connectionId ?? null,
    modelId: model?.modelId ?? null,
    modelName: model?.modelName ?? null,
    contextTokens: model?.contextTokens ?? null,
    sourceRevision: revision,
    done: 0,
    total: 0,
    error: model ? null : noCorrectionModel,
    queuedAt: Date.now(),
    resultRevision: null,
    correctedCount: null,
  };
  database
    .insert(transcriptCorrections)
    .values({ mediaId, ...next })
    .onConflictDoUpdate({ target: transcriptCorrections.mediaId, set: next })
    .run();
  return model !== undefined;
}

export function restartCorrection(database: CorrectionDatabase, mediaId: string) {
  const source = database
    .select({ revision: transcriptionJobs.revision })
    .from(transcriptionJobs)
    .where(eq(transcriptionJobs.mediaId, mediaId))
    .get();
  if (source && readCorrectWithAi(database))
    return queueCorrection(database, mediaId, source.revision);
  database.delete(transcriptCorrections).where(eq(transcriptCorrections.mediaId, mediaId)).run();
  return false;
}

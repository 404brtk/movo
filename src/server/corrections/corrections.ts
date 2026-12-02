import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Effect, Queue, Schema } from "effect";
import { CorrectionView, type CorrectionStatus } from "../../shared/contracts/corrections.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";
import { createModelRequests, cloudConcurrency } from "../ai/model-requests.ts";
import {
  passageMetrics,
  preparePassages,
  processPassages,
  type SavedPassage,
} from "../ai/passage-batches.ts";
import { askSettings } from "../ask/ask.schema.ts";
import { languageModel } from "../ask/providers.ts";
import type { AppDatabase } from "../db/database.ts";
import { MediaError } from "../media/error.ts";
import { mediaItems } from "../media/media.schema.ts";
import { readDictionary } from "../transcriptions/dictionary-store.ts";
import type { Transcriptions } from "../transcriptions/jobs.ts";
import { transcriptionJobs } from "../transcriptions/transcriptions.schema.ts";
import {
  correctionInstructions,
  correctionOutputGrowth,
  correctionRetryInstructions,
  readCorrections,
} from "./correct.ts";
import { correctionPassages, transcriptCorrections } from "./corrections.schema.ts";

type CorrectionDatabase = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;
type CorrectionJob = typeof transcriptCorrections.$inferSelect;

const activeStatuses = ["queued", "running"] as const;
const correctionPromptVersion = 1;
export const noCorrectionModel = "Connect a model in Settings to correct transcripts with AI.";
const changed = () =>
  new MediaError("conflict", "The transcript changed during the correction. Correct it again.");
const transcribing = () =>
  new MediaError("conflict", "Transcribing again stopped the correction. Correct it again.");
const notRunning = () => new MediaError("conflict", "The correction was stopped.");
const unexpectedFailure = "The correction stopped because of an unexpected error. Try again.";

const storage = <A>(operation: () => A) =>
  Effect.try({
    try: operation,
    catch: (cause) =>
      cause instanceof MediaError
        ? cause
        : new MediaError(
            "storage",
            "Could not access transcript corrections. Check the database and disk space.",
            cause,
          ),
  });

const forMedia = (mediaId: string) => eq(transcriptCorrections.mediaId, mediaId);
const forAttempt = (job: Pick<CorrectionJob, "mediaId" | "attempt">) =>
  and(
    forMedia(job.mediaId),
    eq(transcriptCorrections.attempt, job.attempt),
    eq(transcriptCorrections.status, "running"),
  );

const transcription = (database: Pick<AppDatabase, "select">, mediaId: string) =>
  database
    .select({
      status: transcriptionJobs.status,
      revision: transcriptionJobs.revision,
      transcript: transcriptionJobs.transcript,
    })
    .from(transcriptionJobs)
    .where(eq(transcriptionJobs.mediaId, mediaId))
    .get();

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

const describe = (row: CorrectionJob | undefined): CorrectionStatus | null =>
  row
    ? Schema.decodeUnknownSync(CorrectionView)({
        status: row.status,
        attempt: row.attempt,
        modelName: row.modelName,
        done: row.done,
        total: row.total,
        error: row.error,
        noModel: row.status === "failed" && row.connectionId === null,
        correctedCount: row.correctedCount,
        resultRevision: row.resultRevision,
      })
    : null;

export function createCorrections(
  database: AppDatabase,
  transcriptions: Pick<Transcriptions, "correct">,
  createModel = languageModel,
) {
  const active = new Map<string, AbortController>();
  const modelRequests = createModelRequests(database, createModel);
  let wakeup: Queue.Queue<void> | undefined;
  let started = false;

  const wake = () => {
    if (wakeup) Queue.offerUnsafe(wakeup, undefined);
  };
  const row = (mediaId: string) =>
    database.select().from(transcriptCorrections).where(forMedia(mediaId)).get();
  const requireMedia = (mediaId: string) => {
    const media = database
      .select({ title: mediaItems.title })
      .from(mediaItems)
      .where(eq(mediaItems.id, mediaId))
      .get();
    if (!media) throw new MediaError("notFound", "This recording no longer exists.");
    return media;
  };
  const currentSource = (job: CorrectionJob) => {
    const source = transcription(database, job.mediaId);
    if (source?.status === "queued" || source?.status === "running") throw transcribing();
    if (!source?.transcript || source.revision !== job.sourceRevision) throw changed();
    return source.transcript;
  };

  function reusablePassages(mediaId: string, keys: ReadonlySet<string>) {
    const entries = database
      .select({ key: correctionPassages.key, text: correctionPassages.text })
      .from(correctionPassages)
      .where(eq(correctionPassages.mediaId, mediaId))
      .all();
    const saved = new Map<string, string>();
    const expired: string[] = [];
    for (const { key, text } of entries) {
      if (keys.has(key)) saved.set(key, text);
      else expired.push(key);
    }
    for (let index = 0; index < expired.length; index += 400)
      database
        .delete(correctionPassages)
        .where(
          and(
            eq(correctionPassages.mediaId, mediaId),
            inArray(correctionPassages.key, expired.slice(index, index + 400)),
          ),
        )
        .run();
    return saved;
  }

  const saveBatch =
    (job: CorrectionJob, total: number) => (batch: readonly SavedPassage[], done: number) =>
      database.transaction((transaction) => {
        const updated = transaction
          .update(transcriptCorrections)
          .set({ done, total })
          .where(forAttempt(job))
          .run();
        if (!updated.changes) throw notRunning();
        if (batch.length)
          transaction
            .insert(correctionPassages)
            .values(batch.map(({ key, text }) => ({ mediaId: job.mediaId, key, text })))
            .onConflictDoNothing()
            .run();
      });

  async function correct(
    job: CorrectionJob,
    signal: AbortSignal,
    metrics: ReturnType<typeof correctionMetrics>,
  ) {
    const model = modelRequests({
      connectionId: job.connectionId,
      modelId: job.modelId ?? "",
      signal,
      ensureSource: () => void currentSource(job),
    });
    const passages = transcriptPassages(currentSource(job).words);
    const dictionary = readDictionary(database);
    const instructions = correctionInstructions({
      title: requireMedia(job.mediaId).title,
      spellings: dictionary.map((entry) => entry.spelling),
      neverChange: dictionary.flatMap((entry) => entry.neverChange),
    });
    const planned = preparePassages(passages, [
      correctionPromptVersion,
      model.connection.id,
      job.modelId,
      instructions,
    ]);
    const saved = reusablePassages(job.mediaId, new Set(planned.map(({ key }) => key)));
    const texts = await processPassages({
      generate: model.generate,
      passages: planned,
      saved,
      done: 0,
      instructions,
      retryInstructions: correctionRetryInstructions,
      outputGrowth: correctionOutputGrowth,
      readBatch: (text, batch) =>
        readCorrections(text, batch, () => {
          metrics.rejectedPassages++;
        }),
      task: "correction",
      contextTokens: job.contextTokens,
      concurrency: model.cloud ? cloudConcurrency : 1,
      signal,
      ensureCurrent: model.assertCurrent,
      saveBatch: saveBatch(job, passages.length),
      metrics,
    });
    signal.throwIfAborted();
    const edits = passages.flatMap((passage, index) => {
      const text = texts[index];
      return text === undefined || text === passage.text
        ? []
        : [{ firstWord: passage.firstWord, wordCount: passage.words.length, text }];
    });
    return Effect.runPromise(
      transcriptions
        .correct(job.mediaId, job.sourceRevision, edits)
        .pipe(Effect.mapError((error) => (error.reason === "conflict" ? changed() : error))),
    );
  }

  async function perform(job: CorrectionJob, signal: AbortSignal) {
    const controller = new AbortController();
    active.set(job.attempt, controller);
    const startedAt = Date.now();
    const metrics = correctionMetrics();
    let outcome: "completed" | "failed" | "cancelled" | "interrupted" = "completed";
    let unexpected: unknown;
    try {
      const { job: result, corrected } = await correct(
        job,
        AbortSignal.any([signal, controller.signal]),
        metrics,
      );
      const finished = database
        .update(transcriptCorrections)
        .set({
          status: "completed",
          error: null,
          correctedCount: corrected,
          resultRevision: corrected > 0 ? (result?.revision ?? null) : null,
        })
        .where(forAttempt(job))
        .run();
      if (!finished.changes) throw notRunning();
    } catch (cause) {
      if (signal.aborted) outcome = "interrupted";
      else if (controller.signal.aborted) outcome = "cancelled";
      else {
        outcome = "failed";
        if (!(cause instanceof MediaError)) unexpected = cause;
        database
          .update(transcriptCorrections)
          .set({
            status: outcome,
            error: cause instanceof MediaError ? cause.message : unexpectedFailure,
          })
          .where(forAttempt(job))
          .run();
      }
    } finally {
      active.delete(job.attempt);
    }
    return {
      report: {
        model: job.modelId,
        outcome,
        queueMs: startedAt - job.queuedAt,
        workMs: Date.now() - startedAt,
        ...metrics,
      },
      unexpected,
    };
  }

  const worker = (queue: Queue.Queue<void>) =>
    Effect.forever(
      Effect.gen(function* () {
        const next = yield* storage(() =>
          database.transaction((transaction) => {
            const queued = transaction
              .select({ mediaId: transcriptCorrections.mediaId })
              .from(transcriptCorrections)
              .where(eq(transcriptCorrections.status, "queued"))
              .orderBy(asc(transcriptCorrections.queuedAt))
              .limit(1)
              .get();
            if (!queued) return undefined;
            return transaction
              .update(transcriptCorrections)
              .set({ status: "running" })
              .where(and(forMedia(queued.mediaId), eq(transcriptCorrections.status, "queued")))
              .returning()
              .get();
          }),
        );
        if (!next) return yield* Queue.take(queue);
        const { report, unexpected } = yield* Effect.tryPromise({
          try: (signal) => perform(next, signal),
          catch: (cause) =>
            new MediaError("storage", "Could not save the correction progress.", cause),
        });
        if (unexpected !== undefined)
          yield* Effect.logError("Correction job failed unexpectedly", unexpected);
        return yield* Effect.logInfo("Correction job finished", report);
      }),
    );

  return {
    get: (mediaId: string) =>
      storage(() => {
        requireMedia(mediaId);
        return describe(row(mediaId));
      }),
    enqueue: (mediaId: string) =>
      storage(() => {
        requireMedia(mediaId);
        database.transaction((transaction) => {
          const source = transcription(transaction, mediaId);
          if (source?.status === "queued" || source?.status === "running")
            throw new MediaError(
              "conflict",
              "Wait for the transcription to finish before correcting it.",
            );
          if (!source?.transcript?.words.length)
            throw new MediaError("invalid", "Transcribe this recording before correcting it.");
          const existing = transaction
            .select({ status: transcriptCorrections.status })
            .from(transcriptCorrections)
            .where(forMedia(mediaId))
            .get();
          if (existing && activeStatuses.some((status) => status === existing.status)) return;
          if (!transaction.select().from(askSettings).get())
            throw new MediaError("conflict", noCorrectionModel);
          queueCorrection(transaction, mediaId, source.revision);
        });
        wake();
        return describe(row(mediaId));
      }),
    cancel: (mediaId: string, attempt: string) =>
      storage(() => {
        requireMedia(mediaId);
        const stopped = database
          .update(transcriptCorrections)
          .set({ status: "cancelled" })
          .where(
            and(
              forMedia(mediaId),
              eq(transcriptCorrections.attempt, attempt),
              inArray(transcriptCorrections.status, activeStatuses),
            ),
          )
          .returning({ attempt: transcriptCorrections.attempt })
          .get();
        if (stopped) active.get(stopped.attempt)?.abort();
        return describe(row(mediaId));
      }),
    wake,
    start: () =>
      Effect.gen(function* () {
        yield* storage(() => {
          if (started)
            throw new MediaError("conflict", "The correction worker is already running.");
          database
            .update(transcriptCorrections)
            .set({
              status: "interrupted",
              error: "Movo stopped before the correction finished. Try again to restart it.",
            })
            .where(eq(transcriptCorrections.status, "running"))
            .run();
          started = true;
        });
        const queue = yield* Queue.sliding<void>(1);
        wakeup = queue;
        return yield* Effect.forkScoped(worker(queue));
      }),
  };
}

const correctionMetrics = () => ({ ...passageMetrics(), rejectedPassages: 0 });

export type Corrections = ReturnType<typeof createCorrections>;

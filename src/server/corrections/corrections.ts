import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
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
import { languageModel } from "../ask/providers.ts";
import type { AppDatabase } from "../db/database.ts";
import { MediaError } from "../media/error.ts";
import { mediaItems } from "../media/media.schema.ts";
import { readDictionary } from "../transcriptions/dictionary-store.ts";
import type { Transcriptions } from "../transcriptions/jobs.ts";
import { transcriptionJobs } from "../transcriptions/transcriptions.schema.ts";
import {
  collectTerms,
  correctionInstructions,
  correctionOutputGrowth,
  correctionRetryInstructions,
  readCorrections,
  readTerms,
  termInstructions,
  termOutputGrowth,
  termRetryInstructions,
} from "./correct.ts";
import { correctionPassages, transcriptCorrections } from "./corrections.schema.ts";
import {
  defaultCorrectionModel,
  noCorrectionModel,
  queueCorrection,
  type CorrectionModel,
  type CorrectionRequest,
} from "./queue.ts";

type CorrectionJob = typeof transcriptCorrections.$inferSelect;

const activeStatuses = ["queued", "running"] as const;
const correctionPromptVersion = 2;
const maxRounds = 3;
const keptChanging = () =>
  new MediaError(
    "conflict",
    "The transcript kept changing during the correction. Correct it again.",
  );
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
const forAttempt = (job: Pick<CorrectionJob, "attempt">) =>
  and(eq(transcriptCorrections.attempt, job.attempt), eq(transcriptCorrections.status, "running"));
const activeCorrection = inArray(transcriptCorrections.status, activeStatuses);

const complete = (
  transaction: Pick<AppDatabase, "update" | "delete">,
  job: Pick<CorrectionJob, "attempt" | "mediaId">,
  { revision, places }: { revision: number | null; places: number },
) => {
  const finished = transaction
    .update(transcriptCorrections)
    .set({ status: "completed", error: null, correctedCount: places, resultRevision: revision })
    .where(forAttempt(job))
    .run();
  if (!finished.changes) throw notRunning();
  transaction.delete(correctionPassages).where(eq(correctionPassages.mediaId, job.mediaId)).run();
};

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

const describe = (row: CorrectionJob | undefined): CorrectionStatus | null =>
  row
    ? Schema.decodeUnknownSync(CorrectionView)({
        status: row.status,
        attempt: row.attempt,
        modelName: row.modelName,
        notes: row.notes,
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
  const running = new Map<string, AbortController>();
  const modelRequests = createModelRequests(database, createModel);
  let wakeup: Queue.Queue<void> | undefined;
  let started = false;

  const wake = () => {
    if (wakeup) Queue.offerUnsafe(wakeup, undefined);
  };
  const stop = (mediaId: string, attempt?: string) => {
    const stopped = database
      .update(transcriptCorrections)
      .set({ status: "cancelled" })
      .where(
        and(
          forMedia(mediaId),
          attempt === undefined ? undefined : eq(transcriptCorrections.attempt, attempt),
          activeCorrection,
        ),
      )
      .returning({ attempt: transcriptCorrections.attempt })
      .get();
    if (stopped) running.get(stopped.attempt)?.abort();
  };
  const latest = (mediaId: string) =>
    database
      .select()
      .from(transcriptCorrections)
      .where(forMedia(mediaId))
      .orderBy(desc(transcriptCorrections.queuedAt), desc(sql`rowid`))
      .limit(1)
      .get();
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
    if (!source?.transcript || source.status === "queued" || source.status === "running")
      throw transcribing();
    return { revision: source.revision, transcript: source.transcript };
  };

  const savedPassages = (mediaId: string) =>
    new Map(
      database
        .select({ key: correctionPassages.key, text: correctionPassages.text })
        .from(correctionPassages)
        .where(eq(correctionPassages.mediaId, mediaId))
        .all()
        .map(({ key, text }) => [key, text]),
    );

  function forgetPassages(
    mediaId: string,
    saved: ReadonlyMap<string, string>,
    keep: ReadonlySet<string>,
  ) {
    const expired = [...saved.keys()].filter((key) => !keep.has(key));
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

  const queueAttempt = (
    mediaId: string,
    request: (transaction: Pick<AppDatabase, "select">) => {
      model: CorrectionModel;
      notes: string | undefined;
    },
  ) =>
    storage(() => {
      requireMedia(mediaId);
      const startedNow = database.transaction((transaction) => {
        const source = transcription(transaction, mediaId);
        if (source?.status === "queued" || source?.status === "running")
          throw new MediaError(
            "conflict",
            "Wait for the transcription to finish before correcting it.",
          );
        if (!source?.transcript?.words.length)
          throw new MediaError("invalid", "Transcribe this recording before correcting it.");
        const existing = transaction
          .select({ attempt: transcriptCorrections.attempt })
          .from(transcriptCorrections)
          .where(and(forMedia(mediaId), activeCorrection))
          .get();
        if (existing) return false;
        queueCorrection(transaction, mediaId, request(transaction));
        return true;
      });
      if (startedNow) wake();
      const correction = describe(latest(mediaId));
      if (!correction) throw transcribing();
      return { ...correction, started: startedNow };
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
    let source = currentSource(job);
    const { title } = requireMedia(job.mediaId);
    const shared = {
      generate: model.generate,
      done: 0,
      contextTokens: job.contextTokens,
      concurrency: model.cloud ? cloudConcurrency : 1,
      signal,
      ensureCurrent: model.assertCurrent,
    };
    const modelScope = [correctionPromptVersion, model.connection.id, job.modelId];
    const termRequest = termInstructions(title, job.notes);
    const termPassages = preparePassages(transcriptPassages(source.transcript.words), [
      ...modelScope,
      termRequest,
    ]);
    const saved = savedPassages(job.mediaId);
    const terms = collectTerms(
      await processPassages({
        ...shared,
        passages: termPassages,
        saved,
        instructions: termRequest,
        retryInstructions: termRetryInstructions,
        outputGrowth: termOutputGrowth,
        readBatch: readTerms,
        task: "correction",
        saveBatch: (batch) => saveBatch(job, termPassages.length)(batch, 0),
        metrics: metrics.terms,
      }),
    );
    const dictionary = readDictionary(database);
    const instructions = correctionInstructions({
      title,
      notes: job.notes,
      terms,
      spellings: dictionary.map((entry) => entry.spelling),
      neverChange: dictionary.flatMap((entry) => entry.neverChange),
    });
    for (let round = 1; ; round++) {
      const passages = transcriptPassages(source.transcript.words);
      const planned = preparePassages(passages, [...modelScope, instructions]);
      forgetPassages(
        job.mediaId,
        saved,
        new Set([...termPassages, ...planned].map(({ key }) => key)),
      );
      const texts = await processPassages({
        ...shared,
        passages: planned,
        saved,
        instructions,
        retryInstructions: correctionRetryInstructions,
        outputGrowth: correctionOutputGrowth,
        readBatch: readCorrections,
        task: "correction",
        saveBatch: saveBatch(job, passages.length),
        metrics,
      });
      signal.throwIfAborted();
      const corrections = passages.flatMap((passage, index) => {
        const text = texts[index];
        return text === undefined || text === passage.text
          ? []
          : [{ firstWord: passage.firstWord, wordCount: passage.words.length, text }];
      });
      const loadedRevision = source.revision;
      const changedMeanwhile = (error: MediaError) =>
        error.reason === "conflict" &&
        transcription(database, job.mediaId)?.revision !== loadedRevision;
      const applied = await Effect.runPromise(
        transcriptions
          .correct(
            job.mediaId,
            { revision: source.revision, corrections },
            {
              modelName: job.modelName,
              source: "app",
              whenSaved: (transaction, version) => complete(transaction, job, version),
            },
          )
          .pipe(
            Effect.catchIf(
              (error) => changedMeanwhile(error) && round < maxRounds,
              () => Effect.succeed(null),
            ),
            Effect.mapError((error) => (changedMeanwhile(error) ? keptChanging() : error)),
          ),
      );
      if (applied) {
        metrics.rejectedPassages = applied.rejected;
        return applied;
      }
      metrics.rounds++;
      source = currentSource(job);
    }
  }

  async function perform(job: CorrectionJob, signal: AbortSignal) {
    const controller = new AbortController();
    running.set(job.attempt, controller);
    const startedAt = Date.now();
    const metrics = correctionMetrics();
    let outcome: "completed" | "failed" | "cancelled" | "interrupted" = "completed";
    let unexpected: unknown;
    try {
      const { corrected } = await correct(
        job,
        AbortSignal.any([signal, controller.signal]),
        metrics,
      );
      if (corrected === 0)
        database.transaction((transaction) =>
          complete(transaction, job, { revision: null, places: 0 }),
        );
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
      running.delete(job.attempt);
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
              .select({ attempt: transcriptCorrections.attempt })
              .from(transcriptCorrections)
              .where(eq(transcriptCorrections.status, "queued"))
              .orderBy(asc(transcriptCorrections.queuedAt))
              .limit(1)
              .get();
            if (!queued) return undefined;
            return transaction
              .update(transcriptCorrections)
              .set({ status: "running" })
              .where(
                and(
                  eq(transcriptCorrections.attempt, queued.attempt),
                  eq(transcriptCorrections.status, "queued"),
                ),
              )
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
        return describe(latest(mediaId));
      }),
    attempt: (mediaId: string, attempt: string) =>
      storage(() => {
        requireMedia(mediaId);
        return describe(
          database
            .select()
            .from(transcriptCorrections)
            .where(and(forMedia(mediaId), eq(transcriptCorrections.attempt, attempt)))
            .get(),
        );
      }),
    enqueue: (mediaId: string, { model, notes }: CorrectionRequest = {}) =>
      queueAttempt(mediaId, (transaction) => {
        const chosen = model ?? defaultCorrectionModel(transaction);
        if (!chosen) throw new MediaError("conflict", noCorrectionModel);
        return { model: chosen, notes };
      }),
    resume: (mediaId: string, attempt: string) =>
      queueAttempt(mediaId, (transaction) => {
        const previous = transaction
          .select()
          .from(transcriptCorrections)
          .where(and(forMedia(mediaId), eq(transcriptCorrections.attempt, attempt)))
          .get();
        if (!previous) throw new MediaError("notFound", "This correction no longer exists.");
        if (!previous.connectionId || !previous.modelId || !previous.modelName)
          throw new MediaError(
            "unavailable",
            "The model connection was removed. Correct the transcript again with another model.",
          );
        return {
          model: {
            connectionId: previous.connectionId,
            modelId: previous.modelId,
            modelName: previous.modelName,
            contextTokens: previous.contextTokens,
          },
          notes: previous.notes ?? undefined,
        };
      }),
    cancel: (mediaId: string, attempt: string) =>
      storage(() => {
        requireMedia(mediaId);
        stop(mediaId, attempt);
        return describe(latest(mediaId));
      }),
    wake,
    stop: (mediaId: string) => stop(mediaId),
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

const correctionMetrics = () => ({
  ...passageMetrics(),
  rejectedPassages: 0,
  rounds: 1,
  terms: passageMetrics(),
});

export type Corrections = ReturnType<typeof createCorrections>;

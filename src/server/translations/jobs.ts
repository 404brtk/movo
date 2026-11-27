import { randomUUID } from "node:crypto";
import { and, asc, eq, getTableColumns, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { Cause, Effect, Exit, Queue, Schema, Semaphore } from "effect";
import {
  TranslationResult,
  TranslationList,
  TranslationStatus,
  translationActive,
  type TranslationLanguage,
  type TranslationRequest,
} from "../../shared/contracts/translations.ts";
import { Transcript, TranscriptSpeaker } from "../../shared/contracts/transcriptions.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";
import { findConnection } from "../ask/connections.ts";
import { aiConnections } from "../ask/ask.schema.ts";
import { languageModel } from "../ask/providers.ts";
import type { AppDatabase } from "../db/database.ts";
import { MediaError } from "../media/error.ts";
import { mediaItems } from "../media/media.schema.ts";
import { transcriptionJobs } from "../transcriptions/transcriptions.schema.ts";
import {
  modelOutputTimeout,
  preparePassages,
  streamResponse,
  translatePassages,
  translationMetrics,
} from "./translate.ts";
import { translationPassages, translations } from "./translations.schema.ts";

const activeStatuses = ["queued", "running"] as const;
const translationPromptVersion = 1;
const cloudConcurrency = 2;
const SpeakerNames = Schema.fromJsonString(Schema.Array(TranscriptSpeaker));
const {
  language: languageColumn,
  status,
  revision,
  resultRevision,
  done: doneColumn,
  total,
  error,
} = getTableColumns(translations);
const statusColumns = {
  language: languageColumn,
  status,
  revision,
  resultRevision,
  done: doneColumn,
  total,
  error,
};
const { result: _result, ...workColumns } = getTableColumns(translations);
const changed = () =>
  new MediaError("conflict", "The original transcript changed. Translate the current transcript.");
const notRunning = () => new MediaError("conflict", "The translation was stopped.");
const unexpectedFailure = "The translation stopped because of an unexpected error. Try again.";
const disconnected = () =>
  new MediaError("unavailable", "The model connection was removed. Connect a model and try again.");

const storage = <A>(operation: () => A) =>
  Effect.try({
    try: operation,
    catch: (cause) =>
      cause instanceof MediaError
        ? cause
        : new MediaError(
            "storage",
            "Could not access translations. Check the database and disk space.",
            cause,
          ),
  });

type TranslationJob = Omit<typeof translations.$inferSelect, "result">;

const forLanguage = (mediaId: string, language: TranslationLanguage) =>
  and(eq(translations.mediaId, mediaId), eq(translations.language, language));
const forAttempt = (job: TranslationJob) =>
  and(
    forLanguage(job.mediaId, job.language),
    eq(translations.attempt, job.attempt),
    eq(translations.status, "running"),
  );
const forCheckpoints = ({ mediaId, language }: TranslationJob) =>
  and(eq(translationPassages.mediaId, mediaId), eq(translationPassages.language, language));
const sourceSpeakers = (
  mediaId: string,
  expectedRevision: number,
  executor: Pick<AppDatabase, "select">,
) => {
  const row = executor
    .select({
      speakers: sql<string | null>`json_extract(${transcriptionJobs.transcript}, '$.speakers')`,
    })
    .from(transcriptionJobs)
    .where(
      and(eq(transcriptionJobs.mediaId, mediaId), eq(transcriptionJobs.revision, expectedRevision)),
    )
    .get();
  if (!row) return undefined;
  return row.speakers ? Schema.decodeUnknownSync(SpeakerNames)(row.speakers) : [];
};

export function createTranslations(database: AppDatabase, createModel = languageModel) {
  const rowStatus = (mediaId: string, language: TranslationLanguage) =>
    database.select(statusColumns).from(translations).where(forLanguage(mediaId, language)).get();
  const source = (mediaId: string) =>
    database
      .select({ revision: transcriptionJobs.revision, transcript: transcriptionJobs.transcript })
      .from(transcriptionJobs)
      .where(eq(transcriptionJobs.mediaId, mediaId))
      .get();
  const active = new Map<string, AbortController>();
  const cloudRequests = Semaphore.makeUnsafe(cloudConcurrency);
  let wakeups: readonly Queue.Queue<void>[] = [];
  let started = false;

  function reusablePassages(job: TranslationJob, keys: ReadonlySet<string>) {
    const entries = database
      .select({ key: translationPassages.key, text: translationPassages.text })
      .from(translationPassages)
      .where(forCheckpoints(job))
      .all();
    const saved = new Map<string, string>();
    const expired: string[] = [];
    for (const { key, text } of entries) {
      if (keys.has(key)) saved.set(key, text);
      else expired.push(key);
    }
    if (expired.length)
      database.transaction((transaction) => {
        for (let index = 0; index < expired.length; index += 400)
          transaction
            .delete(translationPassages)
            .where(
              and(
                forCheckpoints(job),
                inArray(translationPassages.key, expired.slice(index, index + 400)),
              ),
            )
            .run();
      });
    return saved;
  }

  async function perform(job: TranslationJob, signal: AbortSignal) {
    const controller = new AbortController();
    active.set(job.attempt, controller);
    const startedAt = Date.now();
    const metrics = translationMetrics();
    let outcome: "completed" | "failed" | "cancelled" | "interrupted" = "completed";
    let unexpected: unknown;
    try {
      const original = source(job.mediaId);
      if (original?.revision !== job.revision) throw changed();
      const transcript = Schema.decodeUnknownSync(Transcript)(original.transcript);
      const passages = transcriptPassages(transcript.words);
      const connection = job.connectionId ? findConnection(database, job.connectionId) : undefined;
      if (!connection) throw disconnected();
      const assertCurrent = () => {
        const current = database
          .select({ revision: transcriptionJobs.revision })
          .from(transcriptionJobs)
          .where(eq(transcriptionJobs.mediaId, job.mediaId))
          .get();
        if (current?.revision !== job.revision) throw changed();
        const latest = findConnection(database, connection.id);
        if (!latest) throw disconnected();
        return latest;
      };
      let reached = {
        verifiedAt: connection.verifiedAt,
        model: createModel(connection, job.modelId),
      };
      const currentModel = () => {
        const latest = assertCurrent();
        if (latest.verifiedAt !== reached.verifiedAt)
          reached = { verifiedAt: latest.verifiedAt, model: createModel(latest, job.modelId) };
        return reached.model;
      };
      const abortSignal = AbortSignal.any([signal, controller.signal]);
      const cloud = connection.kind !== "server";
      const planned = preparePassages(passages, [
        translationPromptVersion,
        job.language,
        job.sourceLanguage,
        connection.id,
        job.modelId,
      ]);
      const saved = reusablePassages(job, new Set(planned.map(({ key }) => key)));
      const translated = await translatePassages({
        generate: async (options) => {
          const request = () => {
            abortSignal.throwIfAborted();
            return streamResponse({
              ...options,
              model: currentModel(),
              timeout: modelOutputTimeout,
              maxRetries: 1,
            });
          };
          if (!cloud) return request();
          const exit = await Effect.runPromiseExit(
            Effect.tryPromise({
              try: request,
              catch: (cause) => cause,
            }).pipe(Semaphore.withPermit(cloudRequests)),
            { signal: abortSignal },
          );
          if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);
          return exit.value;
        },
        passages: planned,
        saved,
        language: job.language,
        sourceLanguage: job.sourceLanguage,
        contextTokens: job.contextTokens,
        concurrency: cloud ? cloudConcurrency : 1,
        signal: abortSignal,
        ensureCurrent: assertCurrent,
        saveBatch: (batch, done) =>
          database.transaction((transaction) => {
            const updated = transaction
              .update(translations)
              .set({ done, total: passages.length })
              .where(forAttempt(job))
              .run();
            if (!updated.changes) throw notRunning();
            if (batch.length)
              transaction
                .insert(translationPassages)
                .values(
                  batch.map(({ key, text }) => ({
                    mediaId: job.mediaId,
                    language: job.language,
                    key,
                    text,
                  })),
                )
                .onConflictDoNothing()
                .run();
          }),
        metrics,
      });
      abortSignal.throwIfAborted();
      database.transaction((transaction) => {
        const speakers = sourceSpeakers(job.mediaId, job.revision, transaction);
        if (!speakers) throw changed();
        const published = transaction
          .update(translations)
          .set({
            status: "completed",
            resultRevision: job.revision,
            result: Schema.decodeUnknownSync(TranslationResult)({
              language: job.language,
              revision: job.revision,
              passages: translated,
              speakers,
            }),
          })
          .where(forAttempt(job))
          .run();
        if (!published.changes) throw notRunning();
      });
    } catch (cause) {
      if (signal.aborted) outcome = "interrupted";
      else if (controller.signal.aborted) outcome = "cancelled";
      else {
        outcome = "failed";
        if (!(cause instanceof MediaError)) unexpected = cause;
        database
          .update(translations)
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
        language: job.language,
        outcome,
        queueMs: startedAt - job.queuedAt,
        workMs: Date.now() - startedAt,
        ...metrics,
      },
      unexpected,
    };
  }

  const worker = (wake: Queue.Queue<void>, cloud: boolean) =>
    Effect.forever(
      Effect.gen(function* () {
        const next = yield* storage(() =>
          database.transaction((transaction) => {
            const queued = transaction
              .select({ mediaId: translations.mediaId, language: translations.language })
              .from(translations)
              .leftJoin(aiConnections, eq(translations.connectionId, aiConnections.id))
              .where(
                and(
                  eq(translations.status, "queued"),
                  or(
                    isNull(aiConnections.id),
                    cloud ? ne(aiConnections.kind, "server") : eq(aiConnections.kind, "server"),
                  ),
                ),
              )
              .orderBy(asc(translations.queuedAt))
              .limit(1)
              .get();
            if (!queued) return undefined;
            return transaction
              .update(translations)
              .set({ status: "running" })
              .where(
                and(
                  forLanguage(queued.mediaId, queued.language),
                  eq(translations.status, "queued"),
                ),
              )
              .returning(workColumns)
              .get();
          }),
        );
        if (!next) return yield* Queue.take(wake);
        const { report, unexpected } = yield* Effect.tryPromise({
          try: (signal) => perform(next, signal),
          catch: (cause) =>
            new MediaError("storage", "Could not save translation progress.", cause),
        });
        if (unexpected !== undefined)
          yield* Effect.logError("Translation job failed unexpectedly", unexpected);
        return yield* Effect.logInfo("Translation job finished", report);
      }),
    );

  return {
    list: (mediaId: string) =>
      storage(() => {
        if (
          !database
            .select({ id: mediaItems.id })
            .from(mediaItems)
            .where(eq(mediaItems.id, mediaId))
            .get()
        )
          throw new MediaError("notFound", "This recording no longer exists.");
        return Schema.decodeUnknownSync(TranslationList)(
          database
            .select(statusColumns)
            .from(translations)
            .where(eq(translations.mediaId, mediaId))
            .orderBy(asc(translations.language))
            .all(),
        );
      }),
    result: (mediaId: string, language: TranslationLanguage) =>
      storage(() => {
        const row = database
          .select({ result: translations.result })
          .from(translations)
          .where(forLanguage(mediaId, language))
          .get();
        if (!row?.result) throw new MediaError("notFound", "This translation is not ready.");
        const speakers = sourceSpeakers(mediaId, row.result.revision, database);
        return Schema.decodeUnknownSync(TranslationResult)(
          speakers ? { ...row.result, speakers } : row.result,
        );
      }),
    enqueue: (mediaId: string, request: TranslationRequest) =>
      storage(() =>
        database.transaction((transaction) => {
          const existing = rowStatus(mediaId, request.language);
          const original = transaction
            .select({
              revision: transcriptionJobs.revision,
              words: sql<
                number | null
              >`json_array_length(${transcriptionJobs.transcript}, '$.words')`,
            })
            .from(transcriptionJobs)
            .where(eq(transcriptionJobs.mediaId, mediaId))
            .get();
          if (!original?.words)
            throw new MediaError("invalid", "Complete a transcript before translating it.");
          if (original.revision !== request.revision) throw changed();
          if (
            existing &&
            (translationActive(existing) || existing.resultRevision === request.revision)
          )
            return existing;
          const running = transaction
            .select({ language: translations.language })
            .from(translations)
            .where(
              and(eq(translations.mediaId, mediaId), inArray(translations.status, activeStatuses)),
            )
            .get();
          if (running)
            throw new MediaError(
              "conflict",
              "Wait for the current translation to finish or stop it first.",
            );
          if (request.language === request.sourceLanguage)
            throw new MediaError("invalid", "Choose a language different from the original.");
          if (!findConnection(database, request.model.connectionId))
            throw new MediaError(
              "notFound",
              "This model connection was removed. Choose another connection.",
            );
          const next = {
            sourceLanguage: request.sourceLanguage,
            revision: request.revision,
            attempt: randomUUID(),
            connectionId: request.model.connectionId,
            modelId: request.model.modelId,
            contextTokens: request.model.contextTokens,
            status: "queued" as const,
            done: 0,
            total: 0,
            error: null,
            queuedAt: Date.now(),
          };
          return transaction
            .insert(translations)
            .values({ mediaId, language: request.language, ...next })
            .onConflictDoUpdate({
              target: [translations.mediaId, translations.language],
              set: next,
            })
            .returning(statusColumns)
            .get();
        }),
      ).pipe(
        Effect.tap((job) =>
          Effect.sync(() => {
            if (job.status === "queued")
              for (const wake of wakeups) Queue.offerUnsafe(wake, undefined);
          }),
        ),
      ),
    cancel: (mediaId: string, language: TranslationLanguage) =>
      storage(() => {
        const stopped = database
          .update(translations)
          .set({ status: "cancelled" })
          .where(and(forLanguage(mediaId, language), inArray(translations.status, activeStatuses)))
          .returning({ ...statusColumns, attempt: translations.attempt })
          .get();
        if (stopped) active.get(stopped.attempt)?.abort();
        const current = stopped ?? rowStatus(mediaId, language);
        if (!current) throw new MediaError("notFound", "This translation no longer exists.");
        return Schema.decodeUnknownSync(TranslationStatus)(current);
      }),
    start: () =>
      Effect.gen(function* () {
        yield* storage(() => {
          if (started)
            throw new MediaError("conflict", "The translation worker is already running.");
          database
            .update(translations)
            .set({
              status: "interrupted",
              error: "Movo stopped before translation finished. Try again to restart it.",
            })
            .where(eq(translations.status, "running"))
            .run();
          started = true;
        });
        const local = yield* Queue.sliding<void>(1);
        const cloud = yield* Queue.sliding<void>(1);
        wakeups = [local, cloud];
        return yield* Effect.forkScoped(
          Effect.all([worker(local, false), worker(cloud, true), worker(cloud, true)], {
            concurrency: "unbounded",
            discard: true,
          }),
        );
      }),
  };
}

export type Translations = ReturnType<typeof createTranslations>;

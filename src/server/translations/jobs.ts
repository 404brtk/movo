import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { LanguageModel } from "ai";
import { Cause, Effect, Exit, Queue, Schema, Semaphore } from "effect";
import { Transcript } from "../../shared/contracts/transcriptions.ts";
import {
  TranslationList,
  TranslationStatus,
  translationActive,
  type TranslatedSummaryEdit,
  type TranslationRequest,
} from "../../shared/contracts/translations.ts";
import { type TranslationLanguage } from "../../shared/contracts/languages.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";
import { findConnection } from "../ask/connections.ts";
import { aiConnections } from "../ask/ask.schema.ts";
import { providerError } from "../ask/model-errors.ts";
import { languageModel } from "../ask/providers.ts";
import type { AppDatabase } from "../db/database.ts";
import { MediaError } from "../media/error.ts";
import { mediaItems } from "../media/media.schema.ts";
import { setSearchTranslations } from "../media/search.ts";
import { clearVersionHistory } from "../transcriptions/history.ts";
import { readOverview, translatedChapterRows, type OverviewSnapshot } from "./overview-source.ts";
import { forTranslation, sourceTranscript, translationRow, translationView } from "./storage.ts";
import {
  modelOutputTimeout,
  preparePassages,
  streamResponse,
  TranslatedPassageText,
  translateOverview,
  translatePassages,
  translationMetrics,
  type ModelRequest,
} from "./translate.ts";
import {
  deletedTranslationRevisions,
  translationChapters,
  translationPassages,
  translations,
} from "./translations.schema.ts";
import { matchTranslation, passageWords, withSpans, translatedSources } from "./versions.ts";

const activeStatuses = ["queued", "running"] as const;
const translationPromptVersion = 2;
const cloudConcurrency = 2;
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

type TranslationJob = typeof translations.$inferSelect;
type SourceTranscript = NonNullable<ReturnType<typeof sourceTranscript>>;

const deletedRevision = (
  database: Pick<AppDatabase, "select">,
  mediaId: string,
  language: TranslationLanguage,
) =>
  database
    .select({ revision: deletedTranslationRevisions.revision })
    .from(deletedTranslationRevisions)
    .where(
      and(
        eq(deletedTranslationRevisions.mediaId, mediaId),
        eq(deletedTranslationRevisions.language, language),
      ),
    )
    .get()?.revision ?? 0;

const forAttempt = (job: Pick<TranslationJob, "mediaId" | "language" | "attempt">) =>
  and(
    forTranslation(job.mediaId, job.language),
    eq(translations.attempt, job.attempt),
    eq(translations.status, "running"),
  );
const forCheckpoints = ({ mediaId, language }: Pick<TranslationJob, "mediaId" | "language">) =>
  and(eq(translationPassages.mediaId, mediaId), eq(translationPassages.language, language));
const rejectedKey = (error: unknown) => {
  const status = providerError(error)?.statusCode;
  return status === 401 || status === 403;
};

function staleness(
  database: Pick<AppDatabase, "select">,
  row: TranslationJob,
  source: SourceTranscript | undefined,
  overview: OverviewSnapshot,
) {
  if (!row.transcript || !source?.transcript) return null;
  const passages =
    row.resultSourceRevision === source.revision
      ? 0
      : matchTranslation(
          { sources: row.sources ?? [], words: row.transcript.words },
          transcriptPassages(source.transcript.words),
        ).changes;
  const summary = overview.summaryUpdatedAt !== row.summarySourceAt && row.summaryError === null;
  const translated = translatedChapterRows(database, row.mediaId, row.language);
  const chapters = overview.chapters.filter(
    (chapter) => translated.get(chapter.id)?.sourceTitle !== chapter.title,
  ).length;
  return passages || summary || chapters ? { passages, summary, chapters } : null;
}

function describe(
  database: Pick<AppDatabase, "select">,
  row: TranslationJob,
  source: SourceTranscript | undefined,
  overview: OverviewSnapshot,
) {
  return Schema.decodeUnknownSync(TranslationStatus)({
    language: row.language,
    sourceLanguage: row.sourceLanguage,
    status: row.status,
    scope: row.scope,
    attempt: row.attempt,
    modelName: row.modelName,
    done: row.done,
    total: row.total,
    error: row.error,
    revision: row.transcript ? row.revision : null,
    translatedAt: row.translatedAt,
    translatedBy: row.translatedBy,
    summaryError: row.summaryError,
    stale: staleness(database, row, source, overview),
  });
}

const queueSummary = (
  transaction: Pick<AppDatabase, "update">,
  mediaId: string,
  language: TranslationLanguage,
  fresh = false,
) =>
  transaction
    .update(translations)
    .set({
      scope: "overview",
      fresh,
      attempt: randomUUID(),
      status: "queued",
      error: null,
      done: 0,
      total: 0,
      queuedAt: Date.now(),
    })
    .where(
      and(
        forTranslation(mediaId, language),
        isNotNull(translations.transcript),
        isNotNull(translations.connectionId),
        inArray(translations.status, ["completed", "failed", "interrupted", "cancelled"]),
      ),
    )
    .run().changes > 0;

export function createTranslations(database: AppDatabase, createModel = languageModel) {
  const active = new Map<string, AbortController>();
  const cloudRequests = Semaphore.makeUnsafe(cloudConcurrency);
  let wakeups: readonly Queue.Queue<void>[] = [];
  let started = false;

  const wake = () => {
    for (const queue of wakeups) Queue.offerUnsafe(queue, undefined);
  };
  const requireMedia = (mediaId: string) => {
    if (
      !database
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(eq(mediaItems.id, mediaId))
        .get()
    )
      throw new MediaError("notFound", "This recording no longer exists.");
  };
  const statusOf = (mediaId: string, language: TranslationLanguage) => {
    const row = translationRow(database, mediaId, language);
    if (!row) throw new MediaError("notFound", "This translation no longer exists.");
    return describe(
      database,
      row,
      sourceTranscript(database, mediaId),
      readOverview(database, mediaId),
    );
  };

  function reusablePassages(job: TranslationJob, keys: ReadonlySet<string>) {
    const entries = database
      .select({ key: translationPassages.key, text: translationPassages.text })
      .from(translationPassages)
      .where(forCheckpoints(job))
      .all();
    const saved = new Map<string, string>();
    const expired: string[] = [];
    for (const { key, text } of entries) {
      if (keys.has(key) && Schema.is(TranslatedPassageText)(text)) saved.set(key, text);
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

  function requestModel(job: TranslationJob, connectionId: string, signal: AbortSignal) {
    const connection = findConnection(database, connectionId);
    if (!connection) throw disconnected();
    const assertCurrent = () => {
      if (
        job.scope === "all" &&
        sourceTranscript(database, job.mediaId)?.revision !== job.sourceRevision
      )
        throw changed();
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
    const cloud = connection.kind !== "server";
    const stream = async (options: ModelRequest) => {
      signal.throwIfAborted();
      const send = (model: LanguageModel) =>
        streamResponse({ ...options, model, timeout: modelOutputTimeout, maxRetries: 1 });
      const model = currentModel();
      const verifiedAt = reached.verifiedAt;
      try {
        return await send(model);
      } catch (cause) {
        if (!rejectedKey(cause) || signal.aborted) throw cause;
        const renewed = currentModel();
        if (reached.verifiedAt === verifiedAt) throw cause;
        return send(renewed);
      }
    };
    const generate = async (options: ModelRequest) => {
      if (!cloud) return stream(options);
      const exit = await Effect.runPromiseExit(
        Effect.tryPromise({ try: () => stream(options), catch: (cause) => cause }).pipe(
          Semaphore.withPermit(cloudRequests),
        ),
        { signal },
      );
      if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);
      return exit.value;
    };
    return { connection, cloud, generate, assertCurrent };
  }

  async function translateTranscript(
    job: TranslationJob,
    source: Transcript,
    model: ReturnType<typeof requestModel>,
    signal: AbortSignal,
    metrics: ReturnType<typeof translationMetrics>,
  ) {
    const passages = transcriptPassages(source.words);
    const previous =
      !job.fresh && job.transcript && job.sources
        ? { sources: job.sources, words: job.transcript.words }
        : null;
    const { reused } = matchTranslation(previous, passages);
    const planned = preparePassages(passages, [
      translationPromptVersion,
      job.language,
      job.sourceLanguage,
      model.connection.id,
      job.modelId,
    ]);
    const needed = planned.filter((_, index) => !reused[index]);
    const saved = reusablePassages(job, new Set(needed.map(({ key }) => key)));
    await translatePassages({
      generate: model.generate,
      passages: needed,
      saved,
      done: passages.length - needed.length,
      language: job.language,
      sourceLanguage: job.sourceLanguage,
      contextTokens: job.contextTokens,
      concurrency: model.cloud ? cloudConcurrency : 1,
      signal,
      ensureCurrent: model.assertCurrent,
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
    const words = withSpans(passages).flatMap((passage, index) => {
      const kept = reused[index];
      if (kept) return kept;
      const text = saved.get(planned[index]?.key ?? "");
      if (text === undefined) throw new Error("Translation does not cover every passage");
      return passageWords(passage.span, passage.speaker, text);
    });
    return {
      transcript: Schema.decodeUnknownSync(Transcript)({ language: job.language, words }),
      sources: translatedSources(passages),
    };
  }

  async function translateSummary(
    job: TranslationJob,
    model: ReturnType<typeof requestModel>,
    signal: AbortSignal,
  ) {
    const overview = readOverview(database, job.mediaId);
    const translated = translatedChapterRows(database, job.mediaId, job.language);
    const writesSummary =
      overview.summary !== null &&
      (job.fresh || job.summary === null || job.summarySourceAt !== overview.summaryUpdatedAt);
    const chapters = overview.chapters.filter(
      (chapter) => job.fresh || translated.get(chapter.id)?.sourceTitle !== chapter.title,
    );
    const cleared = { summary: null, keyPoints: null, summarySourceAt: null, summaryError: null };
    const basedOn = overview.summaryUpdatedAt;
    if (!writesSummary && chapters.length === 0)
      return {
        basedOn,
        fields: overview.summary === null ? cleared : { summaryError: null },
        chapters: [],
      };
    try {
      const output = await translateOverview({
        generate: model.generate,
        source: {
          summary: writesSummary ? overview.summary : null,
          keyPoints: writesSummary ? overview.keyPoints.map((point) => point.text) : [],
          chapters,
        },
        language: job.language,
        sourceLanguage: job.sourceLanguage,
        contextTokens: job.contextTokens,
        signal,
      });
      return {
        basedOn,
        fields:
          overview.summary === null
            ? cleared
            : writesSummary && output.summary !== null
              ? {
                  summary: output.summary,
                  keyPoints: overview.keyPoints.map((point, index) => ({
                    startMs: point.startMs,
                    text: output.keyPoints[index] ?? point.text,
                  })),
                  summarySourceAt: overview.summaryUpdatedAt,
                  summaryError: null,
                }
              : { summaryError: null },
        chapters: output.chapters.map((chapter) => ({
          ...chapter,
          sourceTitle: chapters.find((entry) => entry.id === chapter.id)?.title ?? chapter.title,
        })),
      };
    } catch (cause) {
      signal.throwIfAborted();
      if (!(cause instanceof MediaError) || cause.reason === "conflict") throw cause;
      return { basedOn, fields: { summaryError: cause.message }, chapters: [] };
    }
  }

  async function perform(job: TranslationJob, signal: AbortSignal) {
    const controller = new AbortController();
    active.set(job.attempt, controller);
    const startedAt = Date.now();
    const metrics = translationMetrics();
    let outcome: "completed" | "failed" | "cancelled" | "interrupted" = "completed";
    let unexpected: unknown;
    try {
      const source = sourceTranscript(database, job.mediaId);
      if (!source?.transcript || (job.scope === "all" && source.revision !== job.sourceRevision))
        throw changed();
      if (!job.connectionId) throw disconnected();
      const abortSignal = AbortSignal.any([signal, controller.signal]);
      const model = requestModel(job, job.connectionId, abortSignal);
      const result =
        job.scope === "all"
          ? await translateTranscript(job, source.transcript, model, abortSignal, metrics)
          : null;
      const summary = await translateSummary(job, model, abortSignal);
      abortSignal.throwIfAborted();
      const summaryQueued = database.transaction((transaction) => {
        if (
          job.scope === "all" &&
          sourceTranscript(transaction, job.mediaId)?.revision !== job.sourceRevision
        )
          throw changed();
        const current = readOverview(transaction, job.mediaId);
        const summaryCurrent = current.summaryUpdatedAt === summary.basedOn;
        const chapters = summary.chapters.filter((chapter) =>
          current.chapters.some(
            ({ id, title }) => id === chapter.id && title === chapter.sourceTitle,
          ),
        );
        const published = transaction
          .update(translations)
          .set({
            status: "completed",
            error: null,
            ...(summaryCurrent ? summary.fields : {}),
            ...(result
              ? {
                  transcript: result.transcript,
                  sources: result.sources,
                  revision: sql`${translations.revision} + 1`,
                  resultRevision: sql`${translations.revision} + 1`,
                  resultSourceRevision: job.sourceRevision,
                  translatedAt: Date.now(),
                  translatedBy: job.modelName,
                }
              : {}),
          })
          .where(forAttempt(job))
          .run();
        if (!published.changes) throw notRunning();
        if (result)
          clearVersionHistory(transaction, { mediaId: job.mediaId, version: job.language });
        for (const chapter of chapters)
          transaction
            .insert(translationChapters)
            .values({
              mediaId: job.mediaId,
              language: job.language,
              chapterId: chapter.id,
              ...chapter,
            })
            .onConflictDoUpdate({
              target: [
                translationChapters.mediaId,
                translationChapters.language,
                translationChapters.chapterId,
              ],
              set: { title: chapter.title, sourceTitle: chapter.sourceTitle },
            })
            .run();
        setSearchTranslations(transaction, job.mediaId);
        return (
          !summaryCurrent &&
          current.summary !== null &&
          queueSummary(transaction, job.mediaId, job.language)
        );
      });
      if (summaryQueued) wake();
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
        scope: job.scope,
        outcome,
        queueMs: startedAt - job.queuedAt,
        workMs: Date.now() - startedAt,
        ...metrics,
      },
      unexpected,
    };
  }

  const worker = (queue: Queue.Queue<void>, cloud: boolean) =>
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
                  forTranslation(queued.mediaId, queued.language),
                  eq(translations.status, "queued"),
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
            new MediaError("storage", "Could not save translation progress.", cause),
        });
        if (unexpected !== undefined)
          yield* Effect.logError("Translation job failed unexpectedly", unexpected);
        return yield* Effect.logInfo("Translation job finished", report);
      }),
    );

  const queue = (mediaId: string, request: TranslationRequest, continues: boolean) =>
    storage(() => {
      requireMedia(mediaId);
      const queued = database.transaction((transaction) => {
        const existing = translationRow(transaction, mediaId, request.language);
        const source = sourceTranscript(transaction, mediaId);
        if (!source?.transcript?.words.length)
          throw new MediaError("invalid", "Complete a transcript before translating it.");
        if (source.revision !== request.sourceRevision) throw changed();
        if (existing && translationActive(existing)) return false;
        const running = transaction
          .select({ language: translations.language })
          .from(translations)
          .where(
            and(
              eq(translations.mediaId, mediaId),
              eq(translations.scope, "all"),
              inArray(translations.status, activeStatuses),
            ),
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
        if (
          !request.fresh &&
          existing?.status === "completed" &&
          existing.summaryError === null &&
          staleness(transaction, existing, source, readOverview(transaction, mediaId)) === null
        )
          return false;
        if (request.fresh && !continues)
          transaction
            .delete(translationPassages)
            .where(forCheckpoints({ mediaId, language: request.language }))
            .run();
        const next = {
          sourceLanguage: request.sourceLanguage,
          sourceRevision: request.sourceRevision,
          attempt: randomUUID(),
          connectionId: request.model.connectionId,
          modelId: request.model.modelId,
          modelName: request.model.modelName,
          contextTokens: request.model.contextTokens,
          scope: "all" as const,
          fresh: request.fresh,
          status: "queued" as const,
          done: 0,
          total: 0,
          error: null,
          queuedAt: Date.now(),
        };
        transaction
          .insert(translations)
          .values({
            mediaId,
            language: request.language,
            revision: deletedRevision(transaction, mediaId, request.language),
            ...next,
          })
          .onConflictDoUpdate({
            target: [translations.mediaId, translations.language],
            set: next,
          })
          .run();
        return true;
      });
      if (queued) wake();
      return statusOf(mediaId, request.language);
    });

  const retrySummary = (mediaId: string, language: TranslationLanguage) =>
    storage(() => {
      requireMedia(mediaId);
      const row = translationRow(database, mediaId, language);
      if (!row?.transcript) throw new MediaError("notFound", "This translation is not ready.");
      if (!translationActive(row)) {
        if (!row.connectionId)
          throw new MediaError(
            "unavailable",
            "The model connection was removed. Translate again with another model.",
          );
        if (queueSummary(database, mediaId, language, row.fresh)) wake();
      }
      return statusOf(mediaId, language);
    });

  return {
    list: (mediaId: string) =>
      storage(() => {
        requireMedia(mediaId);
        const source = sourceTranscript(database, mediaId);
        const overview = readOverview(database, mediaId);
        return Schema.decodeUnknownSync(TranslationList)(
          database
            .select()
            .from(translations)
            .where(eq(translations.mediaId, mediaId))
            .orderBy(asc(translations.language))
            .all()
            .map((row) => describe(database, row, source, overview)),
        );
      }),
    view: (mediaId: string, language: TranslationLanguage) =>
      storage(() => {
        requireMedia(mediaId);
        return translationView(database, mediaId, language);
      }),
    enqueue: (mediaId: string, request: TranslationRequest) => queue(mediaId, request, false),
    resume: (mediaId: string, language: TranslationLanguage) =>
      Effect.flatMap(
        storage(() => {
          requireMedia(mediaId);
          const row = translationRow(database, mediaId, language);
          if (!row) throw new MediaError("notFound", "This translation no longer exists.");
          if (!row.connectionId)
            throw new MediaError(
              "unavailable",
              "The model connection was removed. Translate again with another model.",
            );
          if (row.scope === "overview" && row.status !== "completed") return null;
          const source = sourceTranscript(database, mediaId);
          if (!source)
            throw new MediaError("invalid", "Complete a transcript before translating it.");
          return {
            sourceRevision: source.revision,
            language,
            sourceLanguage: row.sourceLanguage,
            fresh: row.fresh && row.status !== "completed",
            model: {
              connectionId: row.connectionId,
              modelId: row.modelId,
              modelName: row.modelName,
              contextTokens: row.contextTokens,
            },
          };
        }),
        (request) => (request ? queue(mediaId, request, true) : retrySummary(mediaId, language)),
      ),
    retrySummary,
    refreshSummaries: (transaction: Pick<AppDatabase, "select" | "update">, mediaId: string) => {
      let queued = false;
      for (const { language } of transaction
        .select({ language: translations.language })
        .from(translations)
        .where(and(eq(translations.mediaId, mediaId), isNotNull(translations.transcript)))
        .all())
        queued = queueSummary(transaction, mediaId, language) || queued;
      return queued;
    },
    wake,
    editSummary: (mediaId: string, language: TranslationLanguage, edit: TranslatedSummaryEdit) =>
      storage(() => {
        requireMedia(mediaId);
        database.transaction((transaction) => {
          const row = translationRow(transaction, mediaId, language);
          if (!row?.summary || !row.keyPoints)
            throw new MediaError("notFound", "This summary has no translation to edit.");
          if (translationActive(row))
            throw new MediaError(
              "conflict",
              "Wait for the translation to finish, or stop it, before editing the summary.",
            );
          if (edit.keyPoints.length !== row.keyPoints.length)
            throw new MediaError(
              "invalid",
              "Key points follow the original summary. Change their number in the original.",
            );
          transaction
            .update(translations)
            .set({
              summary: edit.text.trim(),
              keyPoints: row.keyPoints.map((point, index) => ({
                startMs: point.startMs,
                text: edit.keyPoints[index]?.trim() ?? point.text,
              })),
            })
            .where(forTranslation(mediaId, language))
            .run();
          setSearchTranslations(transaction, mediaId);
        });
        return translationView(database, mediaId, language);
      }),
    cancel: (mediaId: string, language: TranslationLanguage, attempt: string) =>
      storage(() => {
        requireMedia(mediaId);
        const stopped = database
          .update(translations)
          .set({ status: "cancelled" })
          .where(
            and(
              forTranslation(mediaId, language),
              eq(translations.attempt, attempt),
              inArray(translations.status, activeStatuses),
            ),
          )
          .returning({ attempt: translations.attempt })
          .get();
        if (stopped) active.get(stopped.attempt)?.abort();
        return statusOf(mediaId, language);
      }),
    remove: (mediaId: string, language: TranslationLanguage) =>
      storage(() => {
        requireMedia(mediaId);
        const removed = database.transaction((transaction) => {
          const row = transaction
            .delete(translations)
            .where(forTranslation(mediaId, language))
            .returning({ attempt: translations.attempt, revision: translations.revision })
            .get();
          if (!row) throw new MediaError("notFound", "This translation no longer exists.");
          transaction
            .insert(deletedTranslationRevisions)
            .values({ mediaId, language, revision: row.revision })
            .onConflictDoUpdate({
              target: [deletedTranslationRevisions.mediaId, deletedTranslationRevisions.language],
              set: { revision: row.revision },
            })
            .run();
          clearVersionHistory(transaction, { mediaId, version: language });
          setSearchTranslations(transaction, mediaId);
          return row;
        });
        active.get(removed.attempt)?.abort();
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

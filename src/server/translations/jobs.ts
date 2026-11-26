import { randomUUID } from "node:crypto";
import { and, asc, eq, getTableColumns, inArray } from "drizzle-orm";
import { Effect, Schema } from "effect";
import {
  TranslationResult,
  TranslationList,
  TranslationStatus,
  translationActive,
  type TranslationLanguage,
  type TranslationRequest,
} from "../../shared/contracts/translations.ts";
import { Transcript } from "../../shared/contracts/transcriptions.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";
import { findConnection } from "../ask/connections.ts";
import { languageModel } from "../ask/providers.ts";
import type { AppDatabase } from "../db/database.ts";
import { MediaError } from "../media/error.ts";
import { mediaItems } from "../media/media.schema.ts";
import { transcriptionJobs } from "../transcriptions/transcriptions.schema.ts";
import { translatePassages } from "./translate.ts";
import { translations } from "./translations.schema.ts";

const activeStatuses = ["queued", "running"] as const;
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
const changed = () =>
  new MediaError("conflict", "The original transcript changed. Translate the current transcript.");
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

type TranslationRow = typeof translations.$inferSelect;

const forLanguage = (mediaId: string, language: TranslationLanguage) =>
  and(eq(translations.mediaId, mediaId), eq(translations.language, language));
const forAttempt = (job: TranslationRow) =>
  and(
    forLanguage(job.mediaId, job.language),
    eq(translations.attempt, job.attempt),
    eq(translations.status, "running"),
  );

export function createTranslations(database: AppDatabase, createModel = languageModel) {
  const rowStatus = (mediaId: string, language: TranslationLanguage) =>
    database.select(statusColumns).from(translations).where(forLanguage(mediaId, language)).get();
  const source = (mediaId: string, executor: Pick<AppDatabase, "select"> = database) =>
    executor
      .select({ revision: transcriptionJobs.revision, transcript: transcriptionJobs.transcript })
      .from(transcriptionJobs)
      .where(eq(transcriptionJobs.mediaId, mediaId))
      .get();
  const sourceRevision = (mediaId: string) =>
    database
      .select({ revision: transcriptionJobs.revision })
      .from(transcriptionJobs)
      .where(eq(transcriptionJobs.mediaId, mediaId))
      .get()?.revision;
  let active: { attempt: string; controller: AbortController } | undefined;
  let started = false;

  async function perform(job: TranslationRow, signal: AbortSignal) {
    const assertCurrent = () => {
      if (sourceRevision(job.mediaId) !== job.revision) throw changed();
      if (!job.connectionId || !findConnection(database, job.connectionId)) throw disconnected();
    };
    const controller = new AbortController();
    active = { attempt: job.attempt, controller };
    try {
      const original = source(job.mediaId);
      if (original?.revision !== job.revision) throw changed();
      const transcript = Schema.decodeUnknownSync(Transcript)(original.transcript);
      const passages = transcriptPassages(transcript.words);
      const connection = job.connectionId ? findConnection(database, job.connectionId) : undefined;
      if (!connection) throw disconnected();
      const abortSignal = AbortSignal.any([signal, controller.signal]);
      const translated = await translatePassages({
        model: createModel(connection, job.modelId),
        passages,
        language: job.language,
        sourceLanguage: job.sourceLanguage,
        contextTokens: job.contextTokens,
        signal: abortSignal,
        onProgress: (done) => {
          assertCurrent();
          const updated = database
            .update(translations)
            .set({ done, total: passages.length })
            .where(forAttempt(job))
            .run();
          if (!updated.changes) throw new MediaError("conflict", "The translation was stopped.");
        },
      });
      abortSignal.throwIfAborted();
      database.transaction((transaction) => {
        const current = source(job.mediaId, transaction);
        if (current?.revision !== job.revision) throw changed();
        transaction
          .update(translations)
          .set({
            status: "completed",
            resultRevision: job.revision,
            result: Schema.decodeUnknownSync(TranslationResult)({
              language: job.language,
              revision: job.revision,
              passages: translated,
              speakers: current.transcript?.speakers ?? [],
            }),
          })
          .where(forAttempt(job))
          .run();
      });
    } catch (cause) {
      if (signal.aborted || controller.signal.aborted) return;
      if (!(cause instanceof MediaError)) throw cause;
      database
        .update(translations)
        .set({ status: "failed", error: cause.message })
        .where(forAttempt(job))
        .run();
    } finally {
      active = undefined;
    }
  }

  const worker = Effect.forever(
    Effect.gen(function* () {
      const next = yield* storage(() =>
        database.transaction((transaction) => {
          const queued = transaction
            .select()
            .from(translations)
            .where(eq(translations.status, "queued"))
            .orderBy(asc(translations.queuedAt))
            .limit(1)
            .get();
          if (!queued) return undefined;
          return transaction
            .update(translations)
            .set({ status: "running" })
            .where(
              and(forLanguage(queued.mediaId, queued.language), eq(translations.status, "queued")),
            )
            .returning()
            .get();
        }),
      );
      if (!next) return yield* Effect.sleep("300 millis");
      return yield* Effect.tryPromise({
        try: (signal) => perform(next, signal),
        catch: (cause) => new MediaError("storage", "Could not save translation progress.", cause),
      });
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
        const current = source(mediaId);
        return Schema.decodeUnknownSync(TranslationResult)(
          current?.revision === row.result.revision
            ? { ...row.result, speakers: current.transcript?.speakers ?? [] }
            : row.result,
        );
      }),
    enqueue: (mediaId: string, request: TranslationRequest) =>
      storage(() =>
        database.transaction((transaction) => {
          const existing = rowStatus(mediaId, request.language);
          const original = source(mediaId, transaction);
          if (!original?.transcript?.words.length)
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
      ),
    cancel: (mediaId: string, language: TranslationLanguage) =>
      storage(() => {
        const stopped = database
          .update(translations)
          .set({ status: "cancelled" })
          .where(and(forLanguage(mediaId, language), inArray(translations.status, activeStatuses)))
          .returning({ ...statusColumns, attempt: translations.attempt })
          .get();
        if (stopped && active?.attempt === stopped.attempt) active.controller.abort();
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
        return yield* Effect.forkScoped(worker);
      }),
  };
}

export type Translations = ReturnType<typeof createTranslations>;

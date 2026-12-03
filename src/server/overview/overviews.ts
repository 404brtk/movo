import { randomUUID } from "node:crypto";
import { generateText } from "ai";
import { and, asc, eq, getTableColumns, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import {
  RecordingOverview,
  type ChapterCreate,
  type ChapterUpdate,
  type OverviewScope,
  type SummaryEdit,
} from "../../shared/contracts/overview.ts";
import { formatMoment } from "../../shared/chapters.ts";
import type { Transcript, TranscriptionJob } from "../../shared/contracts/transcriptions.ts";
import type { AppDatabase } from "../db/database.ts";
import { aiConnections, askSettings } from "../ask/ask.schema.ts";
import { describeFailure, fallbackContextTokens, type AskBoundaries } from "../ask/ask.ts";
import { isContextOverflow } from "../ask/model-errors.ts";
import { calibratedCharactersPerToken, trimThreshold } from "../ask/prompt.ts";
import { languageModel } from "../ask/providers.ts";
import { answerFromTranscriptParts } from "../ask/scan.ts";
import { transcriptContext } from "../ask/transcript-context.ts";
import { MediaError } from "../media/error.ts";
import type { createMediaLibrary } from "../media/library.ts";
import { mediaItems } from "../media/media.schema.ts";
import { setSearchSummary } from "../media/search.ts";
import { transcriptionJobs } from "../transcriptions/transcriptions.schema.ts";
import type { Transcriptions } from "../transcriptions/jobs.ts";
import type { TranslationLanguage } from "../../shared/contracts/languages.ts";
import type { Translations } from "../translations/jobs.ts";
import {
  chapterTranslations,
  clearTranslatedSummaries,
  restoreChapterTranslations,
  setTranslatedChapter,
} from "../translations/storage.ts";
import { chapterTitle } from "./chapters.ts";
import {
  normalizeOverview,
  notesInstruction,
  notesPrompt,
  overviewInstructions,
  parseOverview,
  writesChapters,
  writesSummary,
} from "./model-output.ts";
import { recordingChapters, recordingOverviews } from "./overview.schema.ts";
import { ensureOverview, replaceChapters, updateOverview } from "./storage.ts";
import { changedPlaces, summaryBasis } from "./summary-basis.ts";

export interface OverviewServices {
  library: Pick<ReturnType<typeof createMediaLibrary>, "get">;
  transcriptions: Pick<Transcriptions, "get">;
  translations: Pick<Translations, "refreshSummaries" | "wake">;
}

const interruptedMessage = "Movo stopped before the summary was finished. Try again.";
const writingConflict = "Wait for the summary to finish, or stop it.";

const storage = <A>(operation: () => A) =>
  Effect.try({
    try: operation,
    catch: (cause) =>
      cause instanceof MediaError
        ? cause
        : new MediaError(
            "storage",
            "Could not save the summary or chapters. Check the database and disk space.",
            cause,
          ),
  });

const clearedWriting = {
  writingScope: null,
  writingPart: null,
  writingParts: null,
} as const;

type SummarizedTranscript = Pick<TranscriptionJob, "resultRevision" | "transcript">;

interface TranscriptState {
  revision: number;
  resultRevision: number;
  speakers: string;
  transcript: () => Transcript | null;
}

const stateOf = (job: TranscriptionJob | null): TranscriptState | null =>
  job?.transcript
    ? {
        revision: job.revision,
        resultRevision: job.resultRevision,
        speakers: JSON.stringify(job.transcript.speakers ?? []),
        transcript: () => job.transcript,
      }
    : null;

const { summaryBasis: _summaryBasis, ...overviewColumns } = getTableColumns(recordingOverviews);

const summarizedFrom = (job: SummarizedTranscript | null) => ({
  summaryBasis: job?.transcript ? summaryBasis(job.transcript) : null,
  summaryResultRevision: job?.transcript ? job.resultRevision : null,
});

const overlaps = (writing: OverviewScope | null, part: "summary" | "chapters") =>
  writing !== null && (writing === "all" || writing === part);

const activeScope = (
  row: Pick<typeof recordingOverviews.$inferSelect, "writingError" | "writingScope"> | undefined,
) => (row && row.writingError === null ? row.writingScope : null);

function requireChapterStart(startMs: number, durationMs: number) {
  if (startMs >= durationMs) throw new MediaError("invalid", "Choose a time inside the recording.");
}

export function createOverviews(
  database: AppDatabase,
  services: OverviewServices,
  boundaries: Pick<AskBoundaries, "languageModel"> = { languageModel },
) {
  const live = new Map<string, { controller: AbortController; done: Promise<void> }>();
  const freshness = new Map<string, { key: string; stale: RecordingOverview["stale"] }>();
  const saveSummary = (
    target: Parameters<typeof updateOverview>[0],
    mediaId: string,
    changes: Parameters<typeof updateOverview>[2],
  ) => {
    updateOverview(target, mediaId, changes);
    freshness.delete(mediaId);
  };

  const row = (mediaId: string) =>
    database
      .select(overviewColumns)
      .from(recordingOverviews)
      .where(eq(recordingOverviews.mediaId, mediaId))
      .get();
  const compareWithBasis = (
    mediaId: string,
    transcript: Transcript | null,
  ): RecordingOverview["stale"] => {
    const basis = database
      .select({ basis: recordingOverviews.summaryBasis })
      .from(recordingOverviews)
      .where(eq(recordingOverviews.mediaId, mediaId))
      .get()?.basis;
    if (!basis) return { reason: "unverified" };
    if (!transcript) return null;
    const places = changedPlaces(basis, transcript);
    return places === 0 ? null : { reason: "changed", places };
  };
  const staleness = (
    mediaId: string,
    stored: NonNullable<ReturnType<typeof row>>,
    state: TranscriptState | null,
  ): RecordingOverview["stale"] => {
    if (stored.summary === null || stored.summaryResultRevision === null || !state) return null;
    if (stored.summaryResultRevision !== state.resultRevision)
      return { reason: "transcribed-again" };
    const key = JSON.stringify([stored.summaryUpdatedAt, state.revision, state.speakers]);
    const cached = freshness.get(mediaId);
    if (cached?.key === key) return cached.stale;
    const stale = compareWithBasis(mediaId, state.transcript());
    freshness.set(mediaId, { key, stale });
    return stale;
  };
  const chapters = (mediaId: string) =>
    database
      .select({
        id: recordingChapters.id,
        startMs: recordingChapters.startMs,
        title: recordingChapters.title,
      })
      .from(recordingChapters)
      .where(eq(recordingChapters.mediaId, mediaId))
      .orderBy(asc(recordingChapters.startMs))
      .all();
  const describe = (mediaId: string, state: TranscriptState | null) => {
    const stored = row(mediaId);
    return Schema.decodeUnknownSync(RecordingOverview)({
      summary:
        stored?.summary && stored.summarySource && stored.summaryUpdatedAt
          ? {
              text: stored.summary,
              keyPoints: stored.keyPoints ?? [],
              source: stored.summarySource,
              modelName: stored.summaryModelName,
              updatedAt: stored.summaryUpdatedAt,
            }
          : null,
      stale: stored ? staleness(mediaId, stored, state) : null,
      chapters: chapters(mediaId),
      chaptersSource: stored?.chaptersSource ?? null,
      writing:
        stored && activeScope(stored)
          ? { scope: stored.writingScope, part: stored.writingPart, parts: stored.writingParts }
          : null,
      failure:
        stored?.writingError && stored.writingErrorKind && stored.writingScope
          ? {
              scope: stored.writingScope,
              message: stored.writingError,
              kind: stored.writingErrorKind,
            }
          : null,
    });
  };

  const recording = (mediaId: string) =>
    Effect.all({
      item: services.library.get(mediaId),
      job: services.transcriptions.get(mediaId),
    });

  const overview = (mediaId: string) =>
    Effect.flatMap(services.library.get(mediaId), () =>
      storage(() => {
        const version = database
          .select({
            revision: transcriptionJobs.revision,
            resultRevision: transcriptionJobs.resultRevision,
            speakers: sql<string>`coalesce(json_extract(${transcriptionJobs.transcript}, '$.speakers'), '[]')`,
          })
          .from(transcriptionJobs)
          .where(
            and(eq(transcriptionJobs.mediaId, mediaId), isNotNull(transcriptionJobs.transcript)),
          )
          .get();
        return describe(
          mediaId,
          version
            ? {
                ...version,
                transcript: () =>
                  database
                    .select({ transcript: transcriptionJobs.transcript })
                    .from(transcriptionJobs)
                    .where(eq(transcriptionJobs.mediaId, mediaId))
                    .get()?.transcript ?? null,
              }
            : null,
        );
      }),
    );

  const changeReturning = <Applied>(
    mediaId: string,
    part: "summary" | "chapters",
    apply: (context: { durationMs: number; job: TranscriptionJob | null }) => Applied,
  ) =>
    Effect.gen(function* () {
      const { item, job } = yield* recording(mediaId);
      return yield* storage(() => {
        const applied = database.transaction(() => {
          if (overlaps(activeScope(row(mediaId)), part))
            throw new MediaError("conflict", writingConflict);
          return apply({ durationMs: item.durationSeconds * 1000, job });
        });
        return { overview: describe(mediaId, stateOf(job)), applied };
      });
    });

  const change = (
    mediaId: string,
    part: "summary" | "chapters",
    apply: (context: { durationMs: number; job: TranscriptionJob | null }) => void,
  ) => changeReturning(mediaId, part, apply).pipe(Effect.map((changed) => changed.overview));

  const requireFreeStart = (mediaId: string, startMs: number, exceptId?: string) => {
    const taken = database
      .select({ id: recordingChapters.id })
      .from(recordingChapters)
      .where(
        and(
          eq(recordingChapters.mediaId, mediaId),
          eq(recordingChapters.startMs, startMs),
          exceptId ? ne(recordingChapters.id, exceptId) : undefined,
        ),
      )
      .get();
    if (taken)
      throw new MediaError(
        "conflict",
        `Another chapter already starts at ${formatMoment(startMs)}.`,
      );
  };

  async function produce(mediaId: string, scope: OverviewScope, signal: AbortSignal) {
    const settings = database.select().from(askSettings).get();
    const connection = settings
      ? database
          .select()
          .from(aiConnections)
          .where(eq(aiConnections.id, settings.connectionId))
          .get()
      : undefined;
    if (!settings || !connection) {
      updateOverview(database, mediaId, {
        ...clearedWriting,
        writingScope: scope,
        writingError: "Connect a model in Settings to write a summary.",
        writingErrorKind: "model",
      });
      return;
    }
    try {
      const { item, job } = await Effect.runPromise(recording(mediaId), { signal });
      if (!job?.transcript?.words.length)
        throw new MediaError("invalid", "Transcribe this recording before writing a summary.");
      const context = transcriptContext(item.title, job.revision, job.transcript);
      const model = boundaries.languageModel(connection, settings.modelId);
      const read = async (instructions: string, prompt: string) =>
        (await generateText({ model, instructions, prompt, abortSignal: signal })).text;
      const instructions = overviewInstructions(scope);
      const budget = Math.floor(
        (settings.contextTokens ?? fallbackContextTokens[connection.kind]) *
          trimThreshold *
          calibratedCharactersPerToken(undefined),
      );
      let answer: string | undefined;
      if (instructions.length + context.text.length <= budget) {
        try {
          answer = await read(instructions, context.text);
        } catch (error) {
          if (!isContextOverflow(error)) throw error;
        }
      }
      if (answer === undefined) {
        answer = await answerFromTranscriptParts(
          {
            title: context.title,
            lines: context.lines,
            instruction: notesInstruction,
            callCharacters: budget,
            resultCharacters: budget - instructions.length - notesPrompt(context.title, "").length,
            read,
            tooLong: isContextOverflow,
            onProgress: (done, total) =>
              updateOverview(database, mediaId, {
                writingPart: Math.min(done + 1, total),
                writingParts: total,
              }),
          },
          (notes) => {
            updateOverview(database, mediaId, { writingPart: null, writingParts: null });
            return read(instructions, notesPrompt(context.title, notes));
          },
        );
      }
      const written = normalizeOverview(
        parseOverview(answer, scope),
        context.moments,
        item.durationSeconds * 1000,
      );
      signal.throwIfAborted();
      const queued = database.transaction((transaction) => {
        if (!transaction.select().from(mediaItems).where(eq(mediaItems.id, mediaId)).get())
          return false;
        if (writesSummary(scope) && written.summary) {
          saveSummary(transaction, mediaId, {
            summary: written.summary,
            keyPoints: written.keyPoints,
            summarySource: "model",
            summaryModelName: settings.modelName,
            ...summarizedFrom(job),
            summaryUpdatedAt: Date.now(),
          });
          setSearchSummary(transaction, mediaId, {
            text: written.summary,
            keyPoints: written.keyPoints,
          });
        }
        if (writesChapters(scope)) replaceChapters(transaction, mediaId, written.chapters, "model");
        updateOverview(transaction, mediaId, {
          ...clearedWriting,
          writingError: null,
          writingErrorKind: null,
        });
        return services.translations.refreshSummaries(transaction, mediaId);
      });
      if (queued) services.translations.wake();
    } catch (error) {
      if (!row(mediaId)) return;
      if (signal.aborted) {
        updateOverview(database, mediaId, clearedWriting);
        return;
      }
      const failure =
        error instanceof MediaError
          ? { kind: "other" as const, message: error.message }
          : describeFailure(error, connection, settings.modelName);
      updateOverview(database, mediaId, {
        ...clearedWriting,
        writingScope: scope,
        writingError: failure.message,
        writingErrorKind: failure.kind,
      });
      console.error(error);
    }
  }

  return {
    recover: () =>
      storage(() => {
        database
          .update(recordingOverviews)
          .set({
            writingPart: null,
            writingParts: null,
            writingError: interruptedMessage,
            writingErrorKind: "other",
          })
          .where(
            and(
              isNotNull(recordingOverviews.writingScope),
              isNull(recordingOverviews.writingError),
            ),
          )
          .run();
      }),

    get: overview,

    write: (mediaId: string, scope: OverviewScope) =>
      Effect.gen(function* () {
        const { job } = yield* recording(mediaId);
        yield* storage(() => {
          if (!job?.transcript?.words.length)
            throw new MediaError("conflict", "Transcribe this recording before writing a summary.");
          if (!database.select().from(askSettings).get())
            throw new MediaError(
              "conflict",
              "Connect a model to write a summary, key points and chapters for this recording.",
            );
          if (live.has(mediaId) || activeScope(row(mediaId)))
            throw new MediaError("conflict", writingConflict);
          updateOverview(database, mediaId, {
            ...clearedWriting,
            writingScope: scope,
            writingError: null,
            writingErrorKind: null,
          });
        });
        const controller = new AbortController();
        const done = produce(mediaId, scope, controller.signal)
          .catch((error: unknown) => console.error(error))
          .finally(() => live.delete(mediaId));
        live.set(mediaId, { controller, done });
        return yield* storage(() => describe(mediaId, stateOf(job)));
      }),

    stop: (mediaId: string) =>
      Effect.gen(function* () {
        const current = live.get(mediaId);
        if (current) {
          current.controller.abort();
          yield* Effect.promise(() => current.done);
        }
        return yield* overview(mediaId);
      }),

    editSummary: (mediaId: string, edit: SummaryEdit) =>
      change(mediaId, "summary", ({ durationMs, job }) => {
        if (edit.keyPoints.some((point) => point.startMs >= durationMs))
          throw new MediaError("invalid", "Choose key point times inside the recording.");
        const keyPoints = edit.keyPoints
          .map((point) => ({ startMs: point.startMs, text: point.text.trim() }))
          .toSorted((first, second) => first.startMs - second.startMs);
        const text = edit.text.trim();
        saveSummary(database, mediaId, {
          summary: text,
          keyPoints,
          summarySource: "edited",
          summaryModelName: null,
          ...summarizedFrom(job),
          summaryUpdatedAt: Date.now(),
        });
        setSearchSummary(database, mediaId, { text, keyPoints });
      }),

    deleteSummary: (mediaId: string) =>
      change(mediaId, "summary", () => {
        saveSummary(database, mediaId, {
          summary: null,
          keyPoints: null,
          summarySource: null,
          summaryModelName: null,
          summaryBasis: null,
          summaryResultRevision: null,
          summaryUpdatedAt: null,
        });
        setSearchSummary(database, mediaId, null);
        clearTranslatedSummaries(database, mediaId);
      }),

    createChapter: (mediaId: string, chapter: ChapterCreate, language?: TranslationLanguage) =>
      change(mediaId, "chapters", ({ durationMs }) => {
        requireChapterStart(chapter.startMs, durationMs);
        requireFreeStart(mediaId, chapter.startMs);
        const id = chapter.id ?? randomUUID();
        if (database.select().from(recordingChapters).where(eq(recordingChapters.id, id)).get())
          throw new MediaError("conflict", "This chapter already exists.");
        ensureOverview(database, mediaId);
        database
          .insert(recordingChapters)
          .values({
            id,
            mediaId,
            startMs: chapter.startMs,
            title: chapterTitle(chapter.title),
            createdAt: Date.now(),
          })
          .run();
        if (!row(mediaId)?.chaptersSource)
          updateOverview(database, mediaId, { chaptersSource: "manual" });
        restoreChapterTranslations(database, mediaId, id, chapter.translations ?? []);
        if (language)
          setTranslatedChapter(database, mediaId, language, id, chapterTitle(chapter.title));
      }),

    updateChapter: (
      mediaId: string,
      chapterId: string,
      update: ChapterUpdate,
      language?: TranslationLanguage,
    ) =>
      change(mediaId, "chapters", ({ durationMs }) => {
        const existing = database
          .select()
          .from(recordingChapters)
          .where(and(eq(recordingChapters.mediaId, mediaId), eq(recordingChapters.id, chapterId)))
          .get();
        if (!existing) throw new MediaError("notFound", "This chapter no longer exists.");
        if (update.startMs !== undefined) {
          requireChapterStart(update.startMs, durationMs);
          requireFreeStart(mediaId, update.startMs, chapterId);
        }
        const title = update.title === undefined ? existing.title : chapterTitle(update.title);
        database
          .update(recordingChapters)
          .set({ startMs: update.startMs ?? existing.startMs, title })
          .where(eq(recordingChapters.id, chapterId))
          .run();
        if (language && update.title !== undefined)
          setTranslatedChapter(database, mediaId, language, chapterId, title);
      }),

    deleteChapter: (mediaId: string, chapterId: string) =>
      changeReturning(mediaId, "chapters", (): ChapterCreate => {
        const translations = chapterTranslations(database, mediaId, chapterId);
        const chapter = database
          .delete(recordingChapters)
          .where(and(eq(recordingChapters.mediaId, mediaId), eq(recordingChapters.id, chapterId)))
          .returning({
            id: recordingChapters.id,
            startMs: recordingChapters.startMs,
            title: recordingChapters.title,
          })
          .get();
        if (!chapter) throw new MediaError("notFound", "This chapter no longer exists.");
        if (chapters(mediaId).length === 0)
          updateOverview(database, mediaId, { chaptersSource: null });
        return { ...chapter, translations };
      }).pipe(Effect.map((changed) => ({ overview: changed.overview, removed: changed.applied }))),

    deleteChapters: (mediaId: string) =>
      change(mediaId, "chapters", () => replaceChapters(database, mediaId, [], "manual")),

    close: () =>
      Effect.promise(async () => {
        for (const { controller } of live.values()) controller.abort();
        await Promise.all([...live.values()].map(({ done }) => done));
      }),
  };
}

export type Overviews = ReturnType<typeof createOverviews>;

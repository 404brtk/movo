import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { and, asc, eq, notInArray, sql } from "drizzle-orm";
import type { SQLiteUpdateSetSource } from "drizzle-orm/sqlite-core";
import { Cause, Effect, Exit, Fiber, Result, Schema, Semaphore } from "effect";
import {
  maxTranscriptWords,
  Transcript,
  TranscriptionJob,
  type PassageEdit,
  type SpeakerAssignment,
  type SpeakerMerge,
  type SpeakerRename,
  type PassageCorrection,
  type TranscriptChangeSource,
  type TranscriptCorrection,
  type TranscriptionDevice,
  type TranscriptionPhase,
  type TranscriptReplace,
  type TranscriptRestore,
  type TranscriptUndo,
} from "../../shared/contracts/transcriptions.ts";
import {
  applyPatch,
  assignSpeaker,
  diffWords,
  editWords,
  invertPatch,
  isCorrection,
  mergeSpeaker,
  replaceRanges,
  replaceWords,
} from "../../shared/transcript-edits.ts";
import type { DictionaryEntry } from "../../shared/contracts/dictionary.ts";
import type { TranslationView } from "../../shared/contracts/translations.ts";
import type { TranslationLanguage } from "../../shared/contracts/languages.ts";
import { dictionaryFixes } from "../../shared/transcript-dictionary.ts";
import { transcriptSpeakers } from "../../shared/transcript-speakers.ts";
import { MediaId } from "../../shared/contracts/media.ts";
import type { SpeakerModelId } from "../../shared/contracts/models.ts";
import type { AppDatabase } from "../db/database.ts";
import { readSpeakerModelId } from "../models/speaker-labels.ts";
import { createMediaLibrary } from "../media/library.ts";
import { MediaError } from "../media/error.ts";
import type { MediaTools } from "../media-tools/tools.ts";
import { setSearchTranscript } from "../media/search.ts";
import {
  editableTranslation,
  saveTranslatedTranscript,
  translationView,
} from "../translations/storage.ts";
import {
  type HistoryScope,
  hasVersion,
  versionBefore,
  latestRestore,
  listChanges,
  changePlaces,
  patchesBackTo,
  recordChange,
  removeChange,
  restartHistory,
} from "./history.ts";
import { addFixes, applyDictionary } from "./dictionary-store.ts";
import { queueTranscription } from "./queue.ts";
import type { QueueEvents } from "../notifications.ts";
import { restartCorrection, stopCorrection } from "../corrections/queue.ts";
import { transcriptionJobs, type transcriptChanges } from "./transcriptions.schema.ts";

type TranscriptWriter = Pick<
  AppDatabase,
  "select" | "update" | "insert" | "delete" | "run" | "all"
>;

export type SavedChangeHook = (
  transaction: TranscriptWriter,
  saved: { revision: number; places: number },
) => void;

interface TranscriptStore<Result> {
  scope: HistoryScope;
  check: Effect.Effect<unknown, MediaError>;
  load: Effect.Effect<
    { transcript: Transcript; revision: number; resultRevision: number },
    MediaError
  >;
  save: (transaction: TranscriptWriter, transcript: Transcript, revision: number) => void;
  result: Effect.Effect<Result, MediaError>;
}

type ChangePlan = Effect.Effect<
  Pick<
    typeof transcriptChanges.$inferInsert,
    "kind" | "restoredRevision" | "patch" | "modelName"
  > & {
    replacing?: { revision: number; words: Transcript["words"] } | undefined;
  },
  MediaError
>;

export interface TranscriptionRequest {
  path: string;
  directory: string;
  speakerModelId: SpeakerModelId | null;
}

export interface TranscriptionReport {
  phase: (phase: TranscriptionPhase) => void;
  device: (device: TranscriptionDevice) => void;
  speakerDevice: (device: TranscriptionDevice) => void;
  progress: (percent: number) => void;
}

export interface TranscriptionEngine {
  check: (speakerModelId: SpeakerModelId | null) => Effect.Effect<void, MediaError>;
  transcribe: (
    request: TranscriptionRequest,
    report: TranscriptionReport,
  ) => Effect.Effect<Transcript, MediaError>;
}

const passageEnd = (correction: PassageCorrection | undefined) =>
  correction ? correction.firstWord + correction.wordCount : 0;

const storage = <A>(operation: () => A) =>
  Effect.try({
    try: operation,
    catch: (cause) =>
      cause instanceof MediaError
        ? cause
        : new MediaError(
            "storage",
            "Could not access transcriptions. Check the database and disk space.",
            cause,
          ),
  });

export function createTranscriptions(
  database: AppDatabase,
  config: { dataDirectory: string },
  tools: Pick<MediaTools, "resolve">,
  engine: TranscriptionEngine,
  {
    wakeCorrections,
    abortCorrection,
    events,
  }: {
    wakeCorrections?: () => void;
    abortCorrection?: (attempt: string) => void;
    events?: QueueEvents | undefined;
  } = {},
) {
  const library = createMediaLibrary(database, config.dataDirectory, () =>
    tools.resolve("ffprobe"),
  );
  const actions = Semaphore.makeUnsafe(1);
  let active: { mediaId: string; fiber: Fiber.Fiber<void, MediaError> } | undefined;
  let started = false;
  const row = (id: string) =>
    database.select().from(transcriptionJobs).where(eq(transcriptionJobs.mediaId, id)).get();
  const read = (id: string) =>
    storage(() => {
      const job = row(id);
      return job ? Schema.decodeUnknownSync(TranscriptionJob)(job) : null;
    });
  const updateRunning = (
    id: string,
    changes: SQLiteUpdateSetSource<typeof transcriptionJobs>,
    executor: Pick<AppDatabase, "update"> = database,
  ) =>
    executor
      .update(transcriptionJobs)
      .set({ ...(changes.phase ? { phaseProgress: null } : {}), ...changes, updatedAt: Date.now() })
      .where(and(eq(transcriptionJobs.mediaId, id), eq(transcriptionJobs.status, "running")))
      .run();
  const interrupt = (id: string) =>
    updateRunning(id, {
      status: "interrupted",
      phase: "finished",
      error: "Movo stopped before transcription finished. Retry to start again.",
    });
  const cleanup = (id: string) =>
    Effect.gen(function* () {
      const result = yield* Effect.result(
        Effect.tryPromise({
          try: async () => {
            Schema.decodeUnknownSync(MediaId)(id);
            await rm(join(config.dataDirectory, "transcriptions", id), {
              recursive: true,
              force: true,
              maxRetries: 3,
              retryDelay: 100,
            });
          },
          catch: (cause) =>
            new MediaError(
              "storage",
              "Could not remove temporary transcription files. Close apps using them or check folder permissions, then retry or restart Movo.",
              cause,
            ),
        }),
      );
      yield* storage(() =>
        database
          .update(transcriptionJobs)
          .set({
            cleanupError: Result.isFailure(result) ? result.failure.message : null,
            updatedAt: Date.now(),
          })
          .where(eq(transcriptionJobs.mediaId, id))
          .run(),
      );
      return result;
    });
  const perform = (job: TranscriptionJob) =>
    Effect.gen(function* () {
      const outcome = yield* Effect.result(
        Effect.gen(function* () {
          if ((yield* read(job.mediaId))?.status !== "running") return;
          const cleaned = yield* cleanup(job.mediaId);
          if (Result.isFailure(cleaned)) yield* Effect.fail(cleaned.failure);
          const { path, item } = yield* library.file(job.mediaId);
          const directory = join(config.dataDirectory, "transcriptions", job.mediaId);
          yield* Effect.tryPromise({
            try: () => mkdir(directory, { recursive: true }),
            catch: (cause) =>
              new MediaError("storage", "Could not prepare transcription files.", cause),
          });
          const report = (changes: Partial<typeof transcriptionJobs.$inferInsert>) => {
            if (row(job.mediaId)?.status !== "running")
              throw new MediaError("invalid", "Transcription was cancelled.");
            updateRunning(job.mediaId, changes);
          };
          const result = yield* engine.transcribe(
            { path, directory, speakerModelId: job.speakerModelId },
            {
              phase: (phase) => report({ phase }),
              device: (device) => report({ device }),
              speakerDevice: (speakerDevice) => report({ speakerDevice }),
              progress: (phaseProgress) => report({ phaseProgress }),
            },
          );
          yield* storage(() => {
            const transcript = Schema.decodeUnknownSync(Transcript)(result);
            if (
              transcript.words.some(
                (word) => word.endMs > Math.ceil(item.durationSeconds * 1000) + 1000,
              )
            )
              throw new MediaError(
                "unsupported",
                "The engine returned words outside this recording.",
              );
            const labeled = transcript.words.some((word) => word.speaker !== undefined);
            const correcting = database.transaction((transaction) => {
              const completed = updateRunning(
                job.mediaId,
                {
                  status: "completed",
                  phase: "finished",
                  transcript,
                  resultSpeakerModelId: labeled ? job.speakerModelId : null,
                  resultDevice: transcriptionJobs.device,
                  resultSpeakerDevice: labeled ? transcriptionJobs.speakerDevice : null,
                  error: null,
                },
                transaction,
              );
              if (completed.changes === 0) return undefined;
              restartHistory(transaction, job.mediaId);
              setSearchTranscript(
                transaction,
                job.mediaId,
                applyDictionary(transaction, job.mediaId, transcript),
              );
              return restartCorrection(transaction, job.mediaId);
            });
            if (correcting) wakeCorrections?.();
            if (correcting !== undefined) events?.completed(job.mediaId, item.title);
          });
        }),
      );
      if (Result.isFailure(outcome)) {
        const updated = yield* storage(() =>
          updateRunning(job.mediaId, {
            status: "failed",
            phase: "finished",
            error: outcome.failure.message,
          }),
        );
        if (updated.changes > 0) events?.failed(job.mediaId);
      }
    }).pipe(
      Effect.ensuring(
        Effect.gen(function* () {
          yield* storage(() => interrupt(job.mediaId));
          yield* cleanup(job.mediaId);
        }).pipe(Effect.orDie),
      ),
    );

  const worker = Effect.forever(
    Effect.gen(function* () {
      const claimed = yield* storage(() =>
        database.transaction((transaction) => {
          const next = transaction
            .select()
            .from(transcriptionJobs)
            .where(eq(transcriptionJobs.status, "queued"))
            .orderBy(asc(transcriptionJobs.updatedAt), sql`rowid`)
            .get();
          if (!next) return undefined;
          return transaction
            .update(transcriptionJobs)
            .set({ status: "running", phase: "preparing", updatedAt: Date.now() })
            .where(
              and(
                eq(transcriptionJobs.mediaId, next.mediaId),
                eq(transcriptionJobs.status, "queued"),
              ),
            )
            .returning()
            .get();
        }),
      );
      if (!claimed) {
        events?.idle();
        yield* Effect.sleep("300 millis");
        return;
      }
      const job = yield* storage(() => Schema.decodeUnknownSync(TranscriptionJob)(claimed));
      const fiber = yield* Effect.forkChild(perform(job));
      active = { mediaId: job.mediaId, fiber };
      const exit = yield* Fiber.await(fiber);
      active = undefined;
      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause))
        yield* Effect.fail(
          new MediaError(
            "storage",
            "The transcription worker could not update its state.",
            exit.cause,
          ),
        );
    }),
  );
  const get = (id: string) =>
    Effect.gen(function* () {
      yield* library.get(id);
      return yield* read(id);
    });
  const editable = (id: string) =>
    Effect.gen(function* () {
      const job = yield* get(id);
      if (!job?.transcript)
        return yield* Effect.fail(
          new MediaError("invalid", "Complete the transcription before editing it."),
        );
      if (["queued", "running"].includes(job.status))
        return yield* Effect.fail(
          new MediaError(
            "conflict",
            "Cancel the new transcription before editing. Its result would replace your changes.",
          ),
        );
      return { ...job, transcript: job.transcript };
    });
  const originalStore = (id: string): TranscriptStore<TranscriptionJob | null> => ({
    scope: { mediaId: id, version: "original" },
    check: get(id),
    load: editable(id),
    save: (transaction, transcript, revision) => {
      transaction
        .update(transcriptionJobs)
        .set({ transcript, revision, updatedAt: Date.now() })
        .where(eq(transcriptionJobs.mediaId, id))
        .run();
      setSearchTranscript(transaction, id, transcript);
    },
    result: read(id),
  });
  const translationStore =
    (language: TranslationLanguage) =>
    (id: string): TranscriptStore<TranslationView> => ({
      scope: { mediaId: id, version: language },
      check: Effect.andThen(library.get(id), () =>
        storage(() => translationView(database, id, language)),
      ),
      load: Effect.andThen(library.get(id), () =>
        storage(() => editableTranslation(database, id, language)),
      ),
      save: (transaction, transcript, revision) =>
        saveTranslatedTranscript(transaction, id, language, transcript, revision),
      result: storage(() => translationView(database, id, language)),
    });
  const change = <Result>(
    store: TranscriptStore<Result>,
    revision: number,
    source: TranscriptChangeSource,
    plan: (transcript: Transcript, resultRevision: number) => ChangePlan,
    whenSaved?: SavedChangeHook,
  ) =>
    Effect.gen(function* () {
      const job = yield* store.load;
      if (job.revision !== revision)
        return yield* Effect.fail(
          new MediaError(
            "conflict",
            "The transcript changed since it was loaded. Reload it and make the change again.",
          ),
        );
      const { patch, replacing, ...description } = yield* plan(job.transcript, job.resultRevision);
      if (patch.length === 0 && !replacing) return yield* store.result;
      const previous = job.transcript;
      const words = yield* storage(() => applyPatch(replacing?.words ?? previous.words, patch));
      if (words.length > maxTranscriptWords)
        return yield* Effect.fail(
          new MediaError(
            "invalid",
            `A transcript can have at most ${maxTranscriptWords.toLocaleString("en-US")} words. Replace fewer words or use a shorter replacement.`,
          ),
        );
      yield* storage(() => {
        const transcript = Schema.decodeUnknownSync(Transcript)({ ...previous, words });
        database.transaction((transaction) => {
          store.save(transaction, transcript, revision + 1);
          if (replacing) removeChange(transaction, store.scope, replacing.revision);
          if (patch.length > 0)
            recordChange(transaction, {
              ...store.scope,
              revision: revision + 1,
              source,
              patch,
              ...description,
            });
          whenSaved?.(transaction, { revision: revision + 1, places: patch.length });
        });
      });
      return yield* store.result;
    }).pipe(Effect.uninterruptible, Semaphore.withPermit(actions));
  const restoreVersion = <Result>(
    store: TranscriptStore<Result>,
    revision: number,
    source: TranscriptChangeSource,
    chooseTarget: (resultRevision: number) => number,
  ) =>
    change(store, revision, source, ({ words }, resultRevision) =>
      storage(() => {
        const target = chooseTarget(resultRevision);
        const restored = patchesBackTo(database, store.scope, target).reduce(applyPatch, words);
        const description = { kind: "restore" as const, restoredRevision: target };
        if (diffWords(words, restored).length === 0) return { ...description, patch: [] };
        const previousRestore = latestRestore(database, store.scope);
        const replacing = previousRestore && {
          revision: previousRestore.revision,
          words: applyPatch(words, invertPatch(previousRestore.patch)),
        };
        return {
          ...description,
          patch: diffWords(replacing?.words ?? words, restored),
          replacing,
        };
      }),
    );
  const editing = <Result>(storeOf: (id: string) => TranscriptStore<Result>) => ({
    history: (id: string, page: { limit: number; offset: number }) => {
      const store = storeOf(id);
      return Effect.andThen(store.check, () =>
        storage(() => listChanges(database, store.scope, page)),
      );
    },
    places: (id: string, revision: number) => {
      const store = storeOf(id);
      return Effect.andThen(store.check, () =>
        storage(() => changePlaces(database, store.scope, revision)),
      ).pipe(
        Effect.flatMap((places) =>
          places
            ? Effect.succeed(places)
            : Effect.fail(new MediaError("notFound", "This change is no longer in the history.")),
        ),
      );
    },
    edit: (id: string, request: PassageEdit, source: TranscriptChangeSource) =>
      change(storeOf(id), request.revision, source, ({ words }) =>
        request.firstWord + request.wordCount > words.length
          ? Effect.fail(new MediaError("invalid", "Choose words inside the transcript."))
          : Effect.succeed({
              kind: "edit",
              restoredRevision: null,
              patch: editWords(words, request.firstWord, request.wordCount, request.text),
            }),
      ),
    replace: (id: string, request: TranscriptReplace, source: TranscriptChangeSource) =>
      change(storeOf(id), request.revision, source, (transcript) =>
        request.speakers?.some((speaker) => !transcriptSpeakers(transcript).ids.includes(speaker))
          ? Effect.fail(new MediaError("invalid", "Choose speakers who speak in the transcript."))
          : Effect.succeed({
              kind: "replace",
              restoredRevision: null,
              patch: replaceWords(
                transcript.words,
                request.find,
                request.replacement,
                request.speakers,
              ),
            }),
      ),
    restore: (id: string, request: TranscriptRestore, source: TranscriptChangeSource) => {
      const store = storeOf(id);
      return restoreVersion(store, request.revision, source, (resultRevision) => {
        if (
          ![resultRevision, request.revision].includes(request.target) &&
          !hasVersion(database, store.scope, request.target)
        )
          throw new MediaError("invalid", "Choose a version from the transcript history.");
        return request.target;
      });
    },
    undo: (id: string, request: TranscriptUndo, source: TranscriptChangeSource) => {
      const store = storeOf(id);
      return restoreVersion(store, request.revision, source, (resultRevision) => {
        if (!hasVersion(database, store.scope, request.change))
          throw new MediaError("notFound", "This change is no longer in the history.");
        return versionBefore(database, store.scope, request.change) ?? resultRevision;
      });
    },
  });
  const chosenSpeakerModel = () => storage(() => readSpeakerModelId(database));
  const check = () => Effect.flatMap(chosenSpeakerModel(), engine.check);
  return {
    check,
    get,
    removeMedia: (id: string) =>
      Effect.gen(function* () {
        const job = yield* get(id);
        if (job && !["queued", "running"].includes(job.status) && active?.mediaId === id)
          yield* Fiber.interrupt(active.fiber);
        return yield* library.remove(id);
      }).pipe(Effect.uninterruptible, Semaphore.withPermit(actions)),
    ...editing(originalStore),
    translation: (language: TranslationLanguage) => editing(translationStore(language)),
    fixDictionary: (
      id: string,
      revision: number,
      entries: readonly DictionaryEntry[],
      entry: number,
      skip: ReadonlySet<number>,
    ) =>
      Effect.gen(function* () {
        const fixes: ReturnType<typeof dictionaryFixes> = [];
        const job = yield* change(originalStore(id), revision, "app", ({ words }) => {
          fixes.push(
            ...dictionaryFixes(words, entries).filter(
              (fix) => fix.entry === entry && !skip.has(fix.firstWord),
            ),
          );
          return Effect.succeed({
            kind: "dictionary",
            restoredRevision: null,
            patch: replaceRanges(words, fixes),
          });
        });
        yield* storage(() => addFixes(database, entries, fixes));
        return { job, fixed: fixes.length };
      }),
    correct: (
      id: string,
      { revision, corrections }: TranscriptCorrection,
      {
        modelName,
        source,
        whenSaved,
      }: {
        modelName: string | null;
        source: TranscriptChangeSource;
        whenSaved?: SavedChangeHook;
      },
    ) =>
      Effect.gen(function* () {
        let corrected = 0;
        let rejected = 0;
        const job = yield* change(
          originalStore(id),
          revision,
          source,
          ({ words }) => {
            const ordered = corrections.toSorted(
              (first, second) => first.firstWord - second.firstWord,
            );
            const misplaced = ordered.some(
              (correction, index) =>
                correction.firstWord + correction.wordCount > words.length ||
                correction.firstWord < passageEnd(ordered[index - 1]),
            );
            if (misplaced)
              return Effect.fail(
                new MediaError(
                  "invalid",
                  "Choose words inside the transcript, with corrections that don't overlap.",
                ),
              );
            const accepted = ordered.filter((correction) => {
              const original = words
                .slice(correction.firstWord, passageEnd(correction))
                .map((word) => word.text)
                .join(" ");
              if (isCorrection(original, correction.text)) return true;
              rejected++;
              return false;
            });
            const patch = accepted.flatMap((correction) =>
              editWords(words, correction.firstWord, correction.wordCount, correction.text),
            );
            corrected = patch.length;
            return Effect.succeed({ kind: "correction", restoredRevision: null, patch, modelName });
          },
          whenSaved,
        );
        return { job, corrected, rejected };
      }),
    assignSpeaker: (id: string, request: SpeakerAssignment, source: TranscriptChangeSource) =>
      change(originalStore(id), request.revision, source, (transcript) => {
        const speakers = transcriptSpeakers(transcript);
        if (request.firstWord + request.wordCount > transcript.words.length)
          return Effect.fail(new MediaError("invalid", "Choose words inside the transcript."));
        if (!speakers.known(request.speaker) && request.speaker !== speakers.nextId)
          return Effect.fail(
            new MediaError(
              "invalid",
              `Choose a speaker from the transcript, or ${speakers.nextId} for a new speaker.`,
            ),
          );
        return Effect.succeed({
          kind: "speaker",
          restoredRevision: null,
          patch: assignSpeaker(
            transcript.words,
            request.firstWord,
            request.wordCount,
            request.speaker,
          ),
        });
      }),
    mergeSpeakers: (id: string, request: SpeakerMerge, source: TranscriptChangeSource) =>
      change(originalStore(id), request.revision, source, (transcript) => {
        const speakers = transcriptSpeakers(transcript);
        if (!speakers.ids.includes(request.speaker))
          return Effect.fail(
            new MediaError("invalid", "Choose a speaker who speaks in the transcript."),
          );
        if (request.speaker === request.into)
          return Effect.fail(
            new MediaError("invalid", "Choose a different speaker to merge into."),
          );
        if (!speakers.known(request.into))
          return Effect.fail(
            new MediaError("invalid", "Choose a speaker from the transcript to merge into."),
          );
        return Effect.succeed({
          kind: "speaker",
          restoredRevision: null,
          patch: mergeSpeaker(transcript.words, request.speaker, request.into),
        });
      }),
    renameSpeaker: (id: string, request: SpeakerRename) =>
      Effect.gen(function* () {
        const { transcript, resultRevision } = yield* editable(id);
        if (
          request.expectedResultRevision !== undefined &&
          request.expectedResultRevision !== resultRevision
        )
          return yield* Effect.fail(
            new MediaError(
              "conflict",
              "The recording was transcribed again since, so its speakers may be different people.",
            ),
          );
        if (!transcriptSpeakers(transcript).known(request.speaker))
          return yield* Effect.fail(
            new MediaError("invalid", "Choose a speaker from the transcript."),
          );
        const name = request.name.trim();
        const previousName =
          transcript.speakers?.find((speaker) => speaker.id === request.speaker)?.name ?? null;
        if (
          request.expectedName !== undefined &&
          request.expectedName.trim() !== (previousName ?? "")
        )
          return yield* Effect.fail(
            new MediaError(
              "conflict",
              "The speaker's name changed since. Reload the transcript and try again.",
            ),
          );
        const named = [
          ...(transcript.speakers ?? []).filter((speaker) => speaker.id !== request.speaker),
          ...(name ? [{ id: request.speaker, name }] : []),
        ].toSorted((first, second) => first.id - second.id);
        yield* storage(() => {
          const renamed = Schema.decodeUnknownSync(Transcript)({
            language: transcript.language,
            words: transcript.words,
            ...(named.length > 0 ? { speakers: named } : {}),
          });
          database.transaction((transaction) => {
            transaction
              .update(transcriptionJobs)
              .set({ transcript: renamed, updatedAt: Date.now() })
              .where(eq(transcriptionJobs.mediaId, id))
              .run();
            setSearchTranscript(transaction, id, renamed);
          });
        });
        return { job: yield* read(id), previousName };
      }).pipe(Effect.uninterruptible, Semaphore.withPermit(actions)),
    removeMediaFile: (id: string) =>
      library.removeFile(id).pipe(Effect.uninterruptible, Semaphore.withPermit(actions)),
    enqueue: (id: string) =>
      Effect.gen(function* () {
        yield* library.file(id);
        const existing = yield* read(id);
        if (existing) return existing;
        yield* check();
        return yield* storage(() => {
          queueTranscription(database, id);
          return Schema.decodeUnknownSync(TranscriptionJob)(row(id));
        });
      }).pipe(Effect.uninterruptible, Semaphore.withPermit(actions)),
    cancel: (id: string) =>
      Effect.gen(function* () {
        const job = yield* get(id);
        if (!job || !["queued", "running"].includes(job.status)) return job;
        yield* storage(() =>
          database
            .update(transcriptionJobs)
            .set({
              status: "cancelled",
              phase: "finished",
              phaseProgress: null,
              error: null,
              updatedAt: Date.now(),
            })
            .where(and(eq(transcriptionJobs.mediaId, id), eq(transcriptionJobs.status, job.status)))
            .run(),
        );
        if (active?.mediaId === id) yield* Fiber.interrupt(active.fiber);
        return yield* read(id);
      }).pipe(Effect.uninterruptible, Semaphore.withPermit(actions)),
    retry: (id: string, speakerModelId?: SpeakerModelId | null) =>
      Effect.gen(function* () {
        const job = yield* get(id);
        if (!job || ["queued", "running"].includes(job.status))
          return yield* Effect.fail(
            new MediaError("invalid", "Only finished transcriptions can be started again."),
          );
        if (active?.mediaId === id) yield* Fiber.interrupt(active.fiber);
        yield* library.file(id);
        const speakers =
          speakerModelId === undefined ? yield* chosenSpeakerModel() : speakerModelId;
        yield* engine.check(speakers);
        const cleaned = yield* cleanup(id);
        if (Result.isFailure(cleaned)) return yield* Effect.fail(cleaned.failure);
        const stopped = yield* storage(() =>
          database.transaction((transaction) => {
            transaction
              .update(transcriptionJobs)
              .set({
                speakerModelId: speakers,
                status: "queued",
                phase: "queued",
                phaseProgress: null,
                device: null,
                speakerDevice: null,
                error: null,
                updatedAt: Date.now(),
              })
              .where(
                and(eq(transcriptionJobs.mediaId, id), eq(transcriptionJobs.status, job.status)),
              )
              .run();
            return stopCorrection(transaction, id);
          }),
        );
        if (stopped) abortCorrection?.(stopped);
        return yield* read(id);
      }).pipe(Effect.uninterruptible, Semaphore.withPermit(actions)),
    start: () =>
      Effect.gen(function* () {
        if (started)
          return yield* Effect.fail(
            new MediaError("invalid", "The transcription worker is already running."),
          );
        started = true;
        const terminal = yield* storage(() => {
          database
            .update(transcriptionJobs)
            .set({
              status: "interrupted",
              phase: "finished",
              phaseProgress: null,
              error: "Movo stopped before transcription finished. Retry to start again.",
              updatedAt: Date.now(),
            })
            .where(eq(transcriptionJobs.status, "running"))
            .run();
          return database
            .select({ mediaId: transcriptionJobs.mediaId })
            .from(transcriptionJobs)
            .where(notInArray(transcriptionJobs.status, ["queued", "running"]))
            .all();
        });
        for (const job of terminal) yield* cleanup(job.mediaId);
        return yield* Effect.forkScoped(worker);
      }),
  };
}

export type Transcriptions = ReturnType<typeof createTranscriptions>;

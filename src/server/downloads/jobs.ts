import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { and, asc, desc, eq, inArray, isNotNull, notInArray, type SQL, sql } from "drizzle-orm";
import { Cause, Effect, Exit, Fiber, Result, Schema, Semaphore } from "effect";
import {
  defaultDownloadPreset,
  DownloadJob,
  DownloadJobList,
  type DownloadLinkRequest,
  DownloadPreset,
  DownloadPreview,
  type DownloadRequest,
  retryableDownloadStates,
} from "../../shared/contracts/downloads.ts";
import { MediaId, type MediaItem } from "../../shared/contracts/media.ts";
import { isAudioOnlySite } from "../../shared/download-sources.ts";
import type { AppDatabase } from "../db/database.ts";
import { MediaError } from "../media/error.ts";
import { createMediaLibrary } from "../media/library.ts";
import type { QueueEvents } from "../notifications.ts";
import { mediaItems } from "../media/media.schema.ts";
import type { MediaTools, MediaToolsConfig } from "../media-tools/tools.ts";
import type { YtdlpConfig } from "../media-tools/ytdlp.ts";
import { downloadJobs } from "./downloads.schema.ts";
import { downloadSource } from "./url.ts";
import type { MediaDownloader } from "./ytdlp.ts";
import { addJobTags, addTagsToRecording, readJobTagIds, requireTags } from "../tags/tags.ts";
import { queueTranscription } from "../transcriptions/queue.ts";
import type { Transcriptions } from "../transcriptions/jobs.ts";

export type DownloadsConfig = MediaToolsConfig & YtdlpConfig;

const unsettledStates: DownloadJob["status"][] = ["queued", "running"];
const isActive = (job: DownloadJob) => job.status === "queued" || job.status === "running";

const databaseOperation = <A>(operation: () => A) =>
  Effect.try({
    try: operation,
    catch: (cause) =>
      cause instanceof MediaError
        ? cause
        : new MediaError(
            "storage",
            "Could not access download jobs. Check the database and disk space.",
            cause,
          ),
  });

const checkTranscribe = (transcribe: boolean) => {
  if (!Schema.is(Schema.Boolean)(transcribe))
    throw new MediaError("invalid", "Choose whether to transcribe after downloading.");
};
const prepareLink = (link: DownloadLinkRequest, index: number, count: number) => {
  const preset = link.preset ?? defaultDownloadPreset;
  if (!Schema.is(DownloadPreset)(preset))
    throw new MediaError("invalid", "Choose a supported download option.");
  try {
    const source = downloadSource(link.url);
    return {
      url: source.url,
      preset: isAudioOnlySite(source.site) ? ("audio" as const) : preset,
      title: link.title ?? null,
    };
  } catch (cause) {
    if (count === 1 || !(cause instanceof MediaError)) throw cause;
    throw new MediaError(cause.reason, `Link ${index + 1}: ${cause.message}`, cause);
  }
};
type JobRow = typeof downloadJobs.$inferSelect;
const decodeWithTags = (row: JobRow, tagIds: ReadonlyMap<string, readonly string[]>) =>
  Schema.decodeUnknownSync(DownloadJob)({ ...row, tagIds: tagIds.get(row.id) ?? [] });
const decodeJobs = (database: Pick<AppDatabase, "select">, rows: readonly JobRow[]) => {
  const tagIds = readJobTagIds(
    database,
    rows.map((row) => row.id),
  );
  return rows.map((row) => decodeWithTags(row, tagIds));
};
const decodeJob = (database: Pick<AppDatabase, "select">, row: JobRow | undefined) => {
  if (!row) throw new MediaError("notFound", "Download job not found.");
  return decodeWithTags(row, readJobTagIds(database, [row.id]));
};
const savedRecording = (
  transaction: Pick<AppDatabase, "select">,
  url: string,
  preset: DownloadPreset,
) =>
  transaction
    .select()
    .from(mediaItems)
    .where(and(eq(mediaItems.sourceUrl, url), eq(mediaItems.sourcePreset, preset)))
    .get();
const insertJob = (
  transaction: Pick<AppDatabase, "insert" | "update" | "select" | "delete">,
  { url, preset, title }: ReturnType<typeof prepareLink>,
  transcribe: boolean,
  tagIds: readonly string[],
  queuedAt: number,
) => {
  const sameLink = and(eq(downloadJobs.url, url), eq(downloadJobs.preset, preset));
  const saved = savedRecording(transaction, url, preset);
  const state = saved
    ? {
        status: "completed" as const,
        phase: "finished" as const,
        mediaId: saved.id,
        title: saved.title,
        durationSeconds: saved.durationSeconds,
        downloadedBytes: saved.byteSize,
        totalBytes: null,
        error: null,
        cleanupError: null,
        ownerPid: null,
        updatedAt: queuedAt,
      }
    : {
        status: "queued" as const,
        phase: "queued" as const,
        downloadedBytes: 0,
        totalBytes: null,
        error: null,
        cleanupError: null,
        ownerPid: null,
        updatedAt: queuedAt,
      };
  transaction
    .insert(downloadJobs)
    .values({ id: randomUUID(), url, preset, transcribe, title, createdAt: queuedAt, ...state })
    .onConflictDoNothing({ target: [downloadJobs.url, downloadJobs.preset] })
    .run();
  transaction
    .update(downloadJobs)
    .set(state)
    .where(and(sameLink, inArray(downloadJobs.status, [...retryableDownloadStates])))
    .run();
  if (transcribe) transaction.update(downloadJobs).set({ transcribe: true }).where(sameLink).run();
  const row = transaction.select().from(downloadJobs).where(sameLink).get();
  if (row) addJobTags(transaction, row.id, tagIds);
  const job = decodeJob(transaction, row);
  if (job.status === "completed" && job.mediaId) {
    if (job.transcribe) queueTranscription(transaction, job.mediaId);
    addTagsToRecording(transaction, job.mediaId, tagIds);
  }
  return job;
};
const nextQueuePosition = (transaction: Pick<AppDatabase, "select">) => {
  const last = transaction
    .select({ updatedAt: sql<number | null>`max(${downloadJobs.updatedAt})` })
    .from(downloadJobs)
    .where(eq(downloadJobs.status, "queued"))
    .get()?.updatedAt;
  return Math.max(Date.now(), (last ?? 0) + 1);
};

type SavedDownload = Pick<MediaItem, "id" | "title" | "durationSeconds" | "byteSize">;

export function createDownloads(
  database: AppDatabase,
  config: DownloadsConfig,
  tools: MediaTools,
  downloader: Pick<MediaDownloader, "preview" | "download">,
  events?: QueueEvents,
) {
  const retryLock = Semaphore.makeUnsafe(1);
  const library = createMediaLibrary(database, config.dataDirectory, () =>
    tools.resolve("ffprobe"),
  );
  let active: { id: string; fiber: Fiber.Fiber<void, MediaError> } | undefined;
  let started = false;
  const getRow = (id: string) => {
    if (!Schema.is(MediaId)(id)) throw new MediaError("notFound", "Download job not found.");
    const job = database.select().from(downloadJobs).where(eq(downloadJobs.id, id)).get();
    if (!job) throw new MediaError("notFound", "Download job not found.");
    return job;
  };
  const get = (id: string) => databaseOperation(() => decodeJob(database, getRow(id)));
  const update = (id: string, changes: Partial<typeof downloadJobs.$inferInsert>) => {
    return database
      .update(downloadJobs)
      .set({ ...changes, updatedAt: Date.now() })
      .where(and(eq(downloadJobs.id, id), eq(downloadJobs.status, "running")))
      .run();
  };
  const markCompleted = (id: string, media: SavedDownload) =>
    database.transaction((transaction) => {
      const job = transaction.select().from(downloadJobs).where(eq(downloadJobs.id, id)).get();
      if (!job || job.status !== "running") return false;
      transaction
        .update(downloadJobs)
        .set({
          status: "completed",
          phase: "finished",
          mediaId: media.id,
          title: media.title,
          durationSeconds: media.durationSeconds,
          downloadedBytes: media.byteSize,
          error: null,
          ownerPid: null,
          updatedAt: Date.now(),
        })
        .where(and(eq(downloadJobs.id, id), eq(downloadJobs.status, "running")))
        .run();
      if (job.transcribe) queueTranscription(transaction, media.id);
      addTagsToRecording(transaction, media.id, readJobTagIds(transaction, [id]).get(id) ?? []);
      return !job.transcribe;
    });
  const complete = (id: string, media: SavedDownload) => {
    if (markCompleted(id, media)) events?.completed(media.id, media.title);
  };
  const markInterrupted = (id: string) =>
    update(id, {
      status: "interrupted",
      phase: "finished",
      ownerPid: null,
      error: "Movo stopped before this download finished. Retry to download it again.",
    });
  const cleanup = (id: string) =>
    Effect.tryPromise({
      try: async () => {
        Schema.decodeUnknownSync(MediaId)(id);
        await rm(join(config.dataDirectory, "downloads", id), {
          recursive: true,
          force: true,
          maxRetries: 3,
          retryDelay: 100,
        });
      },
      catch: (cause) =>
        new MediaError(
          "storage",
          "Could not remove temporary download files. Close apps using them or check folder permissions, then retry or restart Movo.",
          cause,
        ),
    });
  const cleanupAndRecord = (id: string) =>
    Effect.gen(function* () {
      const result = yield* Effect.result(cleanup(id));
      yield* databaseOperation(() =>
        database
          .update(downloadJobs)
          .set({
            cleanupError: Result.isFailure(result) ? result.failure.message : null,
            updatedAt: Date.now(),
          })
          .where(and(eq(downloadJobs.id, id), notInArray(downloadJobs.status, unsettledStates)))
          .run(),
      );
      return result;
    });
  const perform = (job: DownloadJob) =>
    Effect.gen(function* () {
      const outcome = yield* Effect.result(
        Effect.gen(function* () {
          if ((yield* get(job.id)).status !== "running") return;
          yield* cleanup(job.id);
          const directory = join(config.dataDirectory, "downloads", job.id);
          yield* Effect.tryPromise({
            try: () => mkdir(directory, { recursive: true }),
            catch: (cause) =>
              new MediaError("storage", "Could not prepare the download directory.", cause),
          });
          const existing = yield* databaseOperation(() =>
            database.select().from(mediaItems).where(eq(mediaItems.id, job.id)).get(),
          );
          if (existing) {
            yield* databaseOperation(() => complete(job.id, existing));
            return;
          }
          const result = yield* downloader.download(
            job.url,
            directory,
            (change) => {
              if (getRow(job.id).status !== "running")
                throw new MediaError("invalid", "The download was cancelled.");
              update(job.id, change);
            },
            job.preset,
          );
          yield* Effect.uninterruptible(
            Effect.gen(function* () {
              yield* databaseOperation(() => {
                if (getRow(job.id).status !== "running")
                  throw new MediaError("invalid", "The download was cancelled.");
                update(job.id, { phase: "saving" });
              });
              const item = yield* library.adoptDownload(
                result.path,
                result.preview.title,
                { url: result.preview.url, preset: job.preset },
                job.id,
                result.chapters,
              );
              yield* databaseOperation(() => complete(job.id, item));
            }),
          );
        }),
      );
      if (Result.isFailure(outcome)) {
        const updated = yield* databaseOperation(() =>
          update(job.id, {
            status: "failed",
            phase: "finished",
            error: outcome.failure.message,
            ownerPid: null,
          }),
        );
        if (updated.changes > 0) events?.failed();
      }
    }).pipe(
      Effect.ensuring(
        Effect.gen(function* () {
          yield* databaseOperation(() => markInterrupted(job.id));
          yield* cleanupAndRecord(job.id);
        }).pipe(Effect.orDie),
      ),
    );

  const worker = Effect.forever(
    Effect.gen(function* () {
      const claimed = yield* databaseOperation(() =>
        database.transaction((transaction) => {
          if (
            transaction
              .select({ id: downloadJobs.id })
              .from(downloadJobs)
              .where(eq(downloadJobs.status, "running"))
              .get()
          )
            return undefined;
          const next = transaction
            .select()
            .from(downloadJobs)
            .where(eq(downloadJobs.status, "queued"))
            .orderBy(asc(downloadJobs.updatedAt), sql`rowid`)
            .get();
          if (!next) return undefined;
          return transaction
            .update(downloadJobs)
            .set({
              status: "running",
              phase: "checking",
              ownerPid: process.pid,
              updatedAt: Date.now(),
            })
            .where(and(eq(downloadJobs.id, next.id), eq(downloadJobs.status, "queued")))
            .returning()
            .get();
        }),
      );
      if (!claimed) {
        events?.idle();
        yield* Effect.sleep("300 millis");
        return;
      }
      const job = yield* databaseOperation(() => decodeJob(database, claimed));
      const fiber = yield* Effect.forkChild(perform(job));
      active = { id: job.id, fiber };
      const exit = yield* Fiber.await(fiber);
      active = undefined;
      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause))
        yield* Effect.fail(
          new MediaError("storage", "The download worker could not update its state.", exit.cause),
        );
    }),
  );

  const retry = (id: string) =>
    Effect.gen(function* () {
      const job = yield* get(id);
      if (!retryableDownloadStates.has(job.status))
        return yield* Effect.fail(
          new MediaError(
            "invalid",
            "Only failed, cancelled or interrupted downloads can be retried.",
          ),
        );
      if (active?.id === id) yield* Fiber.interrupt(active.fiber);
      const cleaned = yield* cleanupAndRecord(id);
      if (Result.isFailure(cleaned)) return yield* Effect.fail(cleaned.failure);
      yield* databaseOperation(() =>
        database
          .update(downloadJobs)
          .set({
            status: "queued",
            phase: "queued",
            downloadedBytes: 0,
            totalBytes: null,
            error: null,
            ownerPid: null,
            updatedAt: nextQueuePosition(database),
          })
          .where(and(eq(downloadJobs.id, id), eq(downloadJobs.status, job.status)))
          .run(),
      );
      return yield* get(id);
    }).pipe(Effect.uninterruptible, Semaphore.withPermit(retryLock));

  const list = () =>
    databaseOperation(() =>
      Schema.decodeUnknownSync(DownloadJobList)(
        decodeJobs(
          database,
          database
            .select()
            .from(downloadJobs)
            .orderBy(desc(downloadJobs.createdAt), desc(downloadJobs.id))
            .all(),
        ),
      ),
    );

  const removeSettled = (scope?: SQL) =>
    Effect.gen(function* () {
      const settled = yield* databaseOperation(() =>
        database
          .select({ id: downloadJobs.id })
          .from(downloadJobs)
          .where(and(scope, notInArray(downloadJobs.status, unsettledStates)))
          .all(),
      );
      let failure: MediaError | undefined;
      for (const { id } of settled) {
        const cleaned = yield* cleanupAndRecord(id);
        if (Result.isFailure(cleaned)) {
          failure ??= cleaned.failure;
          continue;
        }
        yield* databaseOperation(() =>
          database
            .delete(downloadJobs)
            .where(and(eq(downloadJobs.id, id), notInArray(downloadJobs.status, unsettledStates)))
            .run(),
        );
      }
      if (failure) return yield* Effect.fail(failure);
      return yield* list();
    }).pipe(Effect.uninterruptible, Semaphore.withPermit(retryLock));

  return {
    preview: (url: string) =>
      downloader.preview(url).pipe(
        Effect.flatMap((details) =>
          databaseOperation(() =>
            Schema.decodeUnknownSync(DownloadPreview)({
              ...details,
              saved: database
                .select({ preset: mediaItems.sourcePreset, mediaId: mediaItems.id })
                .from(mediaItems)
                .where(
                  and(eq(mediaItems.sourceUrl, details.url), isNotNull(mediaItems.sourcePreset)),
                )
                .all(),
            }),
          ),
        ),
      ),
    get,
    list,
    remove: (id: string) =>
      Effect.gen(function* () {
        const job = yield* get(id);
        if (isActive(job))
          return yield* Effect.fail(
            new MediaError("conflict", "Cancel this download before removing it from the list."),
          );
        return yield* removeSettled(eq(downloadJobs.id, id));
      }),
    clear: () => removeSettled(),
    enqueue: (
      url: string,
      preset: DownloadPreset = defaultDownloadPreset,
      transcribe = false,
      tagIds: readonly string[] = [],
    ) =>
      databaseOperation(() =>
        database.transaction((transaction) => {
          checkTranscribe(transcribe);
          requireTags(transaction, tagIds);
          const link = prepareLink({ url, preset }, 0, 1);
          return insertJob(transaction, link, transcribe, tagIds, nextQueuePosition(transaction));
        }),
      ).pipe(Semaphore.withPermit(retryLock)),
    enqueueAll: (
      links: readonly DownloadLinkRequest[],
      transcribe = false,
      tagIds: readonly string[] = [],
    ) =>
      databaseOperation(() =>
        database.transaction((transaction) => {
          checkTranscribe(transcribe);
          requireTags(transaction, tagIds);
          const prepared = links.map((link, index) => prepareLink(link, index, links.length));
          const first = nextQueuePosition(transaction);
          return prepared.map((link, index) =>
            insertJob(transaction, link, transcribe, tagIds, first + index),
          );
        }),
      ).pipe(Semaphore.withPermit(retryLock)),
    cancel: (id: string) =>
      Effect.gen(function* () {
        const job = yield* get(id);
        if (!isActive(job) || job.phase === "saving") return job;
        yield* databaseOperation(() =>
          database
            .update(downloadJobs)
            .set({
              status: "cancelled",
              phase: "finished",
              error: null,
              ownerPid: null,
              updatedAt: Date.now(),
            })
            .where(and(eq(downloadJobs.id, id), eq(downloadJobs.status, job.status)))
            .run(),
        );
        if (active?.id === id) yield* Fiber.interrupt(active.fiber);
        return yield* get(id);
      }),
    retry,
    start: () =>
      Effect.gen(function* () {
        if (started)
          return yield* Effect.fail(
            new MediaError("invalid", "The download worker is already running."),
          );
        const recovered = yield* databaseOperation(() => {
          for (const job of database
            .select()
            .from(downloadJobs)
            .where(eq(downloadJobs.status, "running"))
            .all()) {
            const media = database.select().from(mediaItems).where(eq(mediaItems.id, job.id)).get();
            if (media) markCompleted(job.id, media);
            else markInterrupted(job.id);
          }
          return database
            .select({ id: downloadJobs.id })
            .from(downloadJobs)
            .where(notInArray(downloadJobs.status, unsettledStates))
            .all();
        });
        for (const { id } of recovered) yield* cleanupAndRecord(id);
        started = true;
        return yield* Effect.forkScoped(worker);
      }),
  };
}

export type Downloads = ReturnType<typeof createDownloads>;

export const requestDownload = (
  downloads: Pick<Downloads, "enqueueAll">,
  transcriptions: Pick<Transcriptions, "check">,
  request: DownloadRequest,
) =>
  Effect.gen(function* () {
    if (request.transcribe) yield* transcriptions.check();
    return yield* downloads.enqueueAll(request.links, request.transcribe, request.tagIds);
  });

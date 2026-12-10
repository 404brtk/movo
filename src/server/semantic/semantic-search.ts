import { and, eq, isNull, sql } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { Effect, Option, Queue, Result, Schema } from "effect";
import { TranslationLanguage } from "../../shared/contracts/languages.ts";
import type { SearchByMeaningStatus } from "../../shared/contracts/search-by-meaning.ts";
import { Transcript } from "../../shared/contracts/transcriptions.ts";
import type { AppDatabase } from "../db/database.ts";
import { MediaError } from "../media/error.ts";
import { mediaItems } from "../media/media.schema.ts";
import { searchModel } from "../models/catalog.ts";
import type { Models } from "../models/models.ts";
import { readSearchByMeaning, saveSearchByMeaning } from "../models/speaker-labels.ts";
import { transcriptionJobs } from "../transcriptions/transcriptions.schema.ts";
import { translations } from "../translations/translations.schema.ts";
import { createProcessEncoder, type CreateEncoder, type Encoder } from "./encoder.ts";
import { semanticSources, semanticWindows } from "./semantic.schema.ts";
import { createSimilarity, vectorBytes } from "./vectors.ts";
import { maxWindowCharacters, maxWindowMs, textWindows } from "./windows.ts";

export const queryPrompt = "task: search result | query: ";
export const documentPrompt = (title: string) => `title: ${title} | text: `;
export const meaningRecipe = `${searchModel.id}@${searchModel.files.search.revision}:${documentPrompt("{title}")}:${maxWindowMs}ms:${maxWindowCharacters}c`;
export const minimumSimilarity = 0.35;
export const similarityMargin = 0.1;
export const maxMeaningMatches = 20;
const batchSize = 8;
const windowsPerInsert = 200;

type SourceKey = { mediaId: string; language: TranslationLanguage | null };
type StaleSource = SourceKey & { revision: number };
type MeaningDatabase = Pick<AppDatabase, "select" | "all" | "get">;

export interface MeaningMatch {
  score: number;
  startMs: number;
  text: string;
  language: TranslationLanguage | null;
}

const storage = <A>(operation: () => A) =>
  Effect.try({
    try: operation,
    catch: (cause) =>
      cause instanceof MediaError
        ? cause
        : new MediaError(
            "storage",
            "Could not access the search by meaning index. Check the database and disk space.",
            cause,
          ),
  });

const currentSource = sql`left join transcription_jobs j on s.language is null and j.media_id = s.media_id
  left join transcript_translations t on s.language is not null and t.media_id = s.media_id and t.language = s.language
  where s.recipe = ${meaningRecipe}
    and s.revision = coalesce(j.revision, t.revision)
    and coalesce(j.transcript, t.transcript) is not null`;

const freshWindows = new SQLiteSyncDialect().sqlToQuery(
  sql`select s.media_id as mediaId, s.language as language, w.start_ms as startMs, w.text as text, w.vector as vector
    from semantic_windows w join semantic_sources s on s.id = w.source_id ${currentSource}`,
);

interface StoredWindow {
  mediaId: string;
  language: TranslationLanguage | null;
  startMs: number;
  text: string;
  vector: Uint8Array;
}

const isStoredWindow = (row: unknown): row is StoredWindow =>
  typeof row === "object" &&
  row !== null &&
  "mediaId" in row &&
  typeof row.mediaId === "string" &&
  "language" in row &&
  (row.language === null || Schema.is(TranslationLanguage)(row.language)) &&
  "startMs" in row &&
  typeof row.startMs === "number" &&
  "text" in row &&
  typeof row.text === "string" &&
  "vector" in row &&
  row.vector instanceof Uint8Array;

const sourceFilter = ({ mediaId, language }: SourceKey) =>
  and(
    eq(semanticSources.mediaId, mediaId),
    language === null ? isNull(semanticSources.language) : eq(semanticSources.language, language),
  );

function readSource(database: MeaningDatabase, { mediaId, language }: SourceKey) {
  const row =
    language === null
      ? database
          .select({
            revision: transcriptionJobs.revision,
            transcript: transcriptionJobs.transcript,
          })
          .from(transcriptionJobs)
          .where(eq(transcriptionJobs.mediaId, mediaId))
          .get()
      : database
          .select({ revision: translations.revision, transcript: translations.transcript })
          .from(translations)
          .where(and(eq(translations.mediaId, mediaId), eq(translations.language, language)))
          .get();
  const media = database
    .select({ title: mediaItems.title })
    .from(mediaItems)
    .where(eq(mediaItems.id, mediaId))
    .get();
  return row?.transcript && media
    ? {
        revision: row.revision,
        title: media.title,
        transcript: Schema.decodeUnknownSync(Transcript)(row.transcript),
      }
    : undefined;
}

function nextStaleSource(database: MeaningDatabase): StaleSource | undefined {
  return database.get<StaleSource>(sql`select mediaId, language, revision from (
      select j.media_id as mediaId, null as language, j.revision as revision, 0 as kind
      from transcription_jobs j join media_items m on m.id = j.media_id
      where j.transcript is not null and not exists (
        select 1 from semantic_sources s
        where s.media_id = j.media_id and s.language is null and s.revision = j.revision and s.title = m.title and s.recipe = ${meaningRecipe}
      )
      union all
      select t.media_id, t.language, t.revision, 1
      from transcript_translations t join media_items m on m.id = t.media_id
      where t.transcript is not null and not exists (
        select 1 from semantic_sources s
        where s.media_id = t.media_id and s.language = t.language and s.revision = t.revision and s.title = m.title and s.recipe = ${meaningRecipe}
      )
    ) order by kind limit 1`);
}

function countIndex(database: MeaningDatabase) {
  const total =
    database.get<{ count: number }>(
      sql`select (select count(*) from transcription_jobs where transcript is not null) + (select count(*) from transcript_translations where transcript is not null) as count`,
    )?.count ?? 0;
  const indexed =
    database.get<{ count: number }>(
      sql`select count(*) as count from semantic_sources s ${currentSource}`,
    )?.count ?? 0;
  return { indexed: Math.min(indexed, total), total };
}

function transcriptionRunning(database: MeaningDatabase) {
  return (
    database
      .select({ mediaId: transcriptionJobs.mediaId })
      .from(transcriptionJobs)
      .where(eq(transcriptionJobs.status, "running"))
      .limit(1)
      .get() !== undefined
  );
}

export function strongestMatches(found: ReadonlyMap<string, MeaningMatch>) {
  const ranked = [...found.entries()].toSorted(
    ([, first], [, second]) => second.score - first.score,
  );
  const best = ranked[0]?.[1].score ?? 0;
  const floor = Math.max(minimumSimilarity, best - similarityMargin);
  return new Map(ranked.filter(([, match]) => match.score >= floor).slice(0, maxMeaningMatches));
}

export interface SearchModelFiles {
  resolve: Models["resolve"];
  install: (id: string) => Effect.Effect<unknown, MediaError>;
}

export function createSemanticSearch(
  database: AppDatabase,
  models: SearchModelFiles,
  {
    createEncoder = createProcessEncoder,
    pollMs = 3000,
  }: { createEncoder?: CreateEncoder; pollMs?: number } = {},
) {
  let encoder: Encoder | undefined;
  let indexing: AbortController | undefined;
  let failure: string | null = null;
  let wakeup: Queue.Queue<void> | undefined;
  let started = false;

  const wake = () => {
    if (wakeup) Queue.offerUnsafe(wakeup, undefined);
  };
  const enabled = () => readSearchByMeaning(database);
  const closeEncoder = async () => {
    const current = encoder;
    encoder = undefined;
    await current?.close();
  };
  const readyEncoder = () =>
    models.resolve(searchModel.id).pipe(
      Effect.flatMap(({ search, searchData, tokenizer, tokenizerConfig }) =>
        search && searchData && tokenizer && tokenizerConfig
          ? storage(() => {
              if (!enabled()) throw new MediaError("unavailable", "Search by meaning is off.");
              encoder ??= createEncoder({ model: search, tokenizer, tokenizerConfig });
              return encoder;
            })
          : Effect.fail(
              new MediaError("unavailable", "The model catalog is missing a required file."),
            ),
      ),
    );
  const active = () =>
    Effect.gen(function* () {
      if (!(yield* storage(enabled))) return false;
      return Option.isSome(yield* models.resolve(searchModel.id).pipe(Effect.option));
    });
  const stop = (cause: unknown, fallback: string) =>
    Effect.sync(() => {
      failure = cause instanceof MediaError ? cause.message : fallback;
    }).pipe(Effect.andThen(Effect.logError(fallback, cause)));

  const status = () =>
    storage((): SearchByMeaningStatus => ({
      enabled: enabled(),
      ...countIndex(database),
      error: failure,
    }));

  async function indexSource(source: StaleSource, model: Encoder, signal: AbortSignal) {
    const stored = readSource(database, source);
    if (stored?.revision !== source.revision) return;
    const windows = textWindows(stored.transcript.words);
    const vectors: Float32Array[] = [];
    for (let first = 0; first < windows.length; first += batchSize) {
      signal.throwIfAborted();
      if (transcriptionRunning(database)) return;
      vectors.push(
        ...(await model.encode(
          windows
            .slice(first, first + batchSize)
            .map((window) => `${documentPrompt(stored.title)}${window.text}`),
        )),
      );
    }
    signal.throwIfAborted();
    database.transaction((transaction) => {
      if (!readSearchByMeaning(transaction)) return;
      const current = readSource(transaction, source);
      if (current?.revision !== source.revision || current.title !== stored.title) return;
      transaction.delete(semanticSources).where(sourceFilter(source)).run();
      const { id } = transaction
        .insert(semanticSources)
        .values({ ...source, title: stored.title, recipe: meaningRecipe })
        .returning({ id: semanticSources.id })
        .get();
      const rows = windows.map((window, index) => {
        const vector = vectors[index];
        if (!vector) throw new Error("A passage of the transcript has no vector.");
        return {
          sourceId: id,
          startMs: window.startMs,
          text: window.text,
          vector: vectorBytes(vector),
        };
      });
      for (let first = 0; first < rows.length; first += windowsPerInsert)
        transaction
          .insert(semanticWindows)
          .values(rows.slice(first, first + windowsPerInsert))
          .run();
    });
  }

  const waitForChange = (queue: Queue.Queue<void>) =>
    Effect.race(Queue.take(queue), Effect.sleep(pollMs));

  const worker = (queue: Queue.Queue<void>) =>
    Effect.forever(
      Effect.gen(function* () {
        if (failure !== null || !(yield* storage(enabled))) return yield* Queue.take(queue);
        const controller = new AbortController();
        indexing = controller;
        return yield* Effect.gen(function* () {
          const ready = yield* readyEncoder().pipe(Effect.option);
          if (Option.isNone(ready)) return yield* waitForChange(queue);
          const source = yield* storage(() =>
            transcriptionRunning(database) ? undefined : nextStaleSource(database),
          );
          if (!source) return yield* waitForChange(queue);
          const indexed = yield* Effect.tryPromise({
            try: () => indexSource(source, ready.value, controller.signal),
            catch: (cause) => cause,
          }).pipe(Effect.result);
          if (Result.isSuccess(indexed) || controller.signal.aborted) return yield* Effect.void;
          return yield* stop(
            indexed.failure,
            "Could not index a transcript for search by meaning.",
          );
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              if (indexing === controller) indexing = undefined;
            }),
          ),
        );
      }),
    );

  return {
    active,
    status,
    wake,
    choose: (choice: boolean) =>
      Effect.gen(function* () {
        if (choice) yield* models.install(searchModel.id);
        yield* storage(() => {
          saveSearchByMeaning(database, choice);
          failure = null;
          if (!choice) {
            indexing?.abort();
            database.delete(semanticSources).run();
          }
        });
        if (!choice) yield* Effect.promise(closeEncoder);
        wake();
        return yield* status();
      }),
    find: (query: string, mediaIds: ReadonlySet<string>) =>
      Effect.gen(function* () {
        if (failure !== null || mediaIds.size === 0 || !(yield* storage(enabled))) return null;
        const ready = yield* readyEncoder().pipe(Effect.option);
        if (Option.isNone(ready)) return null;
        const encoded = yield* Effect.tryPromise({
          try: async () => {
            const [vector] = await ready.value.encode([`${queryPrompt}${query}`]);
            if (!vector) throw new Error("The search model returned no vector for the query.");
            return vector;
          },
          catch: (cause) => cause,
        }).pipe(Effect.result);
        if (Result.isFailure(encoded)) {
          yield* stop(encoded.failure, "Could not search by meaning.");
          return null;
        }
        const vector = encoded.success;
        return yield* storage(() => {
          const similarity = createSimilarity(vector);
          const found = new Map<string, MeaningMatch>();
          const rows = database.$client.prepare(freshWindows.sql).iterate(...freshWindows.params);
          for (const row of rows) {
            if (!isStoredWindow(row))
              throw new Error("The search by meaning index returned an invalid row.");
            const { mediaId, vector: stored, ...window } = row;
            if (!mediaIds.has(mediaId)) continue;
            const score = similarity(stored);
            if (score > (found.get(mediaId)?.score ?? -Infinity))
              found.set(mediaId, { score, ...window });
          }
          return strongestMatches(found);
        });
      }),
    start: () =>
      Effect.gen(function* () {
        if (started)
          return yield* Effect.fail(
            new MediaError("conflict", "The search by meaning worker is already running."),
          );
        started = true;
        const queue = yield* Queue.sliding<void>(1);
        wakeup = queue;
        return yield* Effect.forkScoped(worker(queue));
      }),
    close: () =>
      Effect.promise(async () => {
        indexing?.abort();
        await closeEncoder();
      }),
  };
}

export type SemanticSearch = ReturnType<typeof createSemanticSearch>;

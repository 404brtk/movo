import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { Deferred, Effect, type Scope } from "effect";
import { expect, it, onTestFinished } from "vitest";
import { openDatabase, type AppDatabase } from "../../../../src/server/db/database.ts";
import { MediaError } from "../../../../src/server/media/error.ts";
import { createMediaLibrary } from "../../../../src/server/media/library.ts";
import { createMediaTools } from "../../../../src/server/media-tools/tools.ts";
import type { ModelPaths } from "../../../../src/server/models/catalog.ts";
import type { Encoder } from "../../../../src/server/semantic/encoder.ts";
import {
  createSemanticSearch,
  documentPrompt,
  queryPrompt,
  type SemanticSearch,
} from "../../../../src/server/semantic/semantic-search.ts";
import { createTranscriptions } from "../../../../src/server/transcriptions/jobs.ts";
import { translations } from "../../../../src/server/translations/translations.schema.ts";
import type { MediaItem } from "../../../../src/shared/contracts/media.ts";
import type { Transcript } from "../../../../src/shared/contracts/transcriptions.ts";
import { conceptVector } from "../../../helpers/concept-encoder.ts";
import { timedWords } from "../../../helpers/timed-words.ts";

const audio = readFileSync(new URL("../../../fixtures/tone.wav", import.meta.url));
const video = readFileSync(new URL("../../../fixtures/sample.webm", import.meta.url));

function createFakeEncoder() {
  const calls: string[][] = [];
  let gate = Promise.resolve();
  let failure: MediaError | undefined;
  let closed = 0;
  const encoder: Encoder = {
    encode: async (texts) => {
      calls.push([...texts]);
      if (texts.some((text) => !text.startsWith(queryPrompt))) await gate;
      if (failure) {
        const thrown = failure;
        failure = undefined;
        throw thrown;
      }
      return texts.map(conceptVector);
    },
    close: async () => {
      closed += 1;
    },
  };
  return {
    encoder,
    calls,
    closed: () => closed,
    hold: () => {
      let release: (() => void) | undefined;
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => release?.();
    },
    failOnce: (message: string) => {
      failure = new MediaError("unavailable", message);
    },
  };
}

const modelFiles: ModelPaths = {
  search: "model",
  searchData: "model data",
  tokenizer: "tokenizer",
  tokenizerConfig: "config",
};

interface Fixture {
  database: AppDatabase;
  library: ReturnType<typeof createMediaLibrary>;
  meaning: SemanticSearch;
  encoder: ReturnType<typeof createFakeEncoder>;
  meeting: MediaItem;
  review: MediaItem;
  installs: () => number;
  encodersCreated: () => number;
  setModelReady: (ready: boolean) => void;
  holdModelCheck: () => { checking: () => boolean; release: () => void };
  transcribe: (media: MediaItem, text: string) => Effect.Effect<void>;
  holdTranscriptions: () => Effect.Effect<Deferred.Deferred<void>>;
  startTranscription: (media: MediaItem, text: string) => Effect.Effect<void>;
}

async function withMeaning(
  signal: AbortSignal,
  test: (fixture: Fixture) => Effect.Effect<void, unknown, Scope.Scope>,
) {
  const directory = await mkdtemp(join(tmpdir(), "movo-meaning-"));
  const running = Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const database = yield* openDatabase(join(directory, "app.sqlite"));
        const tools = createMediaTools({ dataDirectory: directory });
        const encoder = createFakeEncoder();
        let installs = 0;
        let encodersCreated = 0;
        let modelReady = true;
        let modelCheck: { waiting: number; gate: Promise<void> } | undefined;
        const meaning = createSemanticSearch(
          database,
          {
            resolve: () =>
              Effect.promise(async () => {
                if (!modelCheck) return;
                modelCheck.waiting += 1;
                await modelCheck.gate;
              }).pipe(
                Effect.flatMap(() =>
                  modelReady
                    ? Effect.succeed(modelFiles)
                    : Effect.fail(new MediaError("unavailable", "Not installed.")),
                ),
              ),
            install: () =>
              Effect.sync(() => {
                installs += 1;
              }),
          },
          {
            createEncoder: () => {
              encodersCreated += 1;
              return encoder.encoder;
            },
            pollMs: 20,
          },
        );
        yield* meaning.start();
        const library = createMediaLibrary(
          database,
          directory,
          () => tools.resolve("ffprobe"),
          meaning,
        );
        let nextTranscript: Transcript = { language: null, words: [] };
        let release = yield* Deferred.make<void>();
        yield* Deferred.succeed(release, undefined);
        const transcriptions = createTranscriptions(database, { dataDirectory: directory }, tools, {
          check: () => Effect.void,
          transcribe: () =>
            Effect.suspend(() => Deferred.await(release)).pipe(Effect.map(() => nextTranscript)),
        });
        yield* transcriptions.start();
        const meeting = yield* library.import(new Response(audio).body, "Meeting.wav");
        const review = yield* library.import(new Response(video).body, "Review.webm");
        const startTranscription = (media: MediaItem, text: string) =>
          Effect.gen(function* () {
            nextTranscript = { language: "en", words: timedWords(0, 1500, text) };
            const existing = yield* transcriptions.get(media.id);
            yield* existing ? transcriptions.retry(media.id) : transcriptions.enqueue(media.id);
            yield* Effect.promise(() =>
              expect
                .poll(async () => (await Effect.runPromise(transcriptions.get(media.id)))?.status, {
                  timeout: 10000,
                })
                .not.toBe("queued"),
            );
          }).pipe(Effect.orDie);
        yield* test({
          database,
          library,
          meaning,
          encoder,
          meeting,
          review,
          installs: () => installs,
          encodersCreated: () => encodersCreated,
          setModelReady: (ready) => {
            modelReady = ready;
          },
          holdModelCheck: () => {
            let open: (() => void) | undefined;
            const check = {
              waiting: 0,
              gate: new Promise<void>((resolve) => {
                open = resolve;
              }),
            };
            modelCheck = check;
            return {
              checking: () => check.waiting > 0,
              release: () => {
                modelCheck = undefined;
                open?.();
              },
            };
          },
          holdTranscriptions: () =>
            Effect.gen(function* () {
              release = yield* Deferred.make<void>();
              return release;
            }),
          startTranscription,
          transcribe: (media, text) =>
            Effect.gen(function* () {
              yield* startTranscription(media, text);
              yield* Effect.promise(() =>
                expect
                  .poll(
                    async () => {
                      const job = await Effect.runPromise(transcriptions.get(media.id));
                      return job?.status === "failed" ? job.error : job?.status;
                    },
                    { timeout: 10000 },
                  )
                  .toBe("completed"),
              );
            }),
        });
      }),
    ),
    { signal },
  );
  onTestFinished(async () => {
    await running.catch(() => undefined);
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });
  await running;
}

const indexed = (meaning: SemanticSearch, expected: { indexed: number; total: number }) =>
  Effect.promise(() =>
    expect
      .poll(
        async () => {
          const { indexed: done, total } = await Effect.runPromise(meaning.status());
          return { indexed: done, total };
        },
        { timeout: 10000 },
      )
      .toEqual(expected),
  );

const titles = (items: readonly { title: string }[]) => items.map((item) => item.title);

const insertTranslation = (
  database: AppDatabase,
  media: MediaItem,
  language: "de" | "pl",
  text: string,
) =>
  database
    .insert(translations)
    .values({
      mediaId: media.id,
      language,
      attempt: `${language}-attempt`,
      connectionId: null,
      modelId: "model",
      modelName: "Model",
      contextTokens: null,
      scope: "all",
      fresh: false,
      status: "completed",
      done: 1,
      total: 1,
      queuedAt: 1,
      sourceRevision: 0,
      transcript: { language, words: timedWords(0, 1500, text) },
    })
    .run();

const meaningRows = (database: AppDatabase) =>
  database.get<{ sources: number; windows: number }>(
    sql`select (select count(*) from semantic_sources) as sources, (select count(*) from semantic_windows) as windows`,
  );

it("finds recordings by meaning once it is turned on, beside word matches and in translations", async ({
  signal,
}) => {
  await withMeaning(
    signal,
    ({ database, library, meaning, encoder, meeting, review, transcribe, installs }) =>
      Effect.gen(function* () {
        yield* transcribe(review, "The budget is clear. Plan for tomorrow.");
        yield* transcribe(meeting, "We talked about dinner at home.");
        expect(yield* library.list({ q: "pieniądze" })).toEqual([]);
        expect(encoder.calls).toEqual([]);
        expect(yield* meaning.choose(true)).toMatchObject({ enabled: true, error: null });
        expect(installs()).toBe(1);
        yield* indexed(meaning, { indexed: 2, total: 2 });
        expect(encoder.calls.flat().toSorted()).toEqual([
          `${documentPrompt("Meeting")}We talked about dinner at home.`,
          `${documentPrompt("Review")}The budget is clear. Plan for tomorrow.`,
        ]);

        const [found, ...others] = yield* library.list({ q: "pieniądze" });
        expect(others).toEqual([]);
        expect(found).toMatchObject({
          id: review.id,
          match: {
            title: [],
            passages: [
              {
                startMs: 0,
                text: "The budget is clear. Plan for tomorrow.",
                ranges: [],
                byMeaning: true,
              },
            ],
            passageCount: 0,
            everyWordPassageCount: 0,
          },
        });
        expect(encoder.calls.at(-1)).toEqual([`${queryPrompt}pieniądze`]);

        const [partlyWords] = yield* library.list({ q: "money tomorrow" });
        expect(partlyWords).toMatchObject({
          id: review.id,
          match: {
            passages: [
              {
                text: "The budget is clear. Plan for tomorrow.",
                ranges: [],
                byMeaning: true,
              },
            ],
            passageCount: 0,
          },
        });

        const [wordMatch] = yield* library.list({ q: "budget" });
        expect(wordMatch?.match?.passages).toEqual([
          { startMs: 0, text: "The budget is clear.", ranges: [{ start: 4, end: 10 }] },
        ]);
        expect(yield* library.list({ q: "pieniądze", kind: "audio" })).toEqual([]);

        insertTranslation(database, meeting, "de", "Wir sprachen über Geld zu Hause.");
        yield* indexed(meaning, { indexed: 3, total: 3 });
        const money = yield* library.list({ q: "money" });
        expect(titles(money).toSorted()).toEqual(["Meeting", "Review"]);
        expect(money.find((item) => item.id === meeting.id)?.match?.passages).toEqual([
          {
            startMs: 0,
            text: "Wir sprachen über Geld zu Hause.",
            ranges: [],
            byMeaning: true,
            language: "de",
          },
        ]);
        expect(yield* library.browse({ q: "money" })).toMatchObject({
          searchByMeaning: { indexed: 3, total: 3, error: null },
        });
        expect(yield* library.browse({})).not.toHaveProperty("searchByMeaning");

        yield* library.rename(meeting.id, "Dinner plans");
        yield* Effect.promise(() =>
          expect
            .poll(
              () =>
                encoder.calls
                  .flat()
                  .filter((text) => text.startsWith(documentPrompt("Dinner plans")))
                  .toSorted(),
              { timeout: 10000 },
            )
            .toEqual([
              `${documentPrompt("Dinner plans")}We talked about dinner at home.`,
              `${documentPrompt("Dinner plans")}Wir sprachen über Geld zu Hause.`,
            ]),
        );
        yield* indexed(meaning, { indexed: 3, total: 3 });
      }),
  );
});

it("keeps the index in step with new versions, deletions and turning it off", async ({
  signal,
}) => {
  await withMeaning(
    signal,
    ({ database, library, meaning, encoder, meeting, review, transcribe }) =>
      Effect.gen(function* () {
        yield* transcribe(review, "The budget is clear.");
        yield* transcribe(meeting, "We talked about dinner.");
        yield* meaning.choose(true);
        yield* indexed(meaning, { indexed: 2, total: 2 });
        insertTranslation(database, meeting, "pl", "Rozmawialiśmy o kolacji.");
        yield* indexed(meaning, { indexed: 3, total: 3 });

        const release = encoder.hold();
        yield* transcribe(review, "We shared our favourite recipes.");
        expect((yield* meaning.status()).indexed).toBe(2);
        expect(yield* library.list({ q: "money" })).toEqual([]);
        release();
        yield* indexed(meaning, { indexed: 3, total: 3 });
        expect(titles(yield* library.list({ q: "cooking" }))).toEqual(["Review"]);
        expect(yield* library.list({ q: "money" })).toEqual([]);

        database.delete(translations).run();
        expect(yield* meaning.status()).toMatchObject({ indexed: 2, total: 2 });
        yield* library.remove(meeting.id);
        expect(meaningRows(database)).toEqual({ sources: 1, windows: 1 });

        expect(yield* meaning.choose(false)).toEqual({
          enabled: false,
          indexed: 0,
          total: 1,
          error: null,
        });
        expect(meaningRows(database)).toEqual({ sources: 0, windows: 0 });
        expect(encoder.closed()).toBe(1);
        const calls = encoder.calls.length;
        expect(yield* library.list({ q: "cooking" })).toEqual([]);
        expect(encoder.calls).toHaveLength(calls);
      }),
  );
});

it("does not start the model when it is turned off while the model files are being checked", async ({
  signal,
}) => {
  await withMeaning(signal, ({ meaning, transcribe, review, encodersCreated, holdModelCheck }) =>
    Effect.gen(function* () {
      yield* transcribe(review, "The budget is clear.");
      const check = holdModelCheck();
      yield* meaning.choose(true);
      yield* Effect.promise(() => expect.poll(check.checking, { timeout: 10000 }).toBe(true));
      yield* meaning.choose(false);
      check.release();
      yield* Effect.sleep(100);
      expect(encodersCreated()).toBe(0);
      expect(yield* meaning.status()).toMatchObject({ enabled: false, indexed: 0 });
    }),
  );
});

it("pauses preparing a long transcript when a transcription starts and finishes it afterwards", async ({
  signal,
}) => {
  await withMeaning(
    signal,
    ({ meaning, encoder, meeting, review, transcribe, holdTranscriptions, startTranscription }) =>
      Effect.gen(function* () {
        yield* transcribe(review, "The budget is clear. ".repeat(700));
        const documents = () =>
          encoder.calls.filter((call) => !call.some((text) => text.startsWith(queryPrompt)));
        const releaseEncoder = encoder.hold();
        yield* meaning.choose(true);
        yield* Effect.promise(() =>
          expect.poll(() => documents().length, { timeout: 10000 }).toBe(1),
        );
        const releaseTranscription = yield* holdTranscriptions();
        yield* startTranscription(meeting, "We talked about dinner.");
        releaseEncoder();
        yield* Effect.sleep(200);
        expect(documents()).toHaveLength(1);
        expect(yield* meaning.status()).toMatchObject({ indexed: 0, total: 1 });

        yield* Deferred.succeed(releaseTranscription, undefined);
        yield* indexed(meaning, { indexed: 2, total: 2 });
        expect(documents().length).toBeGreaterThan(2);
      }),
  );
});

it("waits for a running transcription and for the model, and reports a failure until turned on again", async ({
  signal,
}) => {
  await withMeaning(
    signal,
    ({
      library,
      meaning,
      encoder,
      meeting,
      review,
      transcribe,
      holdTranscriptions,
      startTranscription,
      setModelReady,
    }) =>
      Effect.gen(function* () {
        yield* transcribe(review, "The budget is clear.");
        setModelReady(false);
        yield* meaning.choose(true);
        yield* Effect.sleep(100);
        expect(yield* meaning.status()).toMatchObject({ indexed: 0, total: 1 });
        expect(yield* library.list({ q: "money" })).toEqual([]);
        expect(yield* library.browse({ q: "money" })).not.toHaveProperty("searchByMeaning");
        expect(encoder.calls).toEqual([]);

        const release = yield* holdTranscriptions();
        yield* startTranscription(meeting, "We talked about dinner.");
        setModelReady(true);
        yield* Effect.sleep(100);
        expect(encoder.calls).toEqual([]);
        yield* Deferred.succeed(release, undefined);
        yield* indexed(meaning, { indexed: 2, total: 2 });

        encoder.failOnce("The model process stopped.");
        yield* transcribe(review, "We shared our favourite recipes.");
        yield* Effect.promise(() =>
          expect
            .poll(async () => (await Effect.runPromise(meaning.status())).error, { timeout: 10000 })
            .toBe("The model process stopped."),
        );
        const calls = encoder.calls.length;
        yield* Effect.sleep(100);
        expect(encoder.calls).toHaveLength(calls);
        expect(yield* meaning.choose(true)).toMatchObject({ error: null });
        yield* indexed(meaning, { indexed: 2, total: 2 });
        expect(titles(yield* library.list({ q: "cooking" }))).toEqual(["Review"]);

        encoder.failOnce("The model process stopped.");
        expect(titles(yield* library.list({ q: "dinner" }))).toEqual(["Meeting"]);
        expect(yield* library.browse({ q: "dinner" })).toMatchObject({
          searchByMeaning: { error: "The model process stopped." },
        });
        const queries = encoder.calls.length;
        expect(titles(yield* library.list({ q: "dinner" }))).toEqual(["Meeting"]);
        expect(encoder.calls).toHaveLength(queries);
      }),
  );
});

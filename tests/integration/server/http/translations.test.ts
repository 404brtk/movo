import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { APICallError } from "ai";
import { eq } from "drizzle-orm";
import { Deferred, Effect, Schema } from "effect";
import { expect, it, onTestFinished } from "vitest";
import { aiConnections } from "../../../../src/server/ask/ask.schema.ts";
import { openDatabase, type AppDatabase } from "../../../../src/server/db/database.ts";
import { createCorrections } from "../../../../src/server/corrections/corrections.ts";
import { createDownloads } from "../../../../src/server/downloads/jobs.ts";
import { createApp } from "../../../../src/server/http/app.ts";
import { createMcpHandler } from "../../../../src/server/mcp/server.ts";
import { createMediaLibrary } from "../../../../src/server/media/library.ts";
import { createMediaTools } from "../../../../src/server/media-tools/tools.ts";
import { createOverviews } from "../../../../src/server/overview/overviews.ts";
import { createTags } from "../../../../src/server/tags/tags.ts";
import {
  createTranscriptions,
  type Transcriptions,
} from "../../../../src/server/transcriptions/jobs.ts";
import { createTranslations } from "../../../../src/server/translations/jobs.ts";
import { transcriptionJobs } from "../../../../src/server/transcriptions/transcriptions.schema.ts";
import { translationPassages } from "../../../../src/server/translations/translations.schema.ts";
import { LibraryList } from "../../../../src/shared/contracts/library.ts";
import { ChapterRemoval, RecordingOverview } from "../../../../src/shared/contracts/overview.ts";
import { TranscriptHistory } from "../../../../src/shared/contracts/transcriptions.ts";
import {
  TranslationList,
  TranslationStatus,
  TranslationView,
} from "../../../../src/shared/contracts/translations.ts";
import { toolSuccess } from "../../../helpers/mcp-client.ts";
import { timedWords } from "../../../helpers/timed-words.ts";
import {
  isOverviewRequest,
  requestedPassages,
  translationModel,
  userText,
} from "../../../helpers/translation-model.ts";

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

type Reply = (options: LanguageModelV4CallOptions) => string | Promise<string>;

const AgentRecording = Schema.Struct({
  summary: Schema.NullOr(Schema.Struct({ text: Schema.String, outdated: Schema.Boolean })),
});

const english: Record<string, string> = {
  "Pierwsze zdanie.": "First sentence.",
  "Drugie zdanie.": "Second sentence.",
  "Zmienione zdanie.": "Changed sentence.",
};

const passagesReply: Reply = (options) =>
  JSON.stringify(
    requestedPassages(options).map(([id, text]) => [id, english[text] ?? `English ${text}`]),
  );

interface Harness {
  app: ReturnType<typeof createApp>;
  database: AppDatabase;
  transcriptions: Transcriptions;
  mediaId: string;
  connectionId: string;
  calls: () => number;
  reply: (next: Reply) => void;
  hold: (gate: Deferred.Deferred<void> | undefined) => void;
  failModel: (error: Error | undefined) => void;
  modelKeys: (string | null)[];
  agentSummary: () => Promise<typeof AgentRecording.Type.summary>;
}

async function withTranslations(signal: AbortSignal, run: (harness: Harness) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "movo-translation-http-"));
  const running = Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const database = yield* openDatabase(join(directory, "app.sqlite"));
        const config = { dataDirectory: directory };
        const tools = createMediaTools(config);
        const library = createMediaLibrary(database, directory, () => tools.resolve("ffprobe"));
        const audio = readFileSync(new URL("../../../fixtures/tone.wav", import.meta.url));
        const media = yield* library.import(
          new Response(audio).body,
          "recording.wav",
          audio.length,
        );
        const transcriptions = createTranscriptions(database, config, tools, {
          check: () => Effect.void,
          transcribe: () =>
            Effect.succeed({
              language: "pl",
              words: [
                ...timedWords(100, 900, "Pierwsze zdanie."),
                ...timedWords(1000, 1800, "Drugie zdanie."),
              ],
            }),
        });
        const connectionId = randomUUID();
        database
          .insert(aiConnections)
          .values({
            id: connectionId,
            kind: "server",
            baseUrl: "http://127.0.0.1:11434",
            createdAt: 1,
            verifiedAt: 1,
          })
          .run();
        let reply: Reply = passagesReply;
        let calls = 0;
        let gate: Deferred.Deferred<void> | undefined;
        const model = translationModel(async (options) => {
          calls++;
          if (gate)
            await Effect.runPromise(
              Deferred.await(gate),
              options.abortSignal ? { signal: options.abortSignal } : undefined,
            );
          return reply(options);
        });
        let modelFailure: Error | undefined;
        const modelKeys: (string | null)[] = [];
        const translations = createTranslations(database, (connection) => {
          modelKeys.push(connection.apiKey);
          if (modelFailure) throw modelFailure;
          return model;
        });
        const mcp = yield* Effect.acquireRelease(
          Effect.sync(() =>
            createMcpHandler({
              library,
              downloads: createDownloads(database, config, tools, {
                preview: (url) => Effect.succeed({ url, title: "A source", durationSeconds: 2 }),
                download: () => Effect.never,
              }),
              transcriptions,
              overviews: createOverviews(database, { library, transcriptions, translations }),
              translations,
              corrections: createCorrections(database, transcriptions),
              tags: createTags(database, library),
              port: 4310,
            }),
          ),
          (handler) => Effect.promise(() => handler.dispose()),
        );
        const app = createApp(database, config, undefined, {
          tools,
          transcriptions,
          translations,
          mcp,
        });
        yield* transcriptions.start();
        yield* translations.start();
        yield* transcriptions.enqueue(media.id);
        yield* Effect.promise(async () => {
          await expect
            .poll(async () => (await Effect.runPromise(transcriptions.get(media.id)))?.status)
            .toBe("completed");
          await run({
            app,
            database,
            transcriptions,
            mediaId: media.id,
            connectionId,
            calls: () => calls,
            reply: (next) => {
              reply = next;
            },
            hold: (next) => {
              gate = next;
            },
            failModel: (error) => {
              modelFailure = error;
            },
            modelKeys,
            agentSummary: async () =>
              (
                await toolSuccess(AgentRecording, app, "get_recording", {
                  mediaId: media.id,
                  language: "en",
                })
              ).summary,
          });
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

function client({ app, mediaId, connectionId, transcriptions }: Harness) {
  const api = `http://127.0.0.1:4310/api/media/${mediaId}`;
  const translations = `${api}/translations`;
  const original = async () => {
    const job = await Effect.runPromise(transcriptions.get(mediaId));
    if (!job?.transcript) throw new Error("No transcript");
    return job;
  };
  const status = async () =>
    Schema.decodeUnknownSync(TranslationList)(await (await app.request(translations)).json())[0];
  const view = async () =>
    Schema.decodeUnknownSync(TranslationView)(
      await (await app.request(`${translations}/en`)).json(),
    );
  return {
    api,
    translations,
    original,
    status,
    view,
    text: async () => (await view()).transcript.words.map((word) => word.text).join(" "),
    start: async (fresh = false, sourceRevision?: number) =>
      app.request(
        translations,
        json("POST", {
          sourceRevision: sourceRevision ?? (await original()).revision,
          language: "en",
          sourceLanguage: "pl",
          fresh,
          model: {
            connectionId,
            modelId: "test-model",
            modelName: "Test model",
            contextTokens: 4096,
          },
        }),
      ),
    changeOriginal: async (find: string, replacement: string) => {
      const { revision } = await original();
      await Effect.runPromise(
        transcriptions.replace(mediaId, { revision, find, replacement }, "app"),
      );
    },
    exportVtt: () => app.request(`${api}/transcription/export/vtt?language=en`),
  };
}

it("shows who made the recording in a translation and its export", async ({ signal }) => {
  await withTranslations(signal, async (harness) => {
    const translation = client(harness);
    const { transcript } = await translation.original();
    if (!transcript) throw new Error("No transcript");
    harness.database
      .update(transcriptionJobs)
      .set({
        transcript: {
          ...transcript,
          words: transcript.words.map((word, index) => ({ ...word, speaker: index < 2 ? 2 : 1 })),
          self: 1,
          others: 2,
        },
      })
      .where(eq(transcriptionJobs.mediaId, harness.mediaId))
      .run();
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    const { revision, transcript: translated } = await translation.view();
    expect(translated).toMatchObject({ language: "en", self: 1, others: 2 });
    const edited = await harness.app.request(
      `${translation.translations}/en/edit`,
      json("POST", { revision, firstWord: 0, wordCount: 1, text: "Opening" }),
    );
    expect(edited.status).toBe(200);
    const exported = await harness.app.request(
      `${translation.api}/transcription/export/txt?language=en&labels=pl`,
    );
    expect(await exported.text()).toBe("Rozmówcy: Opening sentence.\n\nTy: Second sentence.");
  });
});

it("translates a recording, keeps own edits through an update and translates only what changed", async ({
  signal,
}) => {
  await withTranslations(signal, async (harness) => {
    const { app } = harness;
    const translation = client(harness);
    const original = await translation.original();

    expect((await translation.start(false, original.revision + 1)).status).toBe(409);
    expect((await translation.start()).status).toBe(202);
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect(harness.calls()).toBe(1);
    expect(await translation.text()).toBe("First sentence. Second sentence.");
    const firstPublished = await translation.status();
    expect(firstPublished).toMatchObject({ translatedBy: "Test model", stale: null });
    const exported = await translation.exportVtt();
    expect(exported.headers.get("content-disposition")).toContain("recording.en.vtt");
    expect(await exported.text()).toMatch(/00:00:00\.100 --> 00:00:00\.\d{3}\nFirst sentence\./u);
    expect((await translation.original()).transcript).toEqual(original.transcript);

    const before = await translation.view();
    const secondWord = before.transcript.words.findIndex((word) => word.text === "Second");
    const edited = await app.request(
      `${translation.translations}/en/edit`,
      json("POST", {
        revision: before.revision,
        firstWord: secondWord,
        wordCount: 2,
        text: "My second sentence.",
      }),
    );
    expect(edited.status).toBe(200);
    expect(await translation.text()).toBe("First sentence. My second sentence.");
    const history = Schema.decodeUnknownSync(TranscriptHistory)(
      await (await app.request(`${translation.translations}/en/changes`)).json(),
    );
    expect(history.total).toBe(1);
    expect(
      await (
        await app.request(`${translation.translations}/en/changes/${before.revision + 1}`)
      ).json(),
    ).toEqual({ places: [{ startMs: 1000, before: "Second", after: "My second", speaker: null }] });
    expect(
      Schema.decodeUnknownSync(TranscriptHistory)(
        await (await app.request(`${translation.api}/transcription/changes`)).json(),
      ).total,
    ).toBe(0);

    await translation.changeOriginal("Pierwsze", "Zmienione");
    expect((await translation.status())?.stale).toEqual({
      passages: 1,
      summary: false,
      chapters: 0,
    });
    const requested: string[] = [];
    harness.reply((options) => {
      requested.push(...requestedPassages(options).map(([, text]) => text));
      return passagesReply(options);
    });
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect(requested).toEqual(["Zmienione zdanie."]);
    expect(await translation.text()).toBe("Changed sentence. My second sentence.");
    expect((await translation.status())?.stale).toBeNull();
    expect(
      Schema.decodeUnknownSync(TranscriptHistory)(
        await (await app.request(`${translation.translations}/en/changes`)).json(),
      ).total,
    ).toBe(0);
    const stale = await app.request(
      `${translation.translations}/en/edit`,
      json("POST", { revision: before.revision, firstWord: 0, wordCount: 1, text: "Old" }),
    );
    expect(stale.status).toBe(409);

    const callsBefore = harness.calls();
    expect((await translation.start()).status).toBe(202);
    expect(harness.calls()).toBe(callsBefore);

    const found = Schema.decodeUnknownSync(LibraryList)(
      await (await app.request("http://127.0.0.1:4310/api/media?q=second")).json(),
    );
    expect(found.items[0]?.match?.passages[0]).toMatchObject({
      text: "My second sentence.",
      language: "en",
    });
    const both = Schema.decodeUnknownSync(LibraryList)(
      await (await app.request("http://127.0.0.1:4310/api/media?q=zdanie")).json(),
    );
    expect(both.items[0]?.match?.passages[0]?.language).toBeUndefined();

    expect((await translation.start(true)).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect(await translation.text()).toBe("Changed sentence. Second sentence.");
    const lastBeforeDeletion = (await translation.view()).revision;

    expect((await app.request(`${translation.translations}/en`, { method: "DELETE" })).status).toBe(
      200,
    );
    expect(await translation.status()).toBeUndefined();
    expect((await translation.exportVtt()).status).toBe(404);
    const gone = Schema.decodeUnknownSync(LibraryList)(
      await (await app.request("http://127.0.0.1:4310/api/media?q=second")).json(),
    );
    expect(gone.items).toEqual([]);

    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    for (const revision of [firstPublished?.revision, lastBeforeDeletion]) {
      const staleEdit = await app.request(
        `${translation.translations}/en/edit`,
        json("POST", { revision, firstWord: 0, wordCount: 1, text: "Stale" }),
      );
      expect(staleEdit.status).toBe(409);
    }
    expect((await translation.view()).revision).toBe(lastBeforeDeletion + 1);
    expect(await translation.text()).toBe("Changed sentence. Second sentence.");
  });
});

it("stops only the attempt it was asked to stop and continues from saved passages", async ({
  signal,
}) => {
  await withTranslations(signal, async (harness) => {
    const { app } = harness;
    const translation = client(harness);
    const cancel = (attempt: string) =>
      app.request(`${translation.translations}/en/cancel`, json("POST", { attempt }));
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    const published = await translation.status();
    await translation.changeOriginal("Pierwsze", "Zmienione");

    const gate = Deferred.makeUnsafe<void>();
    harness.hold(gate);
    expect((await translation.start()).status).toBe(202);
    await expect.poll(harness.calls).toBe(2);
    const running = await translation.status();
    expect(running?.status).toBe("running");
    expect((await cancel(published?.attempt ?? "")).status).toBe(200);
    expect((await translation.status())?.status).toBe("running");
    const stopped = Schema.decodeUnknownSync(TranslationStatus)(
      await (await cancel(running?.attempt ?? "")).json(),
    );
    expect(stopped.status).toBe("cancelled");
    harness.hold(undefined);
    await Effect.runPromise(Deferred.succeed(gate, undefined));
    expect(await translation.text()).toBe("First sentence. Second sentence.");
    expect((await translation.status())?.stale?.passages).toBe(1);

    const resumed = await app.request(`${translation.translations}/en/resume`, { method: "POST" });
    expect(resumed.status).toBe(202);
    expect(Schema.decodeUnknownSync(TranslationStatus)(await resumed.json())).toMatchObject({
      modelName: "Test model",
      scope: "all",
    });
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect(await translation.text()).toBe("Changed sentence. Second sentence.");

    const again = Deferred.makeUnsafe<void>();
    harness.hold(again);
    harness.reply((options) =>
      JSON.stringify(requestedPassages(options).map(([id, text]) => [id, `Again: ${text}`])),
    );
    expect((await translation.start(true)).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("running");
    expect((await cancel((await translation.status())?.attempt ?? "")).status).toBe(200);
    harness.hold(undefined);
    await Effect.runPromise(Deferred.succeed(again, undefined));
    expect(
      (await app.request(`${translation.translations}/en/resume`, { method: "POST" })).status,
    ).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect(await translation.text()).toBe("Again: Zmienione zdanie. Again: Drugie zdanie.");
  });
});

it("fails on an unexpected error, retries a renewed key once and survives a transcript edit mid-request", async ({
  signal,
}) => {
  await withTranslations(signal, async (harness) => {
    const translation = client(harness);
    harness.failModel(new Error("The model factory broke."));
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("failed");
    expect((await translation.status())?.error).toBe(
      "The translation stopped because of an unexpected error. Try again.",
    );
    harness.failModel(undefined);

    let rejected = false;
    harness.reply((options) => {
      if (!rejected) {
        rejected = true;
        harness.database
          .update(aiConnections)
          .set({ apiKey: "renewed-key", verifiedAt: 2 })
          .where(eq(aiConnections.id, harness.connectionId))
          .run();
        throw new APICallError({
          message: "invalid key",
          url: "http://localhost",
          requestBodyValues: {},
          statusCode: 401,
        });
      }
      return passagesReply(options);
    });
    harness.modelKeys.length = 0;
    expect((await translation.start()).status).toBe(202);
    await expect
      .poll(async () => (await translation.status())?.status)
      .not.toMatch(/queued|running/u);
    expect(await translation.status()).toMatchObject({ status: "completed", error: null });
    expect(harness.modelKeys).toEqual([null, "renewed-key"]);
    expect(await translation.text()).toBe("First sentence. Second sentence.");

    harness.reply(() => {
      throw new APICallError({
        message: "invalid key",
        url: "http://localhost",
        requestBodyValues: {},
        statusCode: 401,
      });
    });
    await translation.changeOriginal("Pierwsze", "Zmienione");
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("failed");
    expect((await translation.status())?.error).toBe(
      "The model provider rejected your key. Update the connection and try again.",
    );

    const gate = Deferred.makeUnsafe<void>();
    harness.hold(gate);
    harness.reply(passagesReply);
    const calls = harness.calls();
    expect((await translation.start()).status).toBe(202);
    await expect.poll(harness.calls).toBe(calls + 1);
    await translation.changeOriginal("Drugie", "Ostatnie");
    harness.hold(undefined);
    await Effect.runPromise(Deferred.succeed(gate, undefined));
    await expect.poll(async () => (await translation.status())?.status).toBe("failed");
    expect((await translation.status())?.error).toBe(
      "The original transcript changed. Translate the current transcript.",
    );
    expect(await translation.text()).toBe("First sentence. Second sentence.");
  });
});

const overview = async (response: Response) =>
  Schema.decodeUnknownSync(RecordingOverview)(await response.json());

const OverviewPrompt = Schema.fromJsonString(
  Schema.Struct({
    summary: Schema.NullOr(Schema.String),
    keyPoints: Schema.Array(Schema.String),
    chapters: Schema.Array(Schema.Tuple([Schema.Number, Schema.String])),
  }),
);

it("translates the summary and chapters with the transcript and keeps every language in step", async ({
  signal,
}) => {
  await withTranslations(signal, async (harness) => {
    const { app } = harness;
    const translation = client(harness);
    await overview(
      await app.request(
        `${translation.api}/summary`,
        json("PUT", {
          text: "Polskie podsumowanie.",
          keyPoints: [{ startMs: 100, text: "Pierwszy punkt" }],
        }),
      ),
    );
    const { chapters } = await overview(
      await app.request(
        `${translation.api}/chapters`,
        json("POST", { startMs: 0, title: "Początek" }),
      ),
    );
    const chapterId = chapters[0]?.id ?? "";
    let overviewReplies = 0;
    let brokenOverview = false;
    harness.reply((options) => {
      if (!isOverviewRequest(options)) return passagesReply(options);
      overviewReplies++;
      if (brokenOverview) return "not json";
      const source = Schema.decodeUnknownSync(OverviewPrompt)(userText(options));
      return JSON.stringify({
        summary: source.summary && `English: ${source.summary}`,
        keyPoints: source.keyPoints.map((point) => `English: ${point}`),
        chapters: source.chapters.map(([index, title]) => [index, `English: ${title}`]),
      });
    });

    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect(await translation.view()).toMatchObject({
      summary: {
        text: "English: Polskie podsumowanie.",
        keyPoints: [{ startMs: 100, text: "English: Pierwszy punkt" }],
      },
      chapters: [{ id: chapterId, title: "English: Początek" }],
    });
    expect(overviewReplies).toBe(1);

    const renamed = await app.request(
      `${translation.api}/chapters/${chapterId}?language=en`,
      json("PATCH", { title: "Opening" }),
    );
    expect((await overview(renamed)).chapters[0]?.title).toBe("Opening");
    expect((await translation.view()).chapters).toEqual([{ id: chapterId, title: "Opening" }]);
    expect((await translation.status())?.stale).toBeNull();

    const view = await translation.view();
    const summaryEdit = await app.request(
      `${translation.translations}/en/summary`,
      json("PUT", { text: "My summary.", keyPoints: ["My point"] }),
    );
    expect(summaryEdit.status).toBe(200);
    expect((await translation.view()).summary).toEqual({
      text: "My summary.",
      keyPoints: [{ startMs: 100, text: "My point" }],
    });
    expect(
      (
        await app.request(
          `${translation.translations}/en/summary`,
          json("PUT", { text: "My summary.", keyPoints: [] }),
        )
      ).status,
    ).toBe(400);
    expect((await translation.view()).revision).toBe(view.revision);

    await app.request(
      `${translation.api}/summary`,
      json("PUT", {
        text: "Nowe podsumowanie.",
        keyPoints: [{ startMs: 100, text: "Pierwszy punkt" }],
      }),
    );
    expect((await translation.status())?.stale).toEqual({
      passages: 0,
      summary: true,
      chapters: 0,
    });
    expect(await harness.agentSummary()).toEqual({ text: "My summary.", outdated: true });

    brokenOverview = true;
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect((await translation.status())?.summaryError).toBe(
      "The model returned an incomplete translation of the summary. Try again or choose another model.",
    );
    expect((await translation.status())?.stale).toBeNull();
    expect(await harness.agentSummary()).toEqual({ text: "My summary.", outdated: true });

    brokenOverview = false;
    const calls = harness.calls();
    expect(
      (await app.request(`${translation.translations}/en/summary/retry`, { method: "POST" }))
        .status,
    ).toBe(202);
    await expect.poll(async () => (await translation.status())?.summaryError).toBeNull();
    expect(harness.calls()).toBe(calls + 1);
    expect((await translation.view()).summary?.text).toBe("English: Nowe podsumowanie.");
    expect(await harness.agentSummary()).toEqual({
      text: "English: Nowe podsumowanie.",
      outdated: false,
    });

    await app.request(
      `${translation.api}/chapters/${chapterId}`,
      json("PATCH", { title: "Wstęp" }),
    );
    brokenOverview = true;
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect((await translation.status())?.summaryError).not.toBeNull();
    expect(await harness.agentSummary()).toEqual({
      text: "English: Nowe podsumowanie.",
      outdated: false,
    });
    brokenOverview = false;
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.summaryError).toBeNull();

    await app.request(`${translation.api}/summary`, { method: "DELETE" });
    expect((await translation.view()).summary).toBeNull();
    expect((await translation.status())?.stale).toBeNull();
  });
});

it("keeps a summary or chapter removed while the model translates it removed", async ({
  signal,
}) => {
  await withTranslations(signal, async (harness) => {
    const { app } = harness;
    const translation = client(harness);
    await app.request(
      `${translation.api}/summary`,
      json("PUT", { text: "Polskie podsumowanie.", keyPoints: [] }),
    );
    const { chapters } = await overview(
      await app.request(
        `${translation.api}/chapters`,
        json("POST", { startMs: 0, title: "Początek" }),
      ),
    );
    const chapterId = chapters[0]?.id ?? "";
    let asked = Deferred.makeUnsafe<void>();
    let answer = Deferred.makeUnsafe<void>();
    harness.reply(async (options) => {
      if (!isOverviewRequest(options)) return passagesReply(options);
      await Effect.runPromise(Deferred.succeed(asked, undefined));
      await Effect.runPromise(Deferred.await(answer));
      const source = Schema.decodeUnknownSync(OverviewPrompt)(userText(options));
      return JSON.stringify({
        summary: source.summary && "English summary.",
        keyPoints: [],
        chapters: source.chapters.map(([index]) => [index, "Opening"]),
      });
    });
    const removeWhileTranslating = async (fresh: boolean, path: string) => {
      asked = Deferred.makeUnsafe();
      answer = Deferred.makeUnsafe();
      expect((await translation.start(fresh)).status).toBe(202);
      await Effect.runPromise(Deferred.await(asked));
      expect((await app.request(`${translation.api}/${path}`, { method: "DELETE" })).status).toBe(
        200,
      );
      await Effect.runPromise(Deferred.succeed(answer, undefined));
      await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    };

    await removeWhileTranslating(false, "summary");
    expect(await translation.view()).toMatchObject({
      summary: null,
      chapters: [{ id: chapterId, title: "Opening" }],
    });

    await removeWhileTranslating(true, `chapters/${chapterId}`);
    expect(await translation.view()).toMatchObject({ summary: null, chapters: [] });
    expect(await translation.text()).toBe("First sentence. Second sentence.");
  });
});

it("restores a deleted chapter with its titles in every language", async ({ signal }) => {
  await withTranslations(signal, async (harness) => {
    const { app } = harness;
    const translation = client(harness);
    const { chapters } = await overview(
      await app.request(
        `${translation.api}/chapters`,
        json("POST", { startMs: 0, title: "Początek" }),
      ),
    );
    const chapterId = chapters[0]?.id ?? "";
    harness.reply((options) =>
      isOverviewRequest(options)
        ? JSON.stringify({ summary: null, keyPoints: [], chapters: [[0, "Opening"]] })
        : passagesReply(options),
    );
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");

    const deleted = await app.request(`${translation.api}/chapters/${chapterId}`, {
      method: "DELETE",
    });
    const { removed } = Schema.decodeUnknownSync(ChapterRemoval)(await deleted.json());
    expect(removed).toEqual({
      id: chapterId,
      startMs: 0,
      title: "Początek",
      translations: [{ language: "en", title: "Opening", sourceTitle: "Początek" }],
    });
    expect(
      (await app.request(`${translation.api}/chapters/${chapterId}`, { method: "DELETE" })).status,
    ).toBe(404);

    const restored = await overview(
      await app.request(`${translation.api}/chapters`, json("POST", removed)),
    );
    expect(restored.chapters).toEqual([
      expect.objectContaining({ id: chapterId, title: "Początek" }),
    ]);
    expect((await translation.view()).chapters).toEqual([{ id: chapterId, title: "Opening" }]);
    expect((await translation.status())?.stale).toBeNull();
  });
});

it("asks the model again instead of reusing a saved passage a transcript would reject", async ({
  signal,
}) => {
  await withTranslations(signal, async (harness) => {
    const { app } = harness;
    const translation = client(harness);
    await app.request(
      `${translation.api}/summary`,
      json("PUT", { text: "Polskie podsumowanie.", keyPoints: [] }),
    );
    const asked = Deferred.makeUnsafe<void>();
    const answer = Deferred.makeUnsafe<void>();
    harness.reply(async (options) => {
      if (!isOverviewRequest(options)) return passagesReply(options);
      await Effect.runPromise(Deferred.succeed(asked, undefined));
      await Effect.runPromise(Deferred.await(answer));
      return JSON.stringify({ summary: "English summary.", keyPoints: [], chapters: [] });
    });
    expect((await translation.start()).status).toBe(202);
    await Effect.runPromise(Deferred.await(asked));
    const attempt = (await translation.status())?.attempt ?? "";
    expect(
      (await app.request(`${translation.translations}/en/cancel`, json("POST", { attempt })))
        .status,
    ).toBe(200);
    await Effect.runPromise(Deferred.succeed(answer, undefined));
    expect(harness.database.select().from(translationPassages).all()).toHaveLength(2);
    harness.database
      .update(translationPassages)
      .set({ text: "a".repeat(1025) })
      .where(eq(translationPassages.mediaId, harness.mediaId))
      .run();

    const calls = harness.calls();
    expect(
      (await app.request(`${translation.translations}/en/resume`, { method: "POST" })).status,
    ).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect(harness.calls()).toBe(calls + 2);
    expect(await translation.text()).toBe("First sentence. Second sentence.");
  });
});

it("translates a summary rewritten while its earlier version was being translated", async ({
  signal,
}) => {
  await withTranslations(signal, async (harness) => {
    const { app } = harness;
    const translation = client(harness);
    const writeSummary = (text: string) =>
      app.request(`${translation.api}/summary`, json("PUT", { text, keyPoints: [] }));
    await writeSummary("Pierwsze podsumowanie.");
    const asked = Deferred.makeUnsafe<void>();
    const answer = Deferred.makeUnsafe<void>();
    harness.reply(async (options) => {
      if (!isOverviewRequest(options)) return passagesReply(options);
      await Effect.runPromise(Deferred.succeed(asked, undefined));
      await Effect.runPromise(Deferred.await(answer));
      const source = Schema.decodeUnknownSync(OverviewPrompt)(userText(options));
      return JSON.stringify({ summary: `English: ${source.summary}`, keyPoints: [], chapters: [] });
    });
    expect((await translation.start()).status).toBe(202);
    await Effect.runPromise(Deferred.await(asked));
    expect((await writeSummary("Drugie podsumowanie.")).status).toBe(200);
    await Effect.runPromise(Deferred.succeed(answer, undefined));

    await expect
      .poll(async () => (await translation.view()).summary?.text)
      .toBe("English: Drugie podsumowanie.");
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect((await translation.status())?.stale).toBeNull();
  });
});

it("keeps the translated summary closed for edits while a translation could replace it", async ({
  signal,
}) => {
  await withTranslations(signal, async (harness) => {
    const { app } = harness;
    const translation = client(harness);
    await app.request(
      `${translation.api}/summary`,
      json("PUT", { text: "Polskie podsumowanie.", keyPoints: [] }),
    );
    harness.reply((options) =>
      isOverviewRequest(options)
        ? JSON.stringify({ summary: "English summary.", keyPoints: [], chapters: [] })
        : passagesReply(options),
    );
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    const editSummary = (text: string) =>
      app.request(`${translation.translations}/en/summary`, json("PUT", { text, keyPoints: [] }));

    const gate = Deferred.makeUnsafe<void>();
    harness.hold(gate);
    expect((await translation.start(true)).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("running");
    expect((await editSummary("My summary.")).status).toBe(409);
    harness.hold(undefined);
    await Effect.runPromise(Deferred.succeed(gate, undefined));
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");

    expect((await editSummary("My summary.")).status).toBe(200);
    expect((await translation.view()).summary?.text).toBe("My summary.");
  });
});

it("translates the summary again when retrying a failed Translate again", async ({ signal }) => {
  await withTranslations(signal, async (harness) => {
    const { app } = harness;
    const translation = client(harness);
    await app.request(
      `${translation.api}/summary`,
      json("PUT", { text: "Polskie podsumowanie.", keyPoints: [] }),
    );
    let summaryReply: string | null = "First summary.";
    harness.reply((options) =>
      isOverviewRequest(options)
        ? summaryReply === null
          ? "not json"
          : JSON.stringify({ summary: summaryReply, keyPoints: [], chapters: [] })
        : passagesReply(options),
    );
    expect((await translation.start()).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");

    summaryReply = null;
    expect((await translation.start(true)).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.summaryError).not.toBeNull();
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");

    summaryReply = "Second summary.";
    const calls = harness.calls();
    expect(
      (await app.request(`${translation.translations}/en/summary/retry`, { method: "POST" }))
        .status,
    ).toBe(202);
    await expect.poll(async () => (await translation.status())?.summaryError).toBeNull();
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect(harness.calls()).toBe(calls + 1);
    expect((await translation.view()).summary?.text).toBe("Second summary.");
  });
});

it("continues a stopped summary retry without touching the fixed transcript", async ({
  signal,
}) => {
  await withTranslations(signal, async (harness) => {
    const { app } = harness;
    const translation = client(harness);
    await app.request(
      `${translation.api}/summary`,
      json("PUT", { text: "Polskie podsumowanie.", keyPoints: [] }),
    );
    let summaryReply: string | null = null;
    let held: Deferred.Deferred<void> | undefined;
    const asked = Deferred.makeUnsafe<void>();
    harness.reply(async (options) => {
      if (!isOverviewRequest(options)) return passagesReply(options);
      if (held) {
        await Effect.runPromise(Deferred.succeed(asked, undefined));
        await Effect.runPromise(Deferred.await(held));
      }
      return summaryReply === null
        ? "not json"
        : JSON.stringify({ summary: summaryReply, keyPoints: [], chapters: [] });
    });
    expect((await translation.start(true)).status).toBe(202);
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect((await translation.status())?.summaryError).not.toBeNull();

    const before = await translation.view();
    const edited = await app.request(
      `${translation.translations}/en/edit`,
      json("POST", { revision: before.revision, firstWord: 0, wordCount: 2, text: "My first." }),
    );
    expect(edited.status).toBe(200);

    held = Deferred.makeUnsafe<void>();
    summaryReply = "English summary.";
    expect(
      (await app.request(`${translation.translations}/en/summary/retry`, { method: "POST" }))
        .status,
    ).toBe(202);
    await Effect.runPromise(Deferred.await(asked));
    const attempt = (await translation.status())?.attempt ?? "";
    expect(
      (await app.request(`${translation.translations}/en/cancel`, json("POST", { attempt })))
        .status,
    ).toBe(200);
    await Effect.runPromise(Deferred.succeed(held, undefined));
    held = undefined;

    expect(
      (await app.request(`${translation.translations}/en/resume`, { method: "POST" })).status,
    ).toBe(202);
    await expect
      .poll(async () => (await translation.view()).summary?.text)
      .toBe("English summary.");
    await expect.poll(async () => (await translation.status())?.status).toBe("completed");
    expect(await translation.text()).toBe("My first. Second sentence.");
    const history = Schema.decodeUnknownSync(TranscriptHistory)(
      await (await app.request(`${translation.translations}/en/changes`)).json(),
    );
    expect(history.changes.length).toBeGreaterThan(0);
  });
});

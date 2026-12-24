import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { eq, sql } from "drizzle-orm";
import { Deferred, Effect, Schema } from "effect";
import { expect, it, onTestFinished } from "vitest";
import { aiConnections, askSettings } from "../../../../src/server/ask/ask.schema.ts";
import { createCorrections } from "../../../../src/server/corrections/corrections.ts";
import { transcriptCorrections } from "../../../../src/server/corrections/corrections.schema.ts";
import { openDatabase, type AppDatabase } from "../../../../src/server/db/database.ts";
import { createApp } from "../../../../src/server/http/app.ts";
import { createMediaLibrary } from "../../../../src/server/media/library.ts";
import { createMediaTools } from "../../../../src/server/media-tools/tools.ts";
import { createModels } from "../../../../src/server/models/models.ts";
import {
  createTranscriptions,
  type Transcriptions,
} from "../../../../src/server/transcriptions/jobs.ts";
import { CorrectionView } from "../../../../src/shared/contracts/corrections.ts";
import { TranscriptHistory } from "../../../../src/shared/contracts/transcriptions.ts";
import { timedWords } from "../../../helpers/timed-words.ts";
import {
  isTermRequest,
  requestedPassages,
  systemText,
  translationModel,
} from "../../../helpers/translation-model.ts";

type Reply = (options: LanguageModelV4CallOptions) => string | Promise<string>;

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const fixes: Record<string, string> = {
  "We use kubernetis daily.": "We use Kubernetes daily.",
  "Then Anna leaves.": "Something else was said here instead.",
};

const fixingReply: Reply = (options) =>
  JSON.stringify(
    requestedPassages(options).flatMap(([id, text]) => {
      const fixed = fixes[text];
      return fixed ? [[id, fixed]] : [];
    }),
  );

interface Harness {
  app: ReturnType<typeof createApp>;
  database: AppDatabase;
  transcriptions: Transcriptions;
  api: string;
  requested: string[];
  termsRequested: string[];
  instructions: string[];
  reply: (next: Reply) => void;
  replyTerms: (terms: readonly string[]) => void;
  hold: (gate: Deferred.Deferred<void> | undefined) => void;
}

async function withCorrections(signal: AbortSignal, run: (harness: Harness) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "movo-correction-http-"));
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
          "Weekly sync.wav",
          audio.length,
        );
        const transcriptions = createTranscriptions(
          database,
          config,
          tools,
          {
            check: () => Effect.void,
            transcribe: () =>
              Effect.succeed({
                language: "en",
                words: [
                  ...timedWords(100, 700, "We use kubernetis daily."),
                  ...timedWords(800, 1300, "Then Anna leaves."),
                  ...timedWords(1400, 1800, "Bye."),
                ],
              }),
          },
          {
            wakeCorrections: () => corrections.wake(),
            abortCorrection: (attempt) => corrections.abort(attempt),
          },
        );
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
        database
          .insert(askSettings)
          .values({ id: 1, connectionId, modelId: "test-model", modelName: "Test model" })
          .run();
        let reply = fixingReply;
        let gate: Deferred.Deferred<void> | undefined;
        let terms: readonly string[] = [];
        const requested: string[] = [];
        const termsRequested: string[] = [];
        const instructions: string[] = [];
        const model = translationModel(async (options) => {
          const texts = requestedPassages(options).map(([, text]) => text);
          if (isTermRequest(options)) {
            termsRequested.push(...texts);
            return JSON.stringify(terms);
          }
          requested.push(...texts);
          instructions.push(systemText(options));
          if (gate)
            await Effect.runPromise(
              Deferred.await(gate),
              options.abortSignal ? { signal: options.abortSignal } : undefined,
            );
          return reply(options);
        });
        const corrections = createCorrections(database, transcriptions, () => model);
        const app = createApp(database, config, undefined, {
          tools,
          models: createModels({ database, cacheDirectory: join(directory, "hf-cache") }),
          transcriptions,
          corrections,
        });
        yield* transcriptions.start();
        yield* corrections.start();
        yield* transcriptions.enqueue(media.id);
        yield* Effect.promise(async () => {
          await expect
            .poll(async () => (await Effect.runPromise(transcriptions.get(media.id)))?.status)
            .toBe("completed");
          await run({
            app,
            database,
            transcriptions,
            api: `http://127.0.0.1:4310/api/media/${media.id}`,
            requested,
            termsRequested,
            instructions,
            reply: (next) => {
              reply = next;
            },
            replyTerms: (next) => {
              terms = next;
            },
            hold: (next) => {
              gate = next;
            },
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

function client({ app, api, transcriptions }: Harness) {
  const status = async () =>
    Schema.decodeUnknownSync(CorrectionView)(await (await app.request(`${api}/correction`)).json());
  const settled = async () => {
    await expect
      .poll(async () => (await status())?.status)
      .toMatch(/^(completed|failed|cancelled)$/u);
    return status();
  };
  const history = async () =>
    Schema.decodeUnknownSync(TranscriptHistory)(
      await (await app.request(`${api}/transcription/changes`)).json(),
    );
  const text = async () => {
    const found = await Effect.runPromise(transcriptions.get(api.split("/").at(-1) ?? ""));
    return found?.transcript?.words.map((word) => word.text).join(" ");
  };
  return {
    status,
    settled,
    history,
    text,
    start: () => app.request(`${api}/correction`, { method: "POST" }),
  };
}

it("corrects misheard words as one version, keeps reworded passages and checks the whole transcript again the next time", async ({
  signal,
}) => {
  await withCorrections(signal, async (harness) => {
    const correction = client(harness);
    expect(await correction.status()).toBeNull();
    expect((await correction.start()).status).toBe(202);
    expect(await correction.settled()).toMatchObject({
      status: "completed",
      modelName: "Test model",
      done: 3,
      total: 3,
      correctedCount: 1,
      resultRevision: 2,
    });
    expect(await correction.text()).toBe("We use Kubernetes daily. Then Anna leaves. Bye.");
    expect((await correction.history()).changes).toMatchObject([
      { revision: 2, kind: "correction", source: "app", replacementCount: 1 },
    ]);
    expect(
      await (await harness.app.request(`${harness.api}/transcription/changes/2`)).json(),
    ).toEqual({
      places: [{ startMs: 400, before: "kubernetis", after: "Kubernetes", speaker: null }],
    });

    const first = await correction.status();
    harness.requested.length = 0;
    expect((await correction.start()).status).toBe(202);
    expect(await correction.settled()).toMatchObject({
      status: "completed",
      correctedCount: 0,
      resultRevision: null,
    });
    const attempt = (id: string) => harness.app.request(`${harness.api}/correction/attempts/${id}`);
    expect(await (await attempt(first?.attempt ?? "")).json()).toEqual(first);
    expect(await (await attempt(randomUUID())).json()).toBeNull();
    expect((await attempt("latest")).status).toBe(400);
    expect(harness.requested).toEqual(["We use Kubernetes daily.", "Then Anna leaves.", "Bye."]);
    expect((await correction.history()).total).toBe(1);
  });
});

it("gives every batch the names the whole recording uses", async ({ signal }) => {
  await withCorrections(signal, async (harness) => {
    const correction = client(harness);
    harness.replyTerms(["Kubernetes", "Anna"]);
    expect((await correction.start()).status).toBe(202);
    expect(await correction.settled()).toMatchObject({ status: "completed", correctedCount: 1 });
    expect(harness.termsRequested).toEqual([
      "We use kubernetis daily.",
      "Then Anna leaves.",
      "Bye.",
    ]);
    expect(harness.instructions).toEqual([
      expect.stringContaining('as it spells them: "Kubernetes", "Anna".'),
    ]);
  });
});

it("keeps the names of unchanged passages when a correction continues after an edit", async ({
  signal,
}) => {
  await withCorrections(signal, async (harness) => {
    const correction = client(harness);
    harness.replyTerms(["Kubernetes", "Anna"]);
    harness.hold(Effect.runSync(Deferred.make<void>()));
    expect((await correction.start()).status).toBe(202);
    await expect.poll(() => harness.requested.length).toBe(3);
    const attempt = (await correction.status())?.attempt;
    await harness.app.request(`${harness.api}/correction/cancel`, json("POST", { attempt }));
    expect(await correction.settled()).toMatchObject({ status: "cancelled" });
    const edited = await harness.app.request(
      `${harness.api}/transcription/edit`,
      json("POST", { revision: 1, firstWord: 0, wordCount: 1, text: "So" }),
    );
    expect(edited.status).toBe(200);

    harness.hold(undefined);
    harness.replyTerms([]);
    harness.termsRequested.length = 0;
    harness.instructions.length = 0;
    await harness.app.request(`${harness.api}/correction/resume`, json("POST", { attempt }));
    expect(await correction.settled()).toMatchObject({ status: "completed" });
    expect(harness.termsRequested).toEqual(["So use kubernetis daily.", "Then Anna leaves."]);
    expect(harness.instructions).toEqual([
      expect.stringContaining('as it spells them: "Kubernetes", "Anna".'),
    ]);
  });
});

it("applies the corrections to a transcript edited during the correction and checks only the edited passages again", async ({
  signal,
}) => {
  await withCorrections(signal, async (harness) => {
    const correction = client(harness);
    const gate = Effect.runSync(Deferred.make<void>());
    harness.hold(gate);
    expect((await correction.start()).status).toBe(202);
    await expect.poll(() => harness.requested.length).toBe(3);
    const edited = await harness.app.request(
      `${harness.api}/transcription/edit`,
      json("POST", { revision: 1, firstWord: 7, wordCount: 1, text: "Goodbye." }),
    );
    expect(edited.status).toBe(200);
    harness.hold(undefined);
    Effect.runSync(Deferred.succeed(gate, undefined));
    expect(await correction.settled()).toMatchObject({
      status: "completed",
      correctedCount: 1,
      resultRevision: 3,
    });
    expect(harness.requested.slice(3)).toEqual(["Then Anna leaves.", "Goodbye."]);
    expect(await correction.text()).toBe("We use Kubernetes daily. Then Anna leaves. Goodbye.");
  });
});

it("stops a correction, continues it with its model and notes from the saved answers and explains a missing model or connection", async ({
  signal,
}) => {
  await withCorrections(signal, async (harness) => {
    const correction = client(harness);
    harness.hold(Effect.runSync(Deferred.make<void>()));
    expect((await correction.start()).status).toBe(202);
    await expect.poll(() => harness.requested.length).toBe(3);
    const attempt = (await correction.status())?.attempt;
    const stopped = await harness.app.request(
      `${harness.api}/correction/cancel`,
      json("POST", { attempt }),
    );
    expect(stopped.status).toBe(200);
    expect(await correction.settled()).toMatchObject({ status: "cancelled" });
    expect(await correction.text()).toBe("We use kubernetis daily. Then Anna leaves. Bye.");

    harness.hold(undefined);
    harness.termsRequested.length = 0;
    harness.database.update(askSettings).set({ modelId: "other", modelName: "Other model" }).run();
    const resume = (chosen: string | undefined) =>
      harness.app.request(`${harness.api}/correction/resume`, json("POST", { attempt: chosen }));
    expect((await resume(attempt)).status).toBe(202);
    expect(await correction.settled()).toMatchObject({
      status: "completed",
      correctedCount: 1,
      modelName: "Test model",
    });
    expect(harness.termsRequested).toEqual([]);

    harness.database
      .update(transcriptCorrections)
      .set({ notes: "A talk about Kubernetes." })
      .where(eq(transcriptCorrections.attempt, attempt ?? ""))
      .run();
    harness.instructions.length = 0;
    expect((await resume(attempt)).status).toBe(202);
    expect(await correction.settled()).toMatchObject({
      status: "completed",
      modelName: "Test model",
      notes: "A talk about Kubernetes.",
    });
    expect(harness.instructions).toEqual([expect.stringContaining("A talk about Kubernetes.")]);
    expect(await (await resume(randomUUID())).json()).toEqual({
      code: "correctionMissing",
      error: "This correction no longer exists.",
    });

    harness.database.delete(askSettings).run();
    harness.database.delete(aiConnections).run();
    expect(await (await resume(attempt)).json()).toEqual({
      code: "correctionDisconnected",
      error: "The model connection was removed. Correct the transcript again with another model.",
    });
    const missing = await correction.start();
    expect(missing.status).toBe(409);
    expect(await missing.json()).toEqual({
      error: "Connect a model in Settings to correct transcripts with AI.",
    });
  });
});

it("keeps the transcript unchanged when the correction stops while its version is saved", async ({
  signal,
}) => {
  await withCorrections(signal, async (harness) => {
    const correction = client(harness);
    harness.database.run(
      sql`CREATE TRIGGER stop_correction AFTER INSERT ON transcript_changes BEGIN UPDATE transcript_corrections SET status = 'cancelled'; END`,
    );
    expect((await correction.start()).status).toBe(202);
    expect(await correction.settled()).toMatchObject({
      status: "failed",
      error: "The correction was stopped.",
      resultRevision: null,
    });
    expect(await correction.text()).toBe("We use kubernetis daily. Then Anna leaves. Bye.");
    expect((await correction.history()).total).toBe(0);
  });
});

it("corrects each new transcript when Settings ask for it and forgets an old correction otherwise", async ({
  signal,
}) => {
  await withCorrections(signal, async (harness) => {
    const correction = client(harness);
    const setting = (correctWithAi: boolean) =>
      harness.app.request(
        "http://127.0.0.1:4310/api/models/correction",
        json("PUT", { correctWithAi }),
      );
    const transcribeAgain = async () => {
      const retried = await harness.app.request(`${harness.api}/transcription/retry`, {
        method: "POST",
      });
      expect(retried.status).toBe(202);
      await expect
        .poll(async () => (await harness.app.request(`${harness.api}/transcription`)).json())
        .toMatchObject({ status: "completed" });
    };
    expect(await (await setting(true)).json()).toEqual({ correctWithAi: true });
    expect(
      await (await harness.app.request("http://127.0.0.1:4310/api/models")).json(),
    ).toMatchObject({ correctWithAi: true });
    await transcribeAgain();
    expect(await correction.settled()).toMatchObject({ status: "completed", correctedCount: 1 });
    expect(await correction.text()).toBe("We use Kubernetes daily. Then Anna leaves. Bye.");
    expect((await correction.history()).changes).toMatchObject([{ kind: "correction" }]);

    await setting(false);
    await transcribeAgain();
    expect(await correction.status()).toBeNull();
    expect(await correction.text()).toBe("We use kubernetis daily. Then Anna leaves. Bye.");
  });
});

it("keeps the transcript and its correction as they were when stopping the correction fails", async ({
  signal,
}) => {
  await withCorrections(signal, async (harness) => {
    const correction = client(harness);
    harness.hold(Effect.runSync(Deferred.make<void>()));
    expect((await correction.start()).status).toBe(202);
    await expect.poll(() => harness.requested.length).toBe(3);
    harness.database.run(
      sql`CREATE TRIGGER keep_correction BEFORE UPDATE OF status ON transcript_corrections BEGIN SELECT RAISE(ABORT, 'locked'); END`,
    );
    const retried = await harness.app.request(`${harness.api}/transcription/retry`, {
      method: "POST",
    });
    expect(retried.status).toBe(500);
    expect(await (await harness.app.request(`${harness.api}/transcription`)).json()).toMatchObject({
      status: "completed",
      revision: 1,
    });
    expect(await correction.status()).toMatchObject({ status: "running" });

    harness.database.run(sql`DROP TRIGGER keep_correction`);
    const attempt = (await correction.status())?.attempt;
    await harness.app.request(`${harness.api}/correction/cancel`, json("POST", { attempt }));
    expect(await correction.settled()).toMatchObject({ status: "cancelled" });
  });
});

it("stops a running correction when the recording is transcribed again", async ({ signal }) => {
  await withCorrections(signal, async (harness) => {
    const correction = client(harness);
    harness.hold(Effect.runSync(Deferred.make<void>()));
    expect((await correction.start()).status).toBe(202);
    await expect.poll(() => harness.requested.length).toBe(3);
    const retried = await harness.app.request(`${harness.api}/transcription/retry`, {
      method: "POST",
    });
    expect(retried.status).toBe(202);
    await expect
      .poll(async () => (await harness.app.request(`${harness.api}/transcription`)).json())
      .toMatchObject({ status: "completed", revision: 2 });
    expect(await correction.status()).toBeNull();
    expect(await correction.text()).toBe("We use kubernetis daily. Then Anna leaves. Bye.");

    harness.hold(undefined);
    expect((await correction.start()).status).toBe(202);
    expect(await correction.settled()).toMatchObject({ status: "completed", correctedCount: 1 });
    expect(await correction.text()).toBe("We use Kubernetes daily. Then Anna leaves. Bye.");
  });
});

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deferred, Effect, Schema } from "effect";
import { expect, it } from "vitest";
import { aiConnections } from "../../../../src/server/ask/ask.schema.ts";
import { openDatabase } from "../../../../src/server/db/database.ts";
import { createApp } from "../../../../src/server/http/app.ts";
import { createMediaLibrary } from "../../../../src/server/media/library.ts";
import { createMediaTools } from "../../../../src/server/media-tools/tools.ts";
import { createTranscriptions } from "../../../../src/server/transcriptions/jobs.ts";
import { createTranslations } from "../../../../src/server/translations/jobs.ts";
import { TranslationList } from "../../../../src/shared/contracts/translations.ts";
import { timedWords } from "../../../helpers/timed-words.ts";
import { translationModel } from "../../../helpers/translation-model.ts";

const post = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const output = (first: string) =>
  JSON.stringify([
    { id: 1, text: "Second sentence." },
    { id: 0, text: first },
  ]);

it("keeps the saved translation through edits, invalid model output, cancellation and refreshes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-translation-http-"));
  try {
    await Effect.runPromise(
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
          let reply = output("First sentence.");
          let calls = 0;
          let deferred: Deferred.Deferred<void> | undefined;
          const model = translationModel(async ({ abortSignal }) => {
            calls++;
            if (deferred)
              await Effect.runPromise(
                Deferred.await(deferred),
                abortSignal ? { signal: abortSignal } : undefined,
              );
            return reply;
          });
          const translations = createTranslations(database, () => model);
          const app = createApp(database, config, undefined, {
            tools,
            transcriptions,
            translations,
          });
          yield* transcriptions.start();
          yield* translations.start();
          const api = `http://127.0.0.1:4310/api/media/${media.id}`;
          const translation = `${api}/translations`;
          yield* transcriptions.enqueue(media.id);
          const transcript = () => Effect.runPromise(transcriptions.get(media.id));
          const change = async (revision: number, find: string, replacement: string) => {
            const changed = await Effect.runPromise(
              transcriptions.replace(media.id, { revision, find, replacement }, "app"),
            );
            if (!changed) throw new Error("No edited transcript");
            return changed.revision;
          };
          yield* Effect.promise(async () => {
            await expect.poll(async () => (await transcript())?.status).toBe("completed");
            const original = await transcript();
            if (!original) throw new Error("No transcript");
            const request = {
              revision: original.revision,
              language: "en",
              sourceLanguage: "pl",
              model: {
                connectionId,
                modelId: "test-model",
                modelName: "Test model",
                contextTokens: 4096,
              },
            };
            const status = async () =>
              Schema.decodeUnknownSync(TranslationList)(
                await (await app.request(translation)).json(),
              )[0]?.status;
            const start = (revision: number) =>
              app.request(translation, post({ ...request, revision }));
            const saved = async () => (await app.request(`${translation}/en`)).json();
            const exportVtt = () => app.request(`${api}/transcription/export/vtt?language=en`);

            expect((await start(request.revision + 1)).status).toBe(409);
            expect((await start(request.revision)).status).toBe(202);
            expect((await start(request.revision)).status).toBe(202);
            await expect.poll(status).toBe("completed");
            expect(calls).toBe(1);
            expect(await saved()).toEqual({
              language: "en",
              revision: request.revision,
              speakers: [],
              passages: [
                { startMs: 100, endMs: 900, text: "First sentence." },
                { startMs: 1000, endMs: 1800, text: "Second sentence." },
              ],
            });
            const exported = await exportVtt();
            expect(exported.headers.get("content-disposition")).toContain("recording.en.vtt");
            expect(await exported.text()).toContain(
              "00:00:00.100 --> 00:00:00.900\nFirst sentence.",
            );
            expect((await transcript())?.transcript).toEqual(original.transcript);

            const edited = await change(request.revision, "Pierwsze", "Zmienione");
            reply = JSON.stringify([
              { id: 0, text: "Wrong" },
              { id: 0, text: "Duplicate" },
            ]);
            expect((await start(edited)).status).toBe(202);
            await expect.poll(status).toBe("failed");
            expect(await (await exportVtt()).text()).toContain("First sentence.");

            const gate = Deferred.makeUnsafe<void>();
            deferred = gate;
            reply = output("Changed sentence.");
            expect((await start(edited)).status).toBe(202);
            await expect.poll(() => calls).toBe(3);
            expect((await app.request(`${translation}/en/cancel`, { method: "POST" })).status).toBe(
              200,
            );
            expect(await status()).toBe("cancelled");
            deferred = undefined;
            await Effect.runPromise(Deferred.succeed(gate, undefined));
            expect(await (await exportVtt()).text()).toContain("First sentence.");

            const inFlight = Deferred.makeUnsafe<void>();
            deferred = inFlight;
            expect((await start(edited)).status).toBe(202);
            await expect.poll(() => calls).toBe(4);
            const changedAgain = await change(edited, "Drugie", "Ostatnie");
            deferred = undefined;
            await Effect.runPromise(Deferred.succeed(inFlight, undefined));
            await expect.poll(status).toBe("failed");
            expect(await (await exportVtt()).text()).toContain("First sentence.");

            expect((await start(changedAgain)).status).toBe(202);
            await expect.poll(status).toBe("completed");
            expect(await (await exportVtt()).text()).toContain("Changed sentence.");
            expect((await app.request(api, { method: "DELETE" })).status).toBe(200);
            expect((await exportVtt()).status).toBe(404);
          });
        }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

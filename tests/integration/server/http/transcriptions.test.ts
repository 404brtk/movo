import { readFileSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Fiber, Schema } from "effect";
import { expect, it } from "vitest";
import { LibraryList } from "../../../../src/shared/contracts/library.ts";
import { MediaItem } from "../../../../src/shared/contracts/media.ts";
import {
  TranscriptionJob,
  type Transcript,
} from "../../../../src/shared/contracts/transcriptions.ts";
import { openDatabase } from "../../../../src/server/db/database.ts";
import { MediaError } from "../../../../src/server/media/error.ts";
import { createMediaLibrary } from "../../../../src/server/media/library.ts";
import { createMediaTools } from "../../../../src/server/media-tools/tools.ts";
import { createTranscriptions } from "../../../../src/server/transcriptions/jobs.ts";
import { createApp } from "../../../../src/server/http/app.ts";
import { timedWords } from "../../../helpers/timed-words.ts";

it("runs transcription beyond the initiating request and exposes status, cancel and retry", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-transcription-http-"));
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
          let complete = false;
          const transcriptions = createTranscriptions(database, config, tools, {
            check: () => Effect.void,
            transcribe: () =>
              complete ? Effect.succeed({ language: null, words: [] }) : Effect.never,
          });
          const app = createApp(database, config, undefined, { tools, transcriptions });
          const worker = yield* transcriptions.start();
          const base = `http://127.0.0.1:4310/api/media/${media.id}/transcription`;
          yield* Effect.promise(async () => {
            const initial = await app.request(base);
            expect(initial.status).toBe(200);
            expect(initial.headers.get("cache-control")).toBe("no-store");
            expect(await initial.json()).toBeNull();
            expect(
              (await app.request("http://127.0.0.1:4310/api/media/invalid/transcription")).status,
            ).toBe(404);
            const controller = new AbortController();
            const response = await app.request(base, { method: "POST", signal: controller.signal });
            expect(response.status).toBe(202);
            expect(Schema.decodeUnknownSync(TranscriptionJob)(await response.json()).mediaId).toBe(
              media.id,
            );
            controller.abort();
            expect(
              (await app.request(base.replace("/transcription", ""), { method: "DELETE" })).status,
            ).toBe(409);
            await expect
              .poll(async () => (await Effect.runPromise(transcriptions.get(media.id)))?.status)
              .toBe("running");
            expect((await app.request(`${base}/export/txt`)).status).toBe(400);
            expect((await app.request(`${base}/retry`, { method: "POST" })).status).toBe(400);
            expect((await app.request(`${base}/cancel`, { method: "POST" })).status).toBe(200);
            expect((await Effect.runPromise(transcriptions.get(media.id)))?.status).toBe(
              "cancelled",
            );
            expect((await app.request(`${base}/export/txt`)).status).toBe(400);
            complete = true;
            expect((await app.request(`${base}/retry`, { method: "POST" })).status).toBe(202);
            await expect
              .poll(async () => (await Effect.runPromise(transcriptions.get(media.id)))?.status)
              .toBe("completed");
            expect(
              Schema.decodeUnknownSync(TranscriptionJob)(await (await app.request(base)).json())
                .transcript,
            ).toEqual({ language: null, words: [] });
            expect(await (await app.request(`${base}/export/vtt`)).text()).toBe("WEBVTT\n\n");
            const retryWith = (body: string) =>
              app.request(`${base}/retry`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body,
              });
            for (const body of [
              "{",
              JSON.stringify({ speakerModelId: "parakeet-ultra-q8" }),
              JSON.stringify({ speakerModelId: "x".repeat(5000) }),
            ]) {
              const rejected = await retryWith(body);
              expect(rejected.status).toBe(body.length > 4096 ? 413 : 400);
            }
            const chosen = await retryWith(
              JSON.stringify({ speakerModelId: "nemotron-3-diarization-q8" }),
            );
            expect(chosen.status).toBe(202);
            expect(Schema.decodeUnknownSync(TranscriptionJob)(await chosen.json())).toMatchObject({
              status: "queued",
              speakerModelId: "nemotron-3-diarization-q8",
            });
          });
          yield* Fiber.interrupt(worker);
        }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

it("downloads saved transcripts as UTF-8 attachments, including during a replacement attempt", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-transcription-export-"));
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
          const transcript: Transcript = {
            language: "pl",
            words: [
              ...timedWords(125, 999, "Zażółć."),
              ...timedWords(1000, 1800, "Second & <b>passage</b>."),
            ],
          };
          let attempts = 0;
          const transcriptions = createTranscriptions(database, config, tools, {
            check: () => Effect.void,
            transcribe: () => (++attempts === 1 ? Effect.succeed(transcript) : Effect.never),
          });
          const app = createApp(database, config, undefined, { tools, transcriptions });
          const base = `http://127.0.0.1:4310/api/media/${media.id}/transcription`;
          yield* Effect.promise(async () => {
            expect((await app.request(`${base}/export/txt`)).status).toBe(400);
            expect((await app.request(`${base}/export/pdf`)).status).toBe(400);
            expect(
              (
                await app.request(
                  "http://127.0.0.1:4310/api/media/invalid/transcription/export/txt",
                )
              ).status,
            ).toBe(404);
          });
          yield* transcriptions.enqueue(media.id);
          yield* Effect.promise(async () => {
            expect((await app.request(`${base}/export/txt`)).status).toBe(400);
          });
          const worker = yield* transcriptions.start();
          yield* Effect.promise(async () => {
            await expect
              .poll(async () => (await Effect.runPromise(transcriptions.get(media.id)))?.status)
              .toBe("completed");
            const exports = [
              {
                format: "txt",
                type: "text/plain; charset=utf-8",
                text: "Zażółć.\nSecond & <b>passage</b>.",
              },
              {
                format: "srt",
                type: "application/x-subrip; charset=utf-8",
                text: "1\n00:00:00,125 --> 00:00:00,999\nZażółć.\n\n2\n00:00:01,000 --> 00:00:01,800\nSecond &amp; &lt;b&gt;passage&lt;/b&gt;.\n\n",
              },
              {
                format: "vtt",
                type: "text/vtt; charset=utf-8",
                text: "WEBVTT\n\n1\n00:00:00.125 --> 00:00:00.999\nZażółć.\n\n2\n00:00:01.000 --> 00:00:01.800\nSecond &amp; &lt;b&gt;passage&lt;/b&gt;.\n\n",
              },
            ];
            for (const exported of exports) {
              const response = await app.request(`${base}/export/${exported.format}`);
              expect(response.status).toBe(200);
              expect(response.headers.get("content-type")).toBe(exported.type);
              expect(response.headers.get("content-disposition")).toBe(
                `attachment; filename="recording.${exported.format}"; filename*=UTF-8''recording.${exported.format}`,
              );
              expect(response.headers.get("cache-control")).toBe("private, no-store");
              expect(response.headers.get("x-content-type-options")).toBe("nosniff");
              expect(await response.text()).toBe(exported.text);
            }
            const timed = await app.request(`${base}/export/txt?speakers=off&timestamps=true`);
            expect(timed.status).toBe(200);
            expect(await timed.text()).toBe(
              "[00:00:00] Zażółć.\n[00:00:01] Second & <b>passage</b>.",
            );
            for (const query of ["timestamps=yes", "speakers=true"]) {
              const rejected = await app.request(`${base}/export/txt?${query}`);
              expect(rejected.status).toBe(400);
              expect(await rejected.json()).toMatchObject({
                error:
                  "Place speaker names at each turn, on every line or nowhere, choose true or false for timestamps, and choose a supported language.",
              });
            }
            expect(
              (
                await app.request(`${base}/export/txt`, {
                  headers: { origin: "https://foreign.example" },
                })
              ).status,
            ).toBe(403);
            expect((await Effect.runPromise(transcriptions.get(media.id)))?.transcript).toEqual(
              transcript,
            );
            expect(attempts).toBe(1);
            expect((await app.request(`${base}/retry`, { method: "POST" })).status).toBe(202);
            await expect.poll(() => attempts).toBe(2);
            const during = await app.request(`${base}/export/txt`);
            expect(during.status).toBe(200);
            expect(await during.text()).toBe(exports[0]?.text);
            expect((await app.request(`${base}/cancel`, { method: "POST" })).status).toBe(200);
            const rename = await app.request(base.replace("/transcription", ""), {
              method: "PATCH",
              body: JSON.stringify({ title: "Renamed transcript" }),
            });
            expect(rename.status).toBe(200);
            expect(
              (await app.request(`${base}/export/txt`)).headers.get("content-disposition"),
            ).toContain('filename="Renamed transcript.txt"');
            expect(
              (await app.request(base.replace("/transcription", ""), { method: "DELETE" })).status,
            ).toBe(200);
            expect((await app.request(`${base}/export/txt`)).status).toBe(404);
          });
          yield* Fiber.interrupt(worker);
        }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

it("removes the saved copy over HTTP while keeping the transcript and its exports", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-media-file-http-"));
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
          let transcribed = 0;
          const transcriptions = createTranscriptions(database, config, tools, {
            check: () => Effect.void,
            transcribe: () => {
              transcribed += 1;
              return Effect.succeed({ language: null, words: [...timedWords(0, 900, "Kept.")] });
            },
          });
          const app = createApp(database, config, undefined, { tools, transcriptions });
          const item = `http://127.0.0.1:4310/api/media/${media.id}`;
          yield* Effect.promise(async () => {
            const early = await app.request(`${item}/file`, { method: "DELETE" });
            expect(early.status).toBe(409);
            expect(await early.json()).toEqual({
              code: "removeNeedsTranscript",
              error: "Transcribe this recording before removing its saved copy.",
            });
            expect((await app.request(`${item}/file`)).status).toBe(200);
          });
          yield* transcriptions.enqueue(media.id);
          const worker = yield* transcriptions.start();
          yield* Effect.promise(async () => {
            await expect
              .poll(async () => (await Effect.runPromise(transcriptions.get(media.id)))?.status)
              .toBe("completed");
            const removed = await app.request(`${item}/file`, { method: "DELETE" });
            expect(removed.status).toBe(200);
            const body = await removed.json();
            expect(body).toEqual({ ...media, fileRemovedAt: expect.any(Number) });
            expect(await (await app.request(item)).json()).toEqual(body);
            const file = await app.request(`${item}/file`);
            expect(file.status).toBe(404);
            expect(await file.json()).toEqual({
              code: "copyRemoved",
              error:
                "The saved copy of this recording was removed. Its transcript is still available.",
            });
            expect(await (await app.request(`${item}/transcription/export/txt`)).text()).toBe(
              "Kept.",
            );
            expect(
              (await app.request(`${item}/transcription/retry`, { method: "POST" })).status,
            ).toBe(404);
            expect((await Effect.runPromise(transcriptions.get(media.id)))?.status).toBe(
              "completed",
            );
            expect(transcribed).toBe(1);
            expect((await app.request(item, { method: "DELETE" })).status).toBe(200);
            expect((await app.request(item)).status).toBe(404);
          });
          yield* Fiber.interrupt(worker);
        }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

it("edits, replaces, restores and undoes a transcript over HTTP and lists its changes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-transcript-edits-http-"));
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
                language: null,
                words: timedWords(0, 1900, "We use kubernetis daily."),
              }),
          });
          const app = createApp(database, config, undefined, { tools, transcriptions });
          const base = `http://127.0.0.1:4310/api/media/${media.id}/transcription`;
          const post = (action: string, body: unknown) =>
            app.request(`${base}/${action}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: typeof body === "string" ? body : JSON.stringify(body),
            });
          const text = async (query = "") =>
            await (await app.request(`${base}/export/txt${query}`)).text();
          yield* transcriptions.enqueue(media.id);
          const worker = yield* transcriptions.start();
          yield* Effect.promise(async () => {
            await expect
              .poll(async () => (await Effect.runPromise(transcriptions.get(media.id)))?.status)
              .toBe("completed");
            const edited = await post("edit", {
              revision: 1,
              firstWord: 2,
              wordCount: 1,
              text: "Kubernetes",
            });
            expect(edited.status).toBe(200);
            expect(Schema.decodeUnknownSync(TranscriptionJob)(await edited.json()).revision).toBe(
              2,
            );
            expect(await text()).toBe("We use Kubernetes daily.");

            const stale = await post("edit", {
              revision: 1,
              firstWord: 0,
              wordCount: 1,
              text: "I",
            });
            expect(stale.status).toBe(409);
            expect(await stale.json()).toEqual({
              code: "editConflict",
              error:
                "The transcript changed since it was loaded. Reload it and make the change again.",
            });
            const edit = (replacement: string) =>
              post("edit", { revision: 2, firstWord: 0, wordCount: 1, text: replacement });
            expect((await post("edit", "{")).status).toBe(400);
            expect((await edit("x".repeat(1025))).status).toBe(400);
            expect((await edit("x ".repeat(40000))).status).toBe(413);
            expect(
              (await post("replace", { revision: 2, find: " ", replacement: "x" })).status,
            ).toBe(400);

            const replaced = await post("replace", {
              revision: 2,
              find: "daily",
              replacement: "every day",
            });
            expect(replaced.status).toBe(200);
            expect(await text()).toBe("We use Kubernetes every day.");
            const changes = await app.request(`${base}/changes?limit=1`);
            expect(changes.headers.get("cache-control")).toBe("no-store");
            expect(await changes.json()).toMatchObject({
              total: 2,
              changes: [
                {
                  revision: 3,
                  kind: "replace",
                  source: "app",
                  before: "daily.",
                  after: "every day.",
                },
              ],
            });
            expect((await app.request(`${base}/changes?limit=0`)).status).toBe(400);
            expect((await app.request(`${base}/changes?offset=x`)).status).toBe(400);
            expect(await (await app.request(`${base}/changes/3`)).json()).toMatchObject({
              places: [{ before: "daily.", after: "every day." }],
            });
            expect((await app.request(`${base}/changes/0`)).status).toBe(400);
            expect((await app.request(`${base}/changes/9`)).status).toBe(404);

            expect((await post("restore", { revision: 3, target: 1 })).status).toBe(200);
            expect(await text()).toBe("We use kubernetis daily.");
            expect((await post("restore", { revision: 1, target: 1 })).status).toBe(409);
            expect((await post("undo", { revision: 4, change: 4 })).status).toBe(200);
            expect(await text()).toBe("We use Kubernetes every day.");
            expect((await post("undo", { revision: 5, change: 9 })).status).toBe(404);
          });
          yield* Fiber.interrupt(worker);
        }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

it("imports with transcription only after its prerequisites pass and queues both together", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-import-transcription-http-"));
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const database = yield* openDatabase(join(directory, "app.sqlite"));
          const config = { dataDirectory: directory };
          const tools = createMediaTools(config);
          let ready = false;
          const transcriptions = createTranscriptions(database, config, tools, {
            check: () =>
              ready
                ? Effect.void
                : Effect.fail(
                    new MediaError("unavailable", "Install the transcription model first."),
                  ),
            transcribe: () => Effect.never,
          });
          const app = createApp(database, config, undefined, { tools, transcriptions });
          const audio = readFileSync(new URL("../../../fixtures/tone.wav", import.meta.url));
          const base = "http://127.0.0.1:4310/api/media";
          const upload = (query: string) =>
            app.request(`${base}${query}`, {
              method: "POST",
              headers: { "x-file-name": "recording.wav" },
              body: new Uint8Array(audio),
            });
          const transcription = async (id: string): Promise<unknown> =>
            (await app.request(`${base}/${id}/transcription`)).json();
          const libraryItems = async () =>
            Schema.decodeUnknownSync(LibraryList)(await (await app.request(base)).json()).items;
          yield* Effect.promise(async () => {
            const plain = Schema.decodeUnknownSync(MediaItem)(await (await upload("")).json());
            expect(await transcription(plain.id)).toBeNull();
            expect((await upload("?transcribe=yes")).status).toBe(400);
            const blocked = await upload("?transcribe=true");
            expect(blocked.status).toBe(503);
            expect(await blocked.json()).toEqual({
              error: "Install the transcription model first.",
            });
            ready = true;
            database.$client.exec(
              "CREATE TRIGGER reject_import_transcription BEFORE INSERT ON transcription_jobs BEGIN SELECT RAISE(ABORT, 'Cannot queue transcription'); END;",
            );
            expect((await upload("?transcribe=true")).status).toBe(500);
            database.$client.exec("DROP TRIGGER reject_import_transcription");
            expect((await libraryItems()).map(({ id }) => id)).toEqual([plain.id]);
            expect(await readdir(join(directory, "media"))).toEqual([`${plain.id}.wav`]);
            const accepted = await upload("?transcribe=true");
            expect(accepted.status).toBe(201);
            const item = Schema.decodeUnknownSync(MediaItem)(await accepted.json());
            expect(
              Schema.decodeUnknownSync(TranscriptionJob)(await transcription(item.id)),
            ).toMatchObject({ mediaId: item.id, status: "queued" });
            expect((await libraryItems()).find(({ id }) => id === item.id)?.transcription).toBe(
              "active",
            );
          });
        }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

it("assigns, merges and names speakers over HTTP and labels the exports", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-transcript-speakers-http-"));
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
                language: null,
                words: [
                  ...timedWords(0, 900, "How are you?").map((word) => ({ ...word, speaker: 1 })),
                  ...timedWords(1000, 1900, "Fine, thanks.").map((word) => ({
                    ...word,
                    speaker: 2,
                  })),
                ],
              }),
          });
          const app = createApp(database, config, undefined, { tools, transcriptions });
          const base = `http://127.0.0.1:4310/api/media/${media.id}/transcription`;
          const post = (action: string, body: unknown) =>
            app.request(`${base}/${action}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            });
          const text = async (query = "") =>
            await (await app.request(`${base}/export/txt${query}`)).text();
          yield* transcriptions.enqueue(media.id);
          const worker = yield* transcriptions.start();
          yield* Effect.promise(async () => {
            await expect
              .poll(async () => (await Effect.runPromise(transcriptions.get(media.id)))?.status)
              .toBe("completed");
            expect(await text()).toBe("Speaker 1: How are you?\n\nSpeaker 2: Fine, thanks.");
            expect(await text("?labels=pl")).toBe(
              "Mówca 1: How are you?\n\nMówca 2: Fine, thanks.",
            );
            expect((await app.request(`${base}/export/txt?labels=xx`)).status).toBe(400);

            const renamed = await post("speakers/rename", { speaker: 1, name: "Ann" });
            expect(renamed.status).toBe(200);
            expect(Schema.decodeUnknownSync(TranscriptionJob)(await renamed.json()).revision).toBe(
              1,
            );
            expect(await text()).toBe("Ann: How are you?\n\nSpeaker 2: Fine, thanks.");
            expect(
              (await post("speakers/rename", { speaker: 1, name: "x".repeat(81) })).status,
            ).toBe(400);
            expect((await post("speakers/rename", { speaker: 0, name: "Zero" })).status).toBe(400);
            for (const name of ["Ann\n\nBob", "Ann\r\nBob", "Ann Bob", "Ann\tBob"])
              expect((await post("speakers/rename", { speaker: 1, name })).status).toBe(400);

            const assigned = await post("speakers/assign", {
              revision: 1,
              firstWord: 3,
              wordCount: 1,
              speaker: 3,
            });
            expect(assigned.status).toBe(200);
            expect(await text()).toBe(
              "Ann: How are you?\n\nSpeaker 3: Fine,\n\nSpeaker 2: thanks.",
            );
            expect(
              (
                await post("speakers/assign", {
                  revision: 1,
                  firstWord: 0,
                  wordCount: 1,
                  speaker: 2,
                })
              ).status,
            ).toBe(409);
            expect(
              (
                await post("speakers/assign", {
                  revision: 2,
                  firstWord: 0,
                  wordCount: 0,
                  speaker: 2,
                })
              ).status,
            ).toBe(400);

            const merged = await post("speakers/merge", { revision: 2, speaker: 3, into: 2 });
            expect(merged.status).toBe(200);
            expect(await text()).toBe("Ann: How are you?\n\nSpeaker 2: Fine, thanks.");
            expect(
              (await post("speakers/merge", { revision: 3, speaker: 2, into: 2 })).status,
            ).toBe(400);
            expect(await (await app.request(`${base}/changes`)).json()).toMatchObject({
              total: 2,
              changes: [
                { revision: 3, kind: "speaker" },
                { revision: 2, kind: "speaker" },
              ],
            });

            const replaceFine = (speakers: readonly number[]) =>
              post("replace", { revision: 3, find: "fine", replacement: "Great", speakers });
            const untouched = await replaceFine([1]);
            expect(untouched.status).toBe(200);
            expect(
              Schema.decodeUnknownSync(TranscriptionJob)(await untouched.json()).revision,
            ).toBe(3);
            expect((await replaceFine([2, 3])).status).toBe(400);
            expect((await replaceFine([])).status).toBe(400);
            expect((await replaceFine([1, 2])).status).toBe(200);
            expect(await text()).toBe("Ann: How are you?\n\nSpeaker 2: Great, thanks.");
          });
          yield* Fiber.interrupt(worker);
        }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

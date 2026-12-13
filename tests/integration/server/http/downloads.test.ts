import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Fiber, Schema } from "effect";
import { expect, it } from "vitest";
import { DownloadJob, DownloadJobList } from "../../../../src/shared/contracts/downloads.ts";
import { openDatabase } from "../../../../src/server/db/database.ts";
import { createDownloads } from "../../../../src/server/downloads/jobs.ts";
import { createMediaTools } from "../../../../src/server/media-tools/tools.ts";
import { createApp } from "../../../../src/server/http/app.ts";
import { createTranscriptions } from "../../../../src/server/transcriptions/jobs.ts";
import { MediaError } from "../../../../src/server/media/error.ts";

const base = "http://127.0.0.1:4310/api/downloads";
const url = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
const oneJob = (body: unknown) => Schema.decodeUnknownSync(Schema.Tuple([DownloadJob]))(body)[0];
const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

it("checks transcription prerequisites before accepting or upgrading a combined request", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-download-transcription-http-"));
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
          const downloads = createDownloads(database, config, tools, {
            preview: (value) =>
              Effect.succeed({ url: value, title: "A source", durationSeconds: 2 }),
            download: () => Effect.never,
          });
          const app = createApp(database, config, undefined, { tools, downloads, transcriptions });
          yield* Effect.promise(async () => {
            const blocked = await app.request(base, json({ links: [{ url }], transcribe: true }));
            expect(blocked.status).toBe(503);
            expect(await blocked.json()).toEqual({
              error: "Install the transcription model first.",
            });
            expect(await Effect.runPromise(downloads.list())).toEqual([]);
            expect(
              (await app.request(base, json({ links: [{ url }], transcribe: "true" }))).status,
            ).toBe(400);
            const plain = oneJob(
              await (await app.request(base, json({ links: [{ url }] }))).json(),
            );
            expect(plain.transcribe).toBe(false);
            expect(
              (await app.request(base, json({ links: [{ url }], transcribe: true }))).status,
            ).toBe(503);
            expect((await Effect.runPromise(downloads.get(plain.id))).transcribe).toBe(false);
            ready = true;
            const accepted = await app.request(base, json({ links: [{ url }], transcribe: true }));
            expect(accepted.status).toBe(202);
            expect(oneJob(await accepted.json())).toMatchObject({
              id: plain.id,
              transcribe: true,
            });
          });
        }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

it("validates HTTP input, queues independently of its request and exposes cancellation and retry", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-download-http-"));
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const database = yield* openDatabase(join(directory, "app.sqlite"));
          const config = { dataDirectory: directory };
          const tools = createMediaTools(config);
          const downloads = createDownloads(database, config, tools, {
            preview: (value) =>
              Effect.succeed({ url: value, title: "A public recording", durationSeconds: null }),
            download: () => Effect.never,
          });
          const app = createApp(database, config, undefined, { tools, downloads });
          const worker = yield* downloads.start();
          yield* Effect.promise(async () => {
            expect((await app.request(`${base}/preview`, json({ url }))).status).toBe(200);
            expect((await app.request(base, json({}))).status).toBe(400);
            expect((await app.request(base, { method: "POST", body: "{" })).status).toBe(400);
            expect(
              (await app.request(base, json({ links: [{ url: "https://example.com/video" }] })))
                .status,
            ).toBe(400);
            expect(
              (await app.request(base, json({ links: [{ url: "x".repeat(1_100_000) }] }))).status,
            ).toBe(413);
            expect(
              (
                await app.request(base, {
                  ...json({ links: [{ url }] }),
                  headers: { origin: "https://foreign.example" },
                })
              ).status,
            ).toBe(403);
            const response = await app.request(base, json({ links: [{ url }] }));
            expect(response.status).toBe(202);
            const job = oneJob(await response.json());
            expect(job.preset).toBe("video-1080p");
            await expect
              .poll(async () => (await Effect.runPromise(downloads.get(job.id))).status)
              .toBe("running");
            const list = await app.request(base);
            expect(list.headers.get("cache-control")).toBe("no-store");
            expect(
              Schema.decodeUnknownSync(DownloadJobList)(await list.json()).map((item) => item.id),
            ).toEqual([job.id]);
            const secondUrl = "https://youtu.be/bbbbbbbbbbb";
            for (const invalid of [
              "https://example.com/video",
              "",
              `${url}&t=${"1".repeat(2048)}`,
            ]) {
              const rejected = await app.request(
                base,
                json({ links: [{ url: secondUrl }, { url: invalid }] }),
              );
              expect(rejected.status).toBe(400);
              expect(await rejected.json()).toMatchObject({
                code: "linkRejected",
                error: expect.stringMatching(/^Link 2: /u),
              });
            }
            expect(await Effect.runPromise(downloads.list())).toHaveLength(1);
            expect((await app.request(base, json({ links: [] }))).status).toBe(400);
            const batch = Schema.decodeUnknownSync(DownloadJobList)(
              await (
                await app.request(base, json({ links: [{ url: secondUrl }, { url }] }))
              ).json(),
            );
            expect(batch.map((item) => item.url)).toEqual([
              "https://www.youtube.com/watch?v=bbbbbbbbbbb",
              url,
            ]);
            expect(batch[1]?.id).toBe(job.id);
            expect(
              (await app.request(base, json({ links: [{ url, preset: "video-2160p" }] }))).status,
            ).toBe(400);
            expect((await app.request(base, json({ links: [{ url, preset: 720 }] }))).status).toBe(
              400,
            );
            const audio = oneJob(
              await (await app.request(base, json({ links: [{ url, preset: "audio" }] }))).json(),
            );
            const smaller = oneJob(
              await (
                await app.request(base, json({ links: [{ url, preset: "video-720p" }] }))
              ).json(),
            );
            expect(audio).toMatchObject({ preset: "audio" });
            expect(smaller).toMatchObject({ preset: "video-720p" });
            expect(new Set([job.id, audio.id, smaller.id]).size).toBe(3);
            const xResponse = await app.request(
              base,
              json({
                links: [{ url: "https://twitter.com/example/status/123?s=20", preset: "audio" }],
              }),
            );
            expect(xResponse.status).toBe(202);
            const xJob = oneJob(await xResponse.json());
            expect(xJob).toMatchObject({
              url: "https://x.com/i/web/status/123",
              preset: "audio",
            });
            expect(
              (
                await app.request(
                  base,
                  json({ links: [{ url: "https://x.com/example/status/123/video/2" }] }),
                )
              ).status,
            ).toBe(400);
            const episode = oneJob(
              await (
                await app.request(
                  base,
                  json({
                    links: [
                      {
                        url: "https://podcasts.apple.com/us/podcast/a-show/id1?i=2",
                        preset: "video-720p",
                        title: "An episode",
                      },
                    ],
                  }),
                )
              ).json(),
            );
            expect(episode).toMatchObject({
              url: "https://podcasts.apple.com/podcast/id1?i=2",
              preset: "audio",
              title: "An episode",
            });
            const mixed = Schema.decodeUnknownSync(DownloadJobList)(
              await (
                await app.request(
                  base,
                  json({
                    links: [
                      { url: "https://youtu.be/ccccccccccc", preset: "audio" },
                      { url: "https://youtu.be/ddddddddddd" },
                    ],
                  }),
                )
              ).json(),
            );
            expect(mixed.map((item) => item.preset)).toEqual(["audio", "video-1080p"]);
            const largeBatch = Array.from({ length: 256 }, (_, index) => ({
              url: `https://www.youtube.com/watch?v=${String(index).padStart(11, "e")}`,
            }));
            const largeResponse = await app.request(base, json({ links: largeBatch }));
            expect(largeResponse.status).toBe(202);
            const largeJobs = Schema.decodeUnknownSync(DownloadJobList)(await largeResponse.json());
            expect(largeJobs.map(({ url: jobUrl }) => ({ url: jobUrl }))).toEqual(largeBatch);
            expect((await app.request(`${base}/${job.id}/cancel`, { method: "POST" })).status).toBe(
              200,
            );
            expect((await Effect.runPromise(downloads.get(job.id))).status).toBe("cancelled");
            expect((await app.request(`${base}/${job.id}/retry`, { method: "POST" })).status).toBe(
              202,
            );
            await app.request(`${base}/${job.id}/cancel`, { method: "POST" });
            const again = Schema.decodeUnknownSync(DownloadJobList)(
              await (await app.request(base, json({ links: [{ url }, { url }] }))).json(),
            );
            expect(again.map((item) => [item.id, item.status])).toEqual([
              [job.id, "queued"],
              [job.id, "queued"],
            ]);
            expect((await app.request(`${base}/invalid-id`)).status).toBe(404);
          });
          yield* Fiber.interrupt(worker);
        }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

it("removes settled downloads from the history over HTTP and refuses active ones", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-download-removal-http-"));
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const database = yield* openDatabase(join(directory, "app.sqlite"));
          const config = { dataDirectory: directory };
          const tools = createMediaTools(config);
          const downloads = createDownloads(database, config, tools, {
            preview: (value) =>
              Effect.succeed({ url: value, title: "A public recording", durationSeconds: null }),
            download: () => Effect.never,
          });
          const app = createApp(database, config, undefined, { tools, downloads });
          const remove = (path: string, headers: Record<string, string> = {}) =>
            app.request(`${base}${path}`, { method: "DELETE", headers });
          const queue = async (link: string) =>
            oneJob(await (await app.request(base, json({ links: [{ url: link }] }))).json());
          yield* Effect.promise(async () => {
            const first = await queue(url);
            const active = await remove(`/${first.id}`);
            expect(active.status).toBe(409);
            expect(await active.json()).toEqual({
              code: "downloadActive",
              error: "Cancel this download before removing it from the list.",
            });
            expect(
              (await remove(`/${first.id}`, { origin: "https://foreign.example" })).status,
            ).toBe(403);
            await app.request(`${base}/${first.id}/cancel`, { method: "POST" });
            const removed = await remove(`/${first.id}`);
            expect(removed.status).toBe(200);
            expect(Schema.decodeUnknownSync(DownloadJobList)(await removed.json())).toEqual([]);
            expect((await remove(`/${first.id}`)).status).toBe(404);
            expect((await remove("/invalid-id")).status).toBe(404);

            const cancelled = await queue("https://youtu.be/bbbbbbbbbbb");
            const waiting = await queue("https://youtu.be/ccccccccccc");
            await app.request(`${base}/${cancelled.id}/cancel`, { method: "POST" });
            const cleared = await remove("");
            expect(cleared.status).toBe(200);
            expect(
              Schema.decodeUnknownSync(DownloadJobList)(await cleared.json()).map((job) => job.id),
            ).toEqual([waiting.id]);
          });
        }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

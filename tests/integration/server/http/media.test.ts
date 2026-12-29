import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { LibraryList } from "../../../../src/shared/contracts/library.ts";
import { maxImportBytes, MediaItem } from "../../../../src/shared/contracts/media.ts";
import { openDatabase } from "../../../../src/server/db/database.ts";
import { createApp } from "../../../../src/server/http/app.ts";
import { createMediaTools, type MediaTools } from "../../../../src/server/media-tools/tools.ts";

const wave = readFileSync(new URL("../../../fixtures/tone.wav", import.meta.url));
const video = readFileSync(new URL("../../../fixtures/sample.webm", import.meta.url));
const base = "http://127.0.0.1:4310/api/media";

async function withApp(
  run: (app: ReturnType<typeof createApp>, directory: string) => Promise<void>,
  wrapTools: (tools: MediaTools) => MediaTools = (tools) => tools,
) {
  const directory = mkdtempSync(join(tmpdir(), "movo-media-http-"));
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const database = yield* openDatabase(join(directory, "app.sqlite"));
          const config = {
            dataDirectory: directory,
            ffprobePath: process.env.FFPROBE_PATH ?? "ffprobe",
          };
          const app = createApp(database, config, undefined, {
            tools: wrapTools(createMediaTools(config)),
          });
          yield* Effect.promise(() => run(app, directory));
        }),
      ),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function importWave(app: ReturnType<typeof createApp>) {
  const response = await app.request(base, {
    method: "POST",
    headers: { "x-file-name": encodeURIComponent("Próbka nagrania.wav") },
    body: new Uint8Array(wave),
  });
  expect(response.status).toBe(201);
  return Schema.decodeUnknownSync(MediaItem)(await response.json());
}

describe("media HTTP interface", () => {
  it("renames and deletes a saved recording through the HTTP interface", async () => {
    await withApp(async (app) => {
      const item = await importWave(app);
      const url = `${base}/${item.id}`;
      const renamed = await app.request(url, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "  Nowy tytuł 🎙️  " }),
      });
      expect(renamed.status).toBe(200);
      expect(await renamed.json()).toEqual({ ...item, title: "Nowy tytuł 🎙️" });
      expect(await (await app.request(base)).json()).toEqual({
        items: [{ ...item, title: "Nowy tytuł 🎙️", transcription: "none" }],
        transcribing: false,
      });
      for (const method of ["PATCH", "DELETE"]) {
        const forbidden = await app.request(url, {
          method,
          headers: { origin: "https://foreign.example" },
          body: method === "PATCH" ? "{}" : null,
        });
        expect(forbidden.status).toBe(403);
      }
      const removed = await app.request(url, { method: "DELETE" });
      expect(removed.status).toBe(200);
      expect(await removed.json()).toEqual({ ...item, title: "Nowy tytuł 🎙️" });
      expect(await (await app.request(base)).json()).toEqual({ items: [], transcribing: false });
      for (const suffix of ["", "/file", "/transcription", "/transcription/export/txt"]) {
        expect((await app.request(`${url}${suffix}`)).status).toBe(404);
      }
      expect((await app.request(url, { method: "DELETE" })).status).toBe(404);
    });
  });

  it("lists pinned recordings first in browsing order but not in search results", async () => {
    await withApp(async (app) => {
      const older = await importWave(app);
      const newer = await importWave(app);
      const listedIds = async (query: string) =>
        Schema.decodeUnknownSync(LibraryList)(
          await (await app.request(`${base}${query}`)).json(),
        ).items.map((item) => item.id);
      const pin = (id: string, method: "PUT" | "DELETE") =>
        app.request(`${base}/${id}/pin`, { method });

      const pinned = await pin(older.id, "PUT");
      expect(pinned.status).toBe(200);
      const { pinnedAt } = Schema.decodeUnknownSync(MediaItem)(await pinned.json());
      expect(pinnedAt).toBeGreaterThan(0);
      expect(
        Schema.decodeUnknownSync(MediaItem)(await (await pin(older.id, "PUT")).json()).pinnedAt,
      ).toBe(pinnedAt);
      expect(await listedIds("")).toEqual([older.id, newer.id]);
      expect(await listedIds("?sort=oldest")).toEqual([older.id, newer.id]);
      expect(await listedIds("?sort=title")).toEqual([older.id, newer.id]);
      expect(await listedIds("?q=PROBKA")).toEqual([newer.id, older.id]);
      expect(await listedIds("?q=PROBKA&sort=newest")).toEqual([newer.id, older.id]);

      const unpinned = await pin(older.id, "DELETE");
      expect(await unpinned.json()).toEqual({ ...older, pinnedAt: null });
      expect(await listedIds("")).toEqual([newer.id, older.id]);
      expect((await pin("8f7f2c1e-5a43-4c1b-9b8e-3a2d1c0b9a87", "PUT")).status).toBe(404);
    });
  });

  it("searches and filters the library through validated query parameters", async () => {
    await withApp(async (app) => {
      const item = await importWave(app);
      const found = await app.request(`${base}?q=PROBKA&kind=audio&transcript=missing&sort=title`);
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual({
        items: [
          {
            ...item,
            transcription: "none",
            match: {
              title: [{ start: 0, end: 6 }],
              passages: [],
              passageCount: 0,
              everyWordPassageCount: 0,
            },
          },
        ],
        transcribing: false,
      });
      expect(await (await app.request(`${base}?kind=video`)).json()).toEqual({
        items: [],
        transcribing: false,
      });
      for (const query of [
        "kind=image",
        "transcript=yes",
        "sort=size",
        "kind=audio&kind=video",
        `q=${"a".repeat(201)}`,
      ]) {
        const rejected = await app.request(`${base}?${query}`);
        expect(rejected.status).toBe(400);
        expect(await rejected.json()).toEqual({
          error:
            "Use a search of up to 200 characters and supported library filters, with up to 20 tags.",
        });
      }
    });
  });

  it("rejects malformed, invalid and oversized title requests without changing media", async () => {
    await withApp(async (app) => {
      const item = await importWave(app);
      for (const body of [
        "{",
        "null",
        "{}",
        '{"title":42}',
        ...["", " ", "bad\nname", "a".repeat(513)].map((title) => JSON.stringify({ title })),
      ]) {
        const response = await app.request(`${base}/${item.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body,
        });
        expect(response.status).toBe(400);
      }
      const large = await app.request(`${base}/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ title: "a".repeat(4096) }),
      });
      expect(large.status).toBe(413);
      expect(await (await app.request(`${base}/${item.id}`)).json()).toEqual(item);
      for (const id of ["invalid", "00000000-0000-4000-8000-000000000000"]) {
        expect((await app.request(`${base}/${id}`, { method: "DELETE" })).status).toBe(404);
        expect(
          (
            await app.request(`${base}/${id}`, {
              method: "PATCH",
              body: JSON.stringify({ title: "Valid" }),
            })
          ).status,
        ).toBe(404);
      }
    });
  });

  it("imports audio using its real format and lists saved metadata", async () => {
    await withApp(async (app) => {
      const imported = await importWave(app);
      expect(imported).toMatchObject({
        title: "Próbka nagrania",
        kind: "audio",
        durationSeconds: 2,
        byteSize: wave.length,
      });
      const list = await app.request(base);
      expect(Schema.decodeUnknownSync(LibraryList)(await list.json())).toEqual({
        items: [{ ...imported, transcription: "none" }],
        transcribing: false,
      });
      const detail = await app.request(`${base}/${imported.id}`);
      expect(await detail.json()).toEqual(imported);
    });
  });

  it("identifies video regardless of the claimed HTTP content type", async () => {
    await withApp(async (app) => {
      const response = await app.request(base, {
        method: "POST",
        headers: { "x-file-name": "sample.webm", "content-type": "text/html" },
        body: new Uint8Array(video),
      });
      expect(response.status).toBe(201);
      const imported = Schema.decodeUnknownSync(MediaItem)(await response.json());
      expect(imported).toMatchObject({
        kind: "video",
        contentType: "video/webm",
        byteSize: video.length,
      });
      expect(imported.durationSeconds).toBeGreaterThanOrEqual(2);
    });
  });

  it("serves the saved bytes and supports HEAD, bounded and suffix ranges", async () => {
    await withApp(async (app) => {
      const imported = await importWave(app);
      const url = `${base}/${imported.id}/file`;
      const head = await app.request(url, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("content-length")).toBe(String(wave.length));
      expect(head.headers.get("accept-ranges")).toBe("bytes");
      expect(await head.text()).toBe("");
      const full = await app.request(url);
      expect(full.headers.get("content-type")).toBe("audio/wav");
      expect(full.headers.get("x-content-type-options")).toBe("nosniff");
      expect(Buffer.from(await full.arrayBuffer())).toEqual(wave);
      const range = await app.request(url, { headers: { range: "bytes=10-29" } });
      expect(range.status).toBe(206);
      expect(range.headers.get("content-range")).toBe(`bytes 10-29/${wave.length}`);
      expect(range.headers.get("content-length")).toBe("20");
      expect(Buffer.from(await range.arrayBuffer())).toEqual(wave.subarray(10, 30));
      const suffix = await app.request(url, { headers: { range: "bytes=-16" } });
      expect(suffix.status).toBe(206);
      expect(Buffer.from(await suffix.arrayBuffer())).toEqual(wave.subarray(-16));
      const unsatisfiable = await app.request(url, { headers: { range: `bytes=${wave.length}-` } });
      expect(unsatisfiable.status).toBe(416);
      expect(unsatisfiable.headers.get("content-range")).toBe(`bytes */${wave.length}`);
      expect(await unsatisfiable.text()).toBe("");
    });
  });

  it("returns JSON 404 for missing media", async () => {
    await withApp(async (app) => {
      for (const id of ["not-an-id", "00000000-0000-4000-8000-000000000000"]) {
        for (const url of [`${base}/${id}`, `${base}/${id}/file`]) {
          const response = await app.request(url);
          expect(response.status).toBe(404);
          expect(await response.json()).toEqual({
            code: "mediaMissing",
            error: "Media not found.",
          });
        }
      }
    });
  });

  it("rejects invalid import names and sizes", async () => {
    await withApp(async (app) => {
      for (const { headers, status } of [
        { headers: { "x-file-name": "../outside.wav" }, status: 400 },
        { headers: { "x-file-name": "%invalid" }, status: 400 },
        { headers: { "x-file-name": "recording.wav", "content-length": "0" }, status: 400 },
        {
          headers: {
            "x-file-name": "recording.wav",
            "content-length": String(maxImportBytes + 1),
          },
          status: 413,
        },
      ]) {
        const response = await app.request(base, {
          method: "POST",
          headers: new Headers(headers),
          body: new Uint8Array(wave),
        });
        expect({ headers, status: response.status }).toEqual({ headers, status });
      }
      expect(await (await app.request(base)).json()).toEqual({ items: [], transcribing: false });
    });
  });

  it("rejects unsupported data and cross-origin writes", async () => {
    await withApp(async (app) => {
      const unsupported = await app.request(base, {
        method: "POST",
        headers: { "x-file-name": "fake.wav" },
        body: "not media",
      });
      expect(unsupported.status).toBe(415);
      const forbidden = await app.request(base, {
        method: "POST",
        headers: { "x-file-name": "recording.wav", origin: "https://untrusted.example" },
        body: new Uint8Array(wave),
      });
      expect(forbidden.status).toBe(403);
      expect(await (await app.request(base)).json()).toEqual({ items: [], transcribing: false });
    });
  });

  it.each([
    { source: "a caller", reason: new DOMException("Aborted", "AbortError") },
    { source: "a closed connection", reason: "Error: aborted" },
  ])("discards an import cancelled by $source before it is saved", async ({ reason }) => {
    const controller = new AbortController();
    let toolResolved = false;
    const cancelWhenProbeStarts = () => {
      if (toolResolved) queueMicrotask(() => controller.abort(reason));
    };
    subscribe("child_process", cancelWhenProbeStarts);
    await withApp(
      async (app, directory) => {
        const tagsUrl = new URL("tags", base).href;
        const created = await app.request(tagsUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "Cancelled import" }),
        });
        expect(created.status).toBe(201);
        const tag = await created.json();
        const upload = await app.request(`${base}?tags=${tag.id}`, {
          method: "POST",
          headers: { "x-file-name": "cancelled.wav" },
          body: new Uint8Array(wave),
          signal: controller.signal,
        });
        expect(controller.signal.aborted).toBe(true);
        expect(upload.status).toBe(499);
        expect(await (await app.request(tagsUrl)).json()).toEqual([{ ...tag, recordingCount: 0 }]);
        expect(await (await app.request(base)).json()).toEqual({ items: [], transcribing: false });
        expect(readdirSync(join(directory, "media"))).toEqual([]);
      },
      (tools) => ({
        ...tools,
        resolve: (name) =>
          tools.resolve(name).pipe(
            Effect.tap(() =>
              Effect.sync(() => {
                toolResolved = true;
              }),
            ),
          ),
      }),
    ).finally(() => unsubscribe("child_process", cancelWhenProbeStarts));
  });
});

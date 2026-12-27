import { randomUUID } from "node:crypto";
import { access, chmod, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { acquireDataDirectory } from "../../../src/server/instance.ts";
import { openDatabase } from "../../../src/server/db/database.ts";
import { mediaItems } from "../../../src/server/media/media.schema.ts";
import { backend, backendDirectory, freePort } from "../../helpers/backend.ts";

it("holds ownership until scope exit and allows independent data directories", async () => {
  const directory = await backendDirectory("movo-instance-scope-");
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* acquireDataDirectory(directory);
        const duplicate = yield* Effect.result(Effect.scoped(acquireDataDirectory(directory)));
        expect(duplicate).toMatchObject({ _tag: "Failure" });
        yield* Effect.scoped(acquireDataDirectory(join(directory, "independent")));
      }),
    ),
  );
  await expect(
    Effect.runPromise(Effect.scoped(acquireDataDirectory(directory))),
  ).resolves.toBeDefined();
});

it("keeps the data directory, which holds API keys, private to the user on Unix", async () => {
  const directory = await backendDirectory("movo-instance-mode-");
  await chmod(directory, 0o755);
  const created = join(directory, "created");
  await Effect.runPromise(Effect.scoped(acquireDataDirectory(directory)));
  await Effect.runPromise(Effect.scoped(acquireDataDirectory(created)));
  const modes = [(await stat(directory)).mode & 0o777, (await stat(created)).mode & 0o777];
  const unixModes = process.platform === "win32" ? modes : [0o700, 0o700];
  expect(modes).toEqual(unixModes);
});

it("preserves storage errors and releases a failed lock connection for repair", async () => {
  const directory = await backendDirectory("movo-instance-invalid-");
  const path = join(directory, "instance.sqlite");
  await writeFile(path, "not a SQLite database");
  await expect(
    Effect.runPromise(Effect.scoped(acquireDataDirectory(directory))),
  ).rejects.toMatchObject({ code: "SQLITE_NOTADB" });
  await rm(path);
  await expect(
    Effect.runPromise(Effect.scoped(acquireDataDirectory(directory))),
  ).resolves.toBeDefined();
});

it("announces the desktop listener and releases the library when its owner disconnects", async () => {
  const directory = await backendDirectory("movo-desktop-");
  const port = await freePort();
  const instance = backend(directory, port, { desktop: true });
  await instance.ready;
  const response = await fetch(`http://127.0.0.1:${port}/api/health`);
  expect(await response.json()).toEqual({ status: "ok" });
  instance.child.stdin.end();
  expect(await instance.finished).toMatchObject({ code: 0 });
  await Effect.runPromise(Effect.scoped(acquireDataDirectory(directory)));
});

it("recovers interrupted deletions before serving media and cleans up committed deletions", async () => {
  const directory = await backendDirectory("movo-deletion-recovery-");
  const audio = await readFile(new URL("../../fixtures/tone.wav", import.meta.url));
  const id = randomUUID();
  const originalName = "recording.wav";
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const database = yield* openDatabase(join(directory, "app.sqlite"));
        database
          .insert(mediaItems)
          .values({
            id,
            title: "Pending deletion",
            originalName,
            kind: "audio",
            contentType: "audio/wav",
            byteSize: audio.length,
            durationSeconds: 2,
            importedAt: Date.now(),
            sourceUrl: null,
          })
          .run();
      }),
    ),
  );
  await mkdir(join(directory, "media"));
  const pending = join(directory, "media", `${id}.wav.deleting`);
  const committed = join(directory, "media", `${randomUUID()}.wav.deleting`);
  const original = join(directory, originalName);
  await writeFile(pending, audio);
  await writeFile(committed, audio);
  await writeFile(original, audio);
  const port = await freePort();
  const instance = backend(directory, port);
  await instance.ready;
  const response = await fetch(`http://127.0.0.1:${port}/api/media/${id}/file`);
  expect(response.status).toBe(200);
  expect(Buffer.from(await response.arrayBuffer())).toEqual(audio);
  await expect(access(pending)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(access(committed)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(original)).toEqual(audio);
});

it("removes the partial copy of an import interrupted by a crash on the next start", async () => {
  const directory = await backendDirectory("movo-import-recovery-");
  const media = join(directory, "media");
  await mkdir(media);
  await writeFile(join(media, "notes.part"), "unrelated file");
  const port = await freePort();
  const first = backend(directory, port);
  await first.ready;
  const upload = request(`http://127.0.0.1:${port}/api/media`, {
    method: "POST",
    headers: { "X-File-Name": "recording.wav", "Content-Length": 1_000_000 },
  });
  upload.on("error", () => undefined);
  upload.write(Buffer.alloc(100_000));
  await expect.poll(async () => (await readdir(media)).length).toBe(2);
  first.child.kill("SIGKILL");
  await first.finished;
  upload.destroy();
  expect(await readdir(media)).toHaveLength(2);
  const restarted = backend(directory, await freePort());
  await restarted.ready;
  expect(await readdir(media)).toEqual(["notes.part"]);
});

it("rejects a second backend for the same data directory and releases ownership after a crash", async () => {
  const directory = await backendDirectory("movo-instance-");
  const firstPort = await freePort();
  const first = backend(directory, firstPort);
  await first.ready;
  const second = backend(directory, await freePort(), { desktop: true });
  await expect(second.ready).rejects.toThrow("MOVO_STARTUP_ERROR libraryBusy\n");
  const result = await second.finished;
  expect(result.code).not.toBe(0);
  expect(result.output).toContain("Another Movo backend is already using this data directory");
  const conflict = backend(join(directory, "independent"), firstPort, { desktop: true });
  await expect(conflict.ready).rejects.toThrow("MOVO_STARTUP_ERROR portBusy\n");
  expect((await conflict.finished).code).not.toBe(0);
  first.child.kill("SIGKILL");
  await first.finished;
  const port = await freePort();
  const restarted = backend(directory, port);
  await restarted.ready;
  expect((await fetch(`http://127.0.0.1:${port}/api/health`)).status).toBe(200);
});

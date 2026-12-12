import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { Schema } from "effect";
import { expect, it, onTestFinished } from "vitest";
import { huggingFaceCacheDirectory, modelCachePath } from "../../src/server/models/cache.ts";
import { transcriptionModel } from "../../src/server/models/catalog.ts";
import { MediaItem } from "../../src/shared/contracts/media.ts";
import { TranscriptionJob } from "../../src/shared/contracts/transcriptions.ts";
import { backend, freePort } from "../helpers/backend.ts";

it("interrupts a live transcription when the desktop pipe closes and can retry after restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-desktop-transcription-"));
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/api/media`;
  let current: ReturnType<typeof backend> | undefined;
  onTestFinished(async () => {
    if (current?.child.exitCode === null) current.child.kill();
    await current?.finished;
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });
  const start = async () => {
    current = backend(directory, port, {
      desktop: true,
      bundle: resolve(process.env.MOVO_TEST_RUNTIME ?? "dist/desktop"),
      systemTools: true,
    });
    await Promise.race([
      current.ready,
      current.finished.then(({ output }) => {
        throw new Error(output);
      }),
    ]);
    return current;
  };
  const file = transcriptionModel.files.transcription;
  const cached = modelCachePath(join(directory, "hf-cache"), file);
  await mkdir(dirname(cached), { recursive: true });
  await copyFile(modelCachePath(huggingFaceCacheDirectory(), file), cached);
  const first = await start();
  const audio = await readFile(new URL("../fixtures/speech.wav", import.meta.url));
  const response = await fetch(url + "?transcribe=true", {
    method: "POST",
    headers: { "x-file-name": "speech.wav" },
    body: audio,
  });
  expect(response.status).toBe(201);
  const item = Schema.decodeUnknownSync(MediaItem)(await response.json());
  const jobUrl = `${url}/${item.id}/transcription`;
  const job = async () =>
    Schema.decodeUnknownSync(TranscriptionJob)(await (await fetch(jobUrl)).json());
  await expect
    .poll(async () => (await job()).phase, { interval: 25, timeout: 60000 })
    .toMatch(/^(loading|transcribing)$/);
  first.child.stdin.end();
  const exit = await first.finished;
  expect(exit).toMatchObject({ code: 0 });
  expect(exit.output).not.toContain("MOVO_NOTIFICATION");
  const second = await start();
  const notices: string[] = [];
  const lines = createInterface({ input: second.child.stdout });
  lines.on("line", (line) => {
    if (line.startsWith("MOVO_NOTIFICATION ")) notices.push(line);
  });
  expect(await job()).toMatchObject({ status: "interrupted", transcript: null });
  expect(Buffer.from(await (await fetch(`${url}/${item.id}/file`)).arrayBuffer())).toEqual(audio);
  expect((await fetch(jobUrl + "/retry", { method: "POST" })).status).toBe(202);
  await expect.poll(() => notices.length, { timeout: 120000 }).toBe(1);
  expect(await job()).toMatchObject({ status: "completed" });
  second.child.stdin.end();
  const result = await second.finished;
  expect(result).toMatchObject({ code: 0 });
  expect(notices).toHaveLength(1);
  expect(JSON.parse(notices[0]?.slice("MOVO_NOTIFICATION ".length) ?? "")).toMatchObject({
    status: "completed",
    target: "library",
    mediaId: item.id,
  });
});

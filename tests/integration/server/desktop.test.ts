import { randomUUID } from "node:crypto";
import { copyFile, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Schema } from "effect";
import { expect, it, onTestFinished } from "vitest";
import { MediaItem } from "../../../src/shared/contracts/media.ts";
import { Tag } from "../../../src/shared/contracts/tags.ts";
import { backend, backendDirectory, freePort } from "../../helpers/backend.ts";

it("preserves Unicode line separators in native filenames across split UTF-8 writes", async () => {
  const directory = await backendDirectory("movo-desktop-unicode-");
  const port = await freePort();
  const instance = backend(directory, port, { desktop: true });
  await instance.ready;
  const name = "Próba\u2028a\u2029b.wav";
  const path = join(directory, name);
  await copyFile(new URL("../../fixtures/tone.wav", import.meta.url), path);
  const token = randomUUID();
  const command = Buffer.from(
    JSON.stringify({ type: "import", token, path, tagIds: [], transcribe: false }) + "\n",
  );
  const split = command.indexOf("\u2028") + 1;
  let reply = "";
  instance.child.stdout.on("data", (chunk: string) => {
    reply += chunk;
    if (reply.includes("\n")) instance.child.stdin.end();
  });
  instance.child.stdin.write(command.subarray(0, split));
  instance.child.stdin.write(command.subarray(split));
  expect(await instance.finished).toMatchObject({ code: 0 });
  expect(reply).toMatch(/^MOVO_REPLY /u);
  expect(JSON.parse(reply.slice("MOVO_REPLY ".length))).toMatchObject({
    token,
    result: { item: { originalName: name } },
  });
});

it("imports selected paths over the desktop pipe and keeps cancelled or invalid media out of the library", async () => {
  const directory = await backendDirectory("movo-desktop-import-");
  const port = await freePort();
  const instance = backend(directory, port, { desktop: true });
  await instance.ready;
  const lines = createInterface({ input: instance.child.stdout });
  onTestFinished(() => lines.close());
  const api = `http://127.0.0.1:${port}/api`;
  const fixture = new URL("../../fixtures/tone.wav", import.meta.url);
  const path = join(directory, "Próba 1.wav");
  await copyFile(fixture, path);
  const tag = Schema.decodeUnknownSync(Tag)(
    await (
      await fetch(api + "/tags", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Desktop" }),
      })
    ).json(),
  );
  const replies = lines[Symbol.asyncIterator]();
  const send = async (options: Record<string, unknown>, cancel = false) => {
    const token = randomUUID();
    const request = {
      type: "import",
      token,
      path,
      tagIds: [tag.id],
      transcribe: false,
      ...options,
    };
    instance.child.stdin.write(
      JSON.stringify(request) +
        "\n" +
        (cancel ? JSON.stringify({ type: "cancel", token }) + "\n" : ""),
    );
    const reply = await replies.next();
    if (reply.done || !reply.value.startsWith("MOVO_REPLY "))
      throw new Error("Missing desktop reply");
    const response = Schema.decodeUnknownSync(
      Schema.Struct({ token: Schema.String, result: Schema.Unknown }),
    )(JSON.parse(reply.value.slice("MOVO_REPLY ".length)));
    expect(response.token).toBe(token);
    return response.result;
  };
  await expect(send({ path: "relative.wav" })).resolves.toMatchObject({
    rejected: true,
    code: "absolutePath",
  });
  await expect(send({ tagIds: ["invalid"] })).resolves.toMatchObject({ rejected: false });
  await expect(send({ transcribe: true })).resolves.toMatchObject({ error: expect.any(String) });
  await expect(send({}, true)).resolves.toMatchObject({ error: "Import cancelled." });
  await expect(send({ type: "prepareCapture", transcribe: true })).resolves.toMatchObject({
    error: expect.any(String),
  });
  await expect(send({ type: "prepareCapture" })).resolves.toEqual({
    ffmpeg: expect.stringMatching(/ffmpeg(\.exe)?$/u),
  });
  await expect(
    send({ type: "prepareCapture", tagIds: [tag.id, randomUUID()] }),
  ).resolves.toMatchObject({ code: "tagMissing" });
  expect(await (await fetch(api + "/media")).json()).toMatchObject({ items: [] });
  const { item } = Schema.decodeUnknownSync(Schema.Struct({ item: MediaItem }))(await send({}));
  expect(item).toMatchObject({ originalName: "Próba 1.wav", tags: [{ id: tag.id }] });
  expect(await readdir(join(directory, "media"))).toHaveLength(1);
  expect(await readFile(path)).toEqual(await readFile(fixture));
  const stored = await fetch(`${api}/media/${item.id}/file`);
  expect(Buffer.from(await stored.arrayBuffer())).toEqual(await readFile(path));
  const lookup = { type: "file", mediaId: item.id };
  await expect(send(lookup)).resolves.toEqual({
    path: join(directory, "media", `${item.id}.wav`),
    name: item.originalName,
    size: item.byteSize,
  });
  await expect(send({ ...lookup, mediaId: path })).resolves.toMatchObject({
    code: "desktopRequest",
    error: "Invalid desktop request.",
  });
  await expect(send({ ...lookup, mediaId: randomUUID() })).resolves.toMatchObject({
    error: expect.any(String),
  });
  const removed = Schema.decodeUnknownSync(Tag)(
    await (
      await fetch(api + "/tags", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Removed while capturing" }),
      })
    ).json(),
  );
  expect((await fetch(`${api}/tags/${removed.id}`, { method: "DELETE" })).ok).toBe(true);
  const name = "Spotify, 16 Dec 2026, 21.40.m4a";
  const capture = Schema.decodeUnknownSync(Schema.Struct({ item: MediaItem }))(
    await send({ type: "saveCapture", name, tagIds: [tag.id, removed.id] }),
  );
  expect(capture.item).toMatchObject({
    title: "Spotify, 16 Dec 2026, 21.40",
    originalName: name,
    tags: [{ id: tag.id }],
  });
  expect(capture.item.tags).toHaveLength(1);
  instance.child.stdin.write(
    JSON.stringify({ type: "import", token: randomUUID(), path, tagIds: [], transcribe: false }) +
      "\n",
  );
  instance.child.stdin.end();
  expect(await instance.finished).toMatchObject({ code: 0 });
  expect(await readdir(join(directory, "media"))).toHaveLength(2);
});

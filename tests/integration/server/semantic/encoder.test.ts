import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { MediaError } from "../../../../src/server/media/error.ts";
import { createProcessEncoder } from "../../../../src/server/semantic/encoder.ts";

it("loads the native runtime in its own process and reports a model it cannot read", async () => {
  vi.stubEnv("WATCH_REPORT_DEPENDENCIES", "1");
  const directory = await mkdtemp(join(tmpdir(), "movo-encoder-"));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const file = (name: string) => join(directory, name);
  await writeFile(file("model.onnx"), "not a model");
  const encoder = createProcessEncoder({
    model: file("model.onnx"),
    tokenizer: file("tokenizer.json"),
    tokenizerConfig: file("tokenizer_config.json"),
  });
  onTestFinished(() => encoder.close());
  const failure = await encoder.encode(["query: test"]).catch((cause: unknown) => cause);
  expect(failure).toBeInstanceOf(MediaError);
  expect(failure instanceof MediaError ? failure.message : "").toMatch(
    /^The search by meaning model stopped working\..*protobuf parsing failed/isu,
  );
  await expect(encoder.encode([])).resolves.toEqual([]);
  await encoder.close();
  await expect(encoder.encode(["query: test"])).rejects.toThrow("shutting down");
});

it("reports a process that cannot start, starts again on the next request and closes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-encoder-"));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const encoder = createProcessEncoder(
    { model: "model", tokenizer: "tokenizer", tokenizerConfig: "config" },
    { command: join(directory, "missing-node") },
  );
  for (const attempt of [1, 2])
    await expect(encoder.encode([`query: ${attempt}`]), `attempt ${attempt}`).rejects.toThrow(
      /^The search by meaning model stopped working\..*ENOENT/su,
    );
  await expect(encoder.close()).resolves.toBeUndefined();
});

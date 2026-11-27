import { APICallError, type LanguageModel } from "ai";
import { expect, it } from "vitest";
import {
  modelOutputTimeout,
  preparePassages,
  streamResponse,
  translatePassages,
  translationMetrics,
} from "../../../../src/server/translations/translate.ts";
import type { TranscriptPassage } from "../../../../src/shared/transcript-passages.ts";
import { requestedPassages, translationModel } from "../../../helpers/translation-model.ts";

const original = Array.from({ length: 600 }, (_, index): TranscriptPassage => ({
  firstWord: index,
  startMs: index * 3000,
  endMs: index * 3000 + 2600,
  text: `Line ${String(index).padStart(3, "0")} ${"a".repeat(60)}.`,
  words: [],
  speaker: undefined,
}));

const input = (contextTokens: number) => ({
  passages: preparePassages(original, ["en", "pl", "translation model"]),
  saved: new Map<string, string>(),
  language: "en" as const,
  sourceLanguage: "pl" as const,
  contextTokens,
  concurrency: 1,
  signal: new AbortController().signal,
  ensureCurrent: () => undefined,
  saveBatch: () => undefined,
  metrics: translationMetrics(),
});

const echoes = translationModel((options) =>
  JSON.stringify(requestedPassages(options).map(([id]) => [id, `Translation ${id}`])),
);
const generateWith =
  (model: LanguageModel) =>
  (options: Parameters<Parameters<typeof translatePassages>[0]["generate"]>[0]) =>
    streamResponse({ ...options, model, maxRetries: 0, timeout: modelOutputTimeout });
const generate = generateWith(echoes);

it("uses bigger batches for a larger model window, with the same complete result", async () => {
  const smaller = input(4096);
  const larger = input(128000);
  const result = await translatePassages({ ...smaller, generate });
  expect(await translatePassages({ ...larger, generate })).toEqual(result);
  expect(result).toHaveLength(600);
  expect(larger.metrics.requests).toBeLessThan(smaller.metrics.requests);
  expect(smaller.metrics.requests).toBeLessThan(34);
  expect(larger.metrics.inputTokens).toBeGreaterThan(0);
});

it("reuses passages whose text, context and reading time are unchanged", async () => {
  const planned = input(4096);
  await translatePassages({ ...planned, generate });
  const edited = original.map((part, index) =>
    index === 100 ? { ...part, text: "Edited passage." } : part,
  );
  const next = {
    ...planned,
    passages: preparePassages(edited, ["en", "pl", "translation model"]),
    metrics: translationMetrics(),
  };
  const requestedIds: number[] = [];
  const model = translationModel((options) =>
    JSON.stringify(
      requestedPassages(options).map(([id]) => {
        requestedIds.push(id);
        return [id, `New translation ${id}`];
      }),
    ),
  );
  const result = await translatePassages({
    ...next,
    generate: generateWith(model),
  });
  expect(requestedIds).toEqual([99, 100, 101]);
  expect(next.metrics.reusedPassages).toBe(597);
  expect(result[98]?.text).toBe("Translation 98");
  expect(result[100]?.text).toBe("New translation 100");
});

it("recovers from a full context and a broken JSON answer without resending accepted batches", async () => {
  const used = { ...input(4096), passages: preparePassages(original.slice(0, 4), ["en"]) };
  const batches: number[][] = [];
  const progress: number[] = [];
  let malformed = true;
  const model = translationModel((options) => {
    const ids = requestedPassages(options).map(([id]) => id);
    batches.push(ids);
    if (ids.length > 2)
      throw new APICallError({
        message: "maximum context length",
        url: "http://localhost",
        requestBodyValues: {},
        statusCode: 400,
      });
    if (malformed) {
      malformed = false;
      return '[[0,"Duplicate"],[0,"Duplicate"]]';
    }
    return JSON.stringify(ids.map((id) => [id, `Translation ${id}`]));
  });
  const result = await translatePassages({
    ...used,
    generate: generateWith(model),
    saveBatch: (_, done) => {
      progress.push(done);
    },
  });
  expect(batches).toEqual([
    [0, 1, 2, 3],
    [0, 1],
    [0, 1],
    [2, 3],
  ]);
  expect(progress).toEqual([0, 2, 4]);
  expect(result[3]?.startMs).toBe(original[3]?.startMs);
  expect(used.metrics).toMatchObject({ requests: 4, responseRetries: 1, splits: 1 });
});

it("starts up to two simultaneous batches and keeps the original passage order", async () => {
  const planned = input(4096);
  let active = 0;
  let maximum = 0;
  const model = translationModel(async (options) => {
    active++;
    maximum = Math.max(maximum, active);
    await Promise.resolve();
    active--;
    return JSON.stringify(requestedPassages(options).map(([id]) => [id, `Translation ${id}`]));
  });
  const result = await translatePassages({
    ...planned,
    concurrency: 2,
    generate: generateWith(model),
  });
  expect(maximum).toBe(2);
  expect(result.map(({ text }) => text)).toEqual(
    original.map(({ firstWord }) => `Translation ${firstWord}`),
  );
});

it("waits for a slow model that keeps answering and stops a model that does not start", async () => {
  const request = {
    instructions: "Translate.",
    prompt: "[]",
    maxOutputTokens: 64,
    abortSignal: new AbortController().signal,
    maxRetries: 0,
    timeout: { firstChunkMs: 400, chunkMs: 350 },
  };
  const slow = translationModel(() => '[[0,"Slow"]]', {
    initialDelayInMs: 100,
    chunkDelayInMs: 100,
  });
  expect((await streamResponse({ ...request, model: slow })).text).toBe('[[0,"Slow"]]');
  const stalled = translationModel(() => "[]", { chunkDelayInMs: 600 });
  await expect(streamResponse({ ...request, model: stalled })).rejects.toThrow(
    "The model stopped responding",
  );
});

it("asks again when a passage comes back empty and explains why", async () => {
  const used = { ...input(4096), passages: preparePassages(original.slice(0, 2), ["en"]) };
  const instructions: string[] = [];
  const model = translationModel((options) => {
    const system = options.prompt.find((message) => message.role === "system");
    if (system?.role === "system") instructions.push(system.content);
    return instructions.length === 1 ? '[[0,""],[1,"Second"]]' : '[[0,"♪"],[1,"Second"]]';
  });
  const result = await translatePassages({ ...used, generate: generateWith(model) });
  expect(result.map(({ text }) => text)).toEqual(["♪", "Second"]);
  expect(instructions[0]).toContain("Never return empty text.");
  expect(instructions[1]).toContain(
    "The previous response had invalid JSON, wrong passage IDs or empty text.",
  );
  expect(used.metrics.responseRetries).toBe(1);
});

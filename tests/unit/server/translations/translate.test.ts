import { APICallError, type LanguageModel } from "ai";
import { expect, it } from "vitest";
import {
  modelOutputTimeout,
  passageMetrics,
  preparePassages,
  streamResponse,
} from "../../../../src/server/ai/passage-batches.ts";
import {
  translateOverview,
  translatePassages,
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
  done: 0,
  language: "en" as const,
  sourceLanguage: "pl" as const,
  contextTokens,
  concurrency: 1,
  signal: new AbortController().signal,
  ensureCurrent: () => undefined,
  saveBatch: () => undefined,
  metrics: passageMetrics(),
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

it("reuses passages whose text and context are unchanged", async () => {
  const planned = input(4096);
  await translatePassages({ ...planned, generate });
  const edited = original.map((part, index) =>
    index === 100 ? { ...part, text: "Edited passage." } : part,
  );
  const next = {
    ...planned,
    passages: preparePassages(edited, ["en", "pl", "translation model"]),
    metrics: passageMetrics(),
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
  expect(result[98]).toBe("Translation 98");
  expect(result[100]).toBe("New translation 100");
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
  expect(result[3]).toBe("Translation 3");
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
  expect(result).toEqual(original.map(({ firstWord }) => `Translation ${firstWord}`));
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
  expect(result).toEqual(["♪", "Second"]);
  expect(instructions[0]).toContain("Never return empty text.");
  expect(instructions[1]).toContain(
    "The previous response had invalid JSON, wrong passage IDs or empty text.",
  );
  expect(used.metrics.responseRetries).toBe(1);
});

it("asks again instead of saving a word longer than a transcript allows", async () => {
  const saved: string[] = [];
  const used = {
    ...input(4096),
    passages: preparePassages(original.slice(0, 1), ["en"]),
    saveBatch: (batch: readonly { text: string }[]) => {
      saved.push(...batch.map(({ text }) => text));
    },
  };
  let replies = 0;
  const model = translationModel(() =>
    JSON.stringify([[0, replies++ === 0 ? "a".repeat(1025) : "Fixed"]]),
  );
  expect(await translatePassages({ ...used, generate: generateWith(model) })).toEqual(["Fixed"]);
  expect(saved).toEqual(["Fixed"]);
});

it("asks for a full translation without a length target", async () => {
  const used = { ...input(4096), passages: preparePassages(original.slice(0, 1), ["en"]) };
  const instructions: string[] = [];
  const model = translationModel((options) => {
    const system = options.prompt.find((message) => message.role === "system");
    if (system?.role === "system") instructions.push(system.content);
    return '[[0,"Line"]]';
  });
  await translatePassages({ ...used, generate: generateWith(model) });
  expect(instructions[0]).toContain("without shortening");
  expect(instructions[0]).not.toMatch(/character count|Aim for/u);
});

it("explains a model that spends its whole answer on reasoning instead of splitting forever", async () => {
  const used = { ...input(4096), passages: preparePassages(original.slice(0, 4), ["en"]) };
  let requests = 0;
  const model = translationModel(
    () => {
      requests++;
      return "";
    },
    { finishReason: "length", reasoningTokens: 4000 },
  );
  await expect(translatePassages({ ...used, generate: generateWith(model) })).rejects.toThrow(
    "The model spent its whole answer on reasoning",
  );
  expect(requests).toBe(1);
});

it("translates the summary, key points and chapter titles in one request and checks the shape", async () => {
  const prompts: string[] = [];
  const model = translationModel((options) => {
    const content = options.prompt.findLast((message) => message.role === "user")?.content;
    const text = content?.find((part) => part.type === "text");
    prompts.push(text?.type === "text" ? text.text : "");
    return prompts.length === 1
      ? '{"summary":"Only","keyPoints":[],"chapters":[]}'
      : JSON.stringify({
          summary: "English summary.",
          keyPoints: ["First point"],
          chapters: [[0, "  Opening\twords "]],
        });
  });
  const result = await translateOverview({
    generate: generateWith(model),
    source: {
      summary: "Polskie podsumowanie.",
      keyPoints: ["Pierwszy punkt"],
      chapters: [{ id: "chapter-1", title: "Początek" }],
    },
    language: "en",
    sourceLanguage: "pl",
    contextTokens: 4096,
    signal: new AbortController().signal,
  });
  expect(JSON.parse(prompts[0] ?? "")).toEqual({
    summary: "Polskie podsumowanie.",
    keyPoints: ["Pierwszy punkt"],
    chapters: [[0, "Początek"]],
  });
  expect(prompts).toHaveLength(2);
  expect(result).toEqual({
    summary: "English summary.",
    keyPoints: ["First point"],
    chapters: [{ id: "chapter-1", title: "Opening words" }],
  });
});

const overviewSource = {
  summary: "Polskie podsumowanie. ".repeat(40).trim(),
  keyPoints: Array.from({ length: 4 }, (_, index) => `Punkt ${index} ${"o".repeat(120)}`),
  chapters: Array.from({ length: 4 }, (_, index) => ({
    id: `chapter-${index}`,
    title: `Rozdział ${index}`,
  })),
};

const echoOverview = (requests: { prompt: string; maxOutputTokens: number | undefined }[]) =>
  translationModel((options) => {
    const content = options.prompt.findLast((message) => message.role === "user")?.content;
    const text = content?.find((part) => part.type === "text");
    const prompt = text?.type === "text" ? text.text : "";
    requests.push({ prompt, maxOutputTokens: options.maxOutputTokens });
    const source: { summary: string | null; keyPoints: string[]; chapters: [number, string][] } =
      JSON.parse(prompt);
    if (source.summary !== null && source.keyPoints.length > 0)
      throw new APICallError({
        message: "maximum context length",
        url: "http://localhost",
        requestBodyValues: {},
        statusCode: 400,
      });
    return JSON.stringify({
      summary: source.summary && `EN ${source.summary}`,
      keyPoints: source.keyPoints.map((point) => `EN ${point}`),
      chapters: source.chapters.map(([index, title]) => [index, `EN ${title}`]),
    });
  });

it("splits the summary request to fit a small model context and keeps every part in order", async () => {
  const requests: { prompt: string; maxOutputTokens: number | undefined }[] = [];
  const result = await translateOverview({
    generate: generateWith(echoOverview(requests)),
    source: overviewSource,
    language: "en",
    sourceLanguage: "pl",
    contextTokens: 1536,
    signal: new AbortController().signal,
  });
  expect(
    requests.map(({ prompt }) =>
      Object.entries(JSON.parse(prompt))
        .filter(([, value]) => value !== null && (!Array.isArray(value) || value.length > 0))
        .map(([key]) => key),
    ),
  ).toEqual([["summary"], ["keyPoints", "chapters"]]);
  expect(requests.every(({ maxOutputTokens = Infinity }) => maxOutputTokens < 1536)).toBe(true);
  expect(result).toEqual({
    summary: `EN ${overviewSource.summary}`,
    keyPoints: overviewSource.keyPoints.map((point) => `EN ${point}`),
    chapters: overviewSource.chapters.map(({ id, title }) => ({ id, title: `EN ${title}` })),
  });
});

it("splits the summary request when the model reports a full context", async () => {
  const requests: { prompt: string; maxOutputTokens: number | undefined }[] = [];
  const result = await translateOverview({
    generate: generateWith(echoOverview(requests)),
    source: overviewSource,
    language: "en",
    sourceLanguage: "pl",
    contextTokens: 32768,
    signal: new AbortController().signal,
  });
  expect(requests).toHaveLength(2 + 1);
  expect(result.summary).toBe(`EN ${overviewSource.summary}`);
  expect(result.keyPoints).toHaveLength(4);
});

it("explains a summary too long for the model's context", async () => {
  await expect(
    translateOverview({
      generate: generateWith(echoOverview([])),
      source: { summary: "Bardzo długie podsumowanie. ".repeat(200), keyPoints: [], chapters: [] },
      language: "en",
      sourceLanguage: "pl",
      contextTokens: 1024,
      signal: new AbortController().signal,
    }),
  ).rejects.toThrow("The summary is too long for this model's context.");
});

import { createHash } from "node:crypto";
import { streamText, type FinishReason, type LanguageModel, type LanguageModelUsage } from "ai";
import { passageBreakSilenceMs, type TranscriptPassage } from "../../shared/transcript-passages.ts";
import { isContextOverflow, providerError } from "../ask/model-errors.ts";
import { MediaError } from "../media/error.ts";

export function preparePassages(
  passages: readonly TranscriptPassage[],
  modelScope: readonly (string | number | null)[],
) {
  const hash = createHash("sha256").update(JSON.stringify(modelScope));
  return passages.map((passage, id) => {
    const previous = passages[id - 1];
    const next = passages[id + 1];
    const before =
      previous && passage.startMs - previous.endMs < passageBreakSilenceMs
        ? previous.text
        : undefined;
    const after =
      next && next.startMs - passage.endMs < passageBreakSilenceMs ? next.text : undefined;
    const key = hash
      .copy()
      .update(JSON.stringify([passage.text, before, after]))
      .digest("hex");
    return { passage, id, before, after, key };
  });
}

export type PlannedPassage = ReturnType<typeof preparePassages>[number];
export type SavedPassage = { key: string; text: string };
export type ModelRequest = {
  instructions: string;
  prompt: string;
  abortSignal: AbortSignal;
  maxOutputTokens: number;
};
export type ModelResponse = {
  text: string;
  finishReason: FinishReason;
  usage: LanguageModelUsage;
};
export type Generate = (options: ModelRequest) => Promise<ModelResponse>;

export const modelOutputTimeout = { firstChunkMs: 300_000, chunkMs: 60_000 };

export async function streamResponse({
  model,
  maxRetries,
  timeout,
  ...request
}: ModelRequest & {
  model: LanguageModel;
  maxRetries: number;
  timeout: typeof modelOutputTimeout;
}): Promise<ModelResponse> {
  const result = streamText({ ...request, model, maxRetries, timeout, onError: () => undefined });
  for await (const part of result.fullStream) {
    if (part.type === "error") throw part.error;
    if (part.type === "abort") {
      request.abortSignal.throwIfAborted();
      throw new MediaError(
        "unavailable",
        "The model stopped responding. Check that it is still running and try again.",
      );
    }
  }
  return {
    text: await result.text,
    finishReason: await result.finishReason,
    usage: await result.usage,
  };
}

export const jsonText = (text: string) =>
  text.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/iu, "$1");

export function modelFailure(error: unknown, task: string) {
  switch (providerError(error)?.statusCode) {
    case 401:
    case 403:
      return "The model provider rejected your key. Update the connection and try again.";
    case 404:
      return "This model is no longer available. Choose another model.";
    case 429:
      return "The model provider is busy. Try again in a moment.";
    default:
      return `The model did not finish the ${task}. Check the connection and try again.`;
  }
}

export function passageMetrics() {
  return {
    requests: 0,
    responseRetries: 0,
    splits: 0,
    inputTokens: 0,
    outputTokens: 0,
    responsesWithUsage: 0,
    reusedPassages: 0,
    reasoningTokens: 0,
  };
}
export type PassageMetrics = ReturnType<typeof passageMetrics>;

export const initialCharactersPerToken = 2.5;

export function contextBudget(contextTokens: number | null) {
  const context = contextTokens ?? 4096;
  if (context < 1024)
    throw new MediaError("unsupported", "This model's context is too small. Choose another model.");
  return { context, margin: Math.min(256, Math.floor(context / 8)) };
}

const charactersPerToken = (characters: number, tokens: number | undefined, current: number) =>
  tokens && characters ? Math.min(6, Math.max(1, (characters / tokens) * 0.85)) : current;

const textTokens = ({ outputTokens, outputTokenDetails }: LanguageModelUsage) =>
  outputTokenDetails.textTokens ??
  (outputTokens === undefined
    ? undefined
    : outputTokens - (outputTokenDetails.reasoningTokens ?? 0));

export const reasoningExhausted = ({ outputTokenDetails }: LanguageModelUsage, limit: number) =>
  (outputTokenDetails.reasoningTokens ?? 0) >= limit / 2;

export const reasoningFailure = () =>
  new MediaError(
    "unsupported",
    "The model spent its whole answer on reasoning. Choose a model without reasoning, or with a larger output limit.",
  );

export async function processPassages({
  generate,
  passages,
  saved,
  done: initiallyDone,
  instructions,
  retryInstructions,
  outputGrowth,
  readBatch,
  task,
  contextTokens,
  concurrency,
  signal,
  ensureCurrent,
  saveBatch,
  metrics,
}: {
  generate: Generate;
  passages: readonly PlannedPassage[];
  saved: Map<string, string>;
  done: number;
  instructions: string;
  retryInstructions: string;
  outputGrowth: number;
  readBatch: (text: string, batch: readonly PlannedPassage[]) => SavedPassage[];
  task: string;
  contextTokens: number | null;
  concurrency: number;
  signal: AbortSignal;
  ensureCurrent: () => void;
  saveBatch: (batch: readonly SavedPassage[], done: number) => void;
  metrics: PassageMetrics;
}) {
  const { context, margin } = contextBudget(contextTokens);
  const outputLimit = Math.min(4096, Math.floor(context / 2));
  let inputRatio = initialCharactersPerToken;
  let outputRatio = initialCharactersPerToken;
  let maxBatchPassages = Infinity;
  const occurrences = new Map<string, number>();
  let reused = 0;
  const pending = passages.filter(({ key }) => {
    const count = occurrences.get(key) ?? 0;
    occurrences.set(key, count + 1);
    if (saved.has(key)) reused++;
    return count === 0 && !saved.has(key);
  });
  metrics.reusedPassages += reused;
  let done = initiallyDone + reused;
  saveBatch([], done);

  function batchEnd(first: number) {
    const firstPassage = pending[first];
    if (!firstPassage) return first;
    let inputCharacters =
      instructions.length + 128 + JSON.stringify(firstPassage.before ?? "").length;
    let outputCharacters = 2;
    let end = first;
    while (end < pending.length && end - first < maxBatchPassages) {
      const entry = pending[end];
      if (!entry || entry.id !== firstPassage.id + end - first) break;
      inputCharacters += JSON.stringify([entry.id, entry.passage.text]).length + 1;
      outputCharacters += entry.passage.text.length * outputGrowth + String(entry.id).length + 8;
      const inputTokens = Math.ceil(
        (inputCharacters + JSON.stringify(entry.after ?? "").length) / inputRatio,
      );
      const outputTokens = Math.ceil(outputCharacters / outputRatio);
      if (
        end > first &&
        (outputTokens > outputLimit || inputTokens + outputTokens + margin > context)
      )
        break;
      end++;
    }
    return end;
  }

  async function splitBatch(batch: readonly PlannedPassage[]) {
    const middle = Math.ceil(batch.length / 2);
    maxBatchPassages = Math.min(maxBatchPassages, middle);
    metrics.splits++;
    await processBatch(batch.slice(0, middle));
    await processBatch(batch.slice(middle));
  }

  async function processBatch(batch: readonly PlannedPassage[], retry = false): Promise<void> {
    signal.throwIfAborted();
    const before = batch[0]?.before;
    const after = batch.at(-1)?.after;
    const prompt = JSON.stringify({
      before,
      after,
      passages: batch.map(({ passage, id }) => [id, passage.text]),
    });
    const requestInstructions = retry ? `${instructions} ${retryInstructions}` : instructions;
    const inputCharacters = prompt.length + requestInstructions.length;
    const availableOutput = Math.max(
      32,
      context - margin - Math.ceil((inputCharacters + 64) / inputRatio),
    );
    metrics.requests++;
    const maxOutputTokens = Math.min(outputLimit, availableOutput);
    const response = await generate({
      instructions: requestInstructions,
      prompt,
      abortSignal: signal,
      maxOutputTokens,
    }).catch((cause: unknown) => {
      signal.throwIfAborted();
      if (cause instanceof MediaError) throw cause;
      if (isContextOverflow(cause)) return null;
      throw new MediaError("unavailable", modelFailure(cause, task), cause);
    });
    if (response) {
      const { inputTokens, outputTokens } = response.usage;
      metrics.inputTokens += inputTokens ?? 0;
      metrics.outputTokens += outputTokens ?? 0;
      metrics.reasoningTokens += response.usage.outputTokenDetails.reasoningTokens ?? 0;
      if (inputTokens !== undefined && outputTokens !== undefined) metrics.responsesWithUsage++;
      inputRatio = charactersPerToken(inputCharacters, inputTokens, inputRatio);
      outputRatio = charactersPerToken(
        response.text.length,
        textTokens(response.usage),
        outputRatio,
      );
    }
    if (!response || response.finishReason === "length") {
      if (response && reasoningExhausted(response.usage, maxOutputTokens)) throw reasoningFailure();
      if (batch.length > 1) return splitBatch(batch);
      throw new MediaError(
        "unsupported",
        "A passage exceeds the model's limit. Choose a model with a larger context.",
      );
    }
    if (response.finishReason !== "stop")
      throw new MediaError(
        "unsupported",
        `The model could not finish a ${task} batch. Try another model.`,
      );
    let results: SavedPassage[];
    try {
      results = readBatch(response.text, batch);
    } catch (error) {
      if (retry) throw error;
      metrics.responseRetries++;
      return processBatch(batch, true);
    }
    signal.throwIfAborted();
    for (const { key, text } of results) {
      saved.set(key, text);
      done += occurrences.get(key) ?? 0;
    }
    saveBatch(results, done);
    ensureCurrent();
  }

  let first = 0;
  while (first < pending.length) {
    const wave: Promise<void>[] = [];
    for (let slot = 0; slot < concurrency && first < pending.length; slot++) {
      const end = batchEnd(first);
      wave.push(processBatch(pending.slice(first, end)));
      first = end;
    }
    for (const result of await Promise.allSettled(wave))
      if (result.status === "rejected") throw result.reason;
  }

  return passages.map(({ key }) => {
    const text = saved.get(key);
    if (text === undefined) throw new Error(`The ${task} does not cover every passage`);
    return text;
  });
}

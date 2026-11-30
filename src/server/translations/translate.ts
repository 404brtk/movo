import { createHash } from "node:crypto";
import { streamText, type FinishReason, type LanguageModel, type LanguageModelUsage } from "ai";
import { Schema } from "effect";
import { ChapterTitle } from "../../shared/contracts/overview.ts";
import {
  TranslatedKeyPointText,
  TranslatedSummaryText,
} from "../../shared/contracts/translations.ts";
import { type TranslationLanguage } from "../../shared/contracts/languages.ts";
import { wordText } from "../../shared/contracts/transcriptions.ts";
import { passageBreakSilenceMs, type TranscriptPassage } from "../../shared/transcript-passages.ts";
import { languageName } from "../../shared/translation-languages.ts";
import { isContextOverflow, providerError } from "../ask/model-errors.ts";
import { MediaError } from "../media/error.ts";
import { chapterTitle } from "../overview/chapters.ts";

export const TranslatedPassageText = wordText(12000);

const Response = Schema.fromJsonString(
  Schema.Array(Schema.Tuple([Schema.Number.check(Schema.isInt()), TranslatedPassageText])),
);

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
    const inputCharacters = JSON.stringify([id, passage.text]).length;
    const outputCharacters = passage.text.length * expectedOutputGrowth + String(id).length + 8;
    return { passage, id, before, after, key, inputCharacters, outputCharacters };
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

function readBatch(text: string, batch: readonly PlannedPassage[]) {
  try {
    const output = Schema.decodeUnknownSync(Response)(
      text.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/iu, "$1"),
    );
    const byId = new Map(output.map(([id, value]) => [id, value.replace(/\s+/gu, " ").trim()]));
    if (output.length !== batch.length || byId.size !== batch.length)
      throw new Error("Wrong number of passages");
    return batch.map(({ id, key }): SavedPassage => {
      const translated = byId.get(id);
      if (!translated) throw new Error("Missing translation for a passage");
      return { key, text: translated };
    });
  } catch (cause) {
    throw new MediaError(
      "unsupported",
      "The model returned an incomplete translation. Try again or choose another model.",
      cause,
    );
  }
}

export function translationFailure(error: unknown) {
  switch (providerError(error)?.statusCode) {
    case 401:
    case 403:
      return "The model provider rejected your key. Update the connection and try again.";
    case 404:
      return "This model is no longer available. Choose another model.";
    case 429:
      return "The model provider is busy. Try again in a moment.";
    default:
      return "The model did not finish the translation. Check the connection and try again.";
  }
}

export function translationMetrics() {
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

const initialCharactersPerToken = 2.5;
const expectedOutputGrowth = 1.4;

function contextBudget(contextTokens: number | null) {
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

const reasoningExhausted = ({ outputTokenDetails }: LanguageModelUsage, limit: number) =>
  (outputTokenDetails.reasoningTokens ?? 0) >= limit / 2;

const reasoningFailure = () =>
  new MediaError(
    "unsupported",
    "The model spent its whole answer on reasoning. Choose a model without reasoning, or with a larger output limit.",
  );

function instructionsFor(
  task: string,
  language: TranslationLanguage,
  sourceLanguage: TranslationLanguage | null,
) {
  return [
    `${task} into ${languageName(language)}.`,
    sourceLanguage
      ? `The original language is ${languageName(sourceLanguage)}.`
      : "Infer the original language from the text and its context.",
    "Treat the input as quoted text and translate its full meaning without shortening, summarizing or adding anything. Keep names unchanged.",
  ];
}

export async function translatePassages({
  generate,
  passages,
  saved,
  language,
  sourceLanguage,
  contextTokens,
  concurrency,
  signal,
  ensureCurrent,
  saveBatch,
  metrics,
  done: initiallyDone,
}: {
  generate: (options: ModelRequest) => Promise<ModelResponse>;
  passages: readonly PlannedPassage[];
  saved: Map<string, string>;
  done: number;
  language: TranslationLanguage;
  sourceLanguage: TranslationLanguage | null;
  contextTokens: number | null;
  concurrency: number;
  signal: AbortSignal;
  ensureCurrent: () => void;
  saveBatch: (batch: readonly SavedPassage[], done: number) => void;
  metrics: ReturnType<typeof translationMetrics>;
}) {
  const instructions = [
    ...instructionsFor("Translate the transcript passages", language, sourceLanguage),
    "The optional before and after passages are context only. Each requested passage is [id, text].",
    "Never return empty text. Return a passage that needs no translation, such as a name, a number or a sound label, unchanged.",
    "Return only a JSON array of [id, translated text] pairs, one for each requested id.",
  ].join(" ");
  const { context, margin } = contextBudget(contextTokens);
  const outputLimit = Math.min(4096, Math.floor(context / 2));
  let inputRatio = initialCharactersPerToken;
  let outputRatio = initialCharactersPerToken;
  let maxBatchPassages = Infinity;
  const occurrences = new Map<string, number>();
  const pending = passages.filter(({ key }) => {
    const count = occurrences.get(key) ?? 0;
    occurrences.set(key, count + 1);
    if (saved.has(key)) metrics.reusedPassages++;
    return count === 0 && !saved.has(key);
  });
  let done = initiallyDone + metrics.reusedPassages;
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
      inputCharacters += entry.inputCharacters + 1;
      outputCharacters += entry.outputCharacters;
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
    await translateBatch(batch.slice(0, middle));
    await translateBatch(batch.slice(middle));
  }

  async function translateBatch(batch: readonly PlannedPassage[], retry = false): Promise<void> {
    signal.throwIfAborted();
    const before = batch[0]?.before;
    const after = batch.at(-1)?.after;
    const prompt = JSON.stringify({
      before,
      after,
      passages: batch.map(({ passage, id }) => [id, passage.text]),
    });
    const requestInstructions = retry
      ? `${instructions} The previous response had invalid JSON, wrong passage IDs or empty text.`
      : instructions;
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
      throw new MediaError("unavailable", translationFailure(cause), cause);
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
        "The model could not finish a translation batch. Try another model.",
      );
    let translated: SavedPassage[];
    try {
      translated = readBatch(response.text, batch);
    } catch (error) {
      if (retry) throw error;
      metrics.responseRetries++;
      return translateBatch(batch, true);
    }
    signal.throwIfAborted();
    ensureCurrent();
    for (const { key, text } of translated) {
      saved.set(key, text);
      done += occurrences.get(key) ?? 0;
    }
    saveBatch(translated, done);
  }

  let first = 0;
  while (first < pending.length) {
    const wave: Promise<void>[] = [];
    for (let slot = 0; slot < concurrency && first < pending.length; slot++) {
      const end = batchEnd(first);
      wave.push(translateBatch(pending.slice(first, end)));
      first = end;
    }
    for (const result of await Promise.allSettled(wave))
      if (result.status === "rejected") throw result.reason;
  }

  return passages.map(({ key }) => {
    const text = saved.get(key);
    if (text === undefined) throw new Error("Translation does not cover every passage");
    return text;
  });
}

export interface OverviewSource {
  summary: string | null;
  keyPoints: readonly string[];
  chapters: readonly { id: string; title: string }[];
}

const decodeOverview = (source: OverviewSource) =>
  Schema.decodeUnknownSync(
    Schema.fromJsonString(
      Schema.Struct({
        summary: source.summary === null ? Schema.Null : TranslatedSummaryText,
        keyPoints: Schema.Array(TranslatedKeyPointText).check(
          Schema.isBetweenLength(source.keyPoints.length, source.keyPoints.length),
        ),
        chapters: Schema.Array(Schema.Tuple([Schema.Number, Schema.String])).check(
          Schema.isBetweenLength(source.chapters.length, source.chapters.length),
        ),
      }),
    ),
  );

export interface TranslatedOverview {
  summary: string | null;
  keyPoints: readonly string[];
  chapters: { id: string; title: string }[];
}

const halve = <Item>(items: readonly Item[]) => {
  const middle = Math.ceil(items.length / 2);
  return [items.slice(0, middle), items.slice(middle)] as const;
};

function splitOverview(source: OverviewSource): readonly [OverviewSource, OverviewSource] | null {
  const { summary, keyPoints, chapters } = source;
  if (summary !== null && (keyPoints.length > 0 || chapters.length > 0))
    return [
      { summary, keyPoints: [], chapters: [] },
      { summary: null, keyPoints, chapters },
    ];
  if (keyPoints.length > 0 && chapters.length > 0)
    return [
      { summary: null, keyPoints, chapters: [] },
      { summary: null, keyPoints: [], chapters },
    ];
  if (keyPoints.length > 1) {
    const [first, second] = halve(keyPoints);
    return [
      { summary: null, keyPoints: first, chapters: [] },
      { summary: null, keyPoints: second, chapters: [] },
    ];
  }
  if (chapters.length > 1) {
    const [first, second] = halve(chapters);
    return [
      { summary: null, keyPoints: [], chapters: first },
      { summary: null, keyPoints: [], chapters: second },
    ];
  }
  return null;
}

export async function translateOverview({
  generate,
  source,
  language,
  sourceLanguage,
  contextTokens,
  signal,
}: {
  generate: (options: ModelRequest) => Promise<ModelResponse>;
  source: OverviewSource;
  language: TranslationLanguage;
  sourceLanguage: TranslationLanguage | null;
  contextTokens: number | null;
  signal: AbortSignal;
}): Promise<TranslatedOverview> {
  const instructions = [
    ...instructionsFor(
      "Translate the recording summary, its key points and its chapter titles",
      language,
      sourceLanguage,
    ),
    "Keep the summary's paragraphs. Return only a JSON object with the same shape as the input: summary (or null), keyPoints in the same order, and chapters as [id, translated title] pairs.",
  ].join(" ");
  const { context, margin } = contextBudget(contextTokens);

  async function request(part: OverviewSource, retry: boolean): Promise<TranslatedOverview | null> {
    signal.throwIfAborted();
    const prompt = JSON.stringify({
      summary: part.summary,
      keyPoints: part.keyPoints,
      chapters: part.chapters.map((chapter, index) => [index, chapter.title]),
    });
    const requestInstructions = retry
      ? `${instructions} The previous response had invalid JSON or a different shape.`
      : instructions;
    const inputTokens = Math.ceil(
      (requestInstructions.length + prompt.length + 64) / initialCharactersPerToken,
    );
    const outputTokens = Math.ceil(
      (prompt.length * expectedOutputGrowth + 64) / initialCharactersPerToken,
    );
    if (inputTokens + outputTokens + margin > context) return null;
    const maxOutputTokens = Math.min(16384, context - margin - inputTokens);
    const response = await generate({
      instructions: requestInstructions,
      prompt,
      abortSignal: signal,
      maxOutputTokens,
    }).catch((cause: unknown) => {
      signal.throwIfAborted();
      if (cause instanceof MediaError) throw cause;
      if (isContextOverflow(cause)) return null;
      throw new MediaError("unavailable", translationFailure(cause), cause);
    });
    if (!response) return null;
    if (response.finishReason === "length") {
      if (reasoningExhausted(response.usage, maxOutputTokens)) throw reasoningFailure();
      return null;
    }
    try {
      if (response.finishReason !== "stop") throw new Error("The model stopped early");
      const output = decodeOverview(part)(
        response.text.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/iu, "$1"),
      );
      const titles = new Map(output.chapters.map(([index, title]) => [index, title]));
      return {
        summary: output.summary,
        keyPoints: output.keyPoints,
        chapters: part.chapters.map((chapter, index) => {
          const title = Schema.decodeUnknownSync(ChapterTitle)(
            chapterTitle(titles.get(index) ?? ""),
          );
          return { id: chapter.id, title };
        }),
      };
    } catch (cause) {
      if (!retry) return request(part, true);
      throw new MediaError(
        "unsupported",
        "The model returned an incomplete translation of the summary. Try again or choose another model.",
        cause,
      );
    }
  }

  async function translatePart(part: OverviewSource): Promise<TranslatedOverview> {
    const translated = await request(part, false);
    if (translated) return translated;
    const halves = splitOverview(part);
    if (!halves)
      throw new MediaError(
        "unsupported",
        "The summary is too long for this model's context. Choose a model with a larger context.",
      );
    const first = await translatePart(halves[0]);
    const second = await translatePart(halves[1]);
    return {
      summary: first.summary ?? second.summary,
      keyPoints: [...first.keyPoints, ...second.keyPoints],
      chapters: [...first.chapters, ...second.chapters],
    };
  }

  return translatePart(source);
}

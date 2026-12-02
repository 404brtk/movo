import { Schema } from "effect";
import { ChapterTitle } from "../../shared/contracts/overview.ts";
import {
  TranslatedKeyPointText,
  TranslatedSummaryText,
} from "../../shared/contracts/translations.ts";
import { type TranslationLanguage } from "../../shared/contracts/languages.ts";
import { wordText } from "../../shared/contracts/transcriptions.ts";
import { languageName } from "../../shared/translation-languages.ts";
import {
  contextBudget,
  initialCharactersPerToken,
  jsonText,
  modelFailure,
  processPassages,
  reasoningExhausted,
  reasoningFailure,
  type Generate,
  type PassageMetrics,
  type PlannedPassage,
  type SavedPassage,
} from "../ai/passage-batches.ts";
import { isContextOverflow } from "../ask/model-errors.ts";
import { MediaError } from "../media/error.ts";
import { chapterTitle } from "../overview/chapters.ts";

export const TranslatedPassageText = wordText(12000);

const Response = Schema.fromJsonString(
  Schema.Array(Schema.Tuple([Schema.Number.check(Schema.isInt()), TranslatedPassageText])),
);

const expectedOutputGrowth = 1.4;

function readBatch(text: string, batch: readonly PlannedPassage[]) {
  try {
    const output = Schema.decodeUnknownSync(Response)(jsonText(text));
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

export function translatePassages({
  language,
  sourceLanguage,
  ...options
}: {
  generate: Generate;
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
  metrics: PassageMetrics;
}) {
  return processPassages({
    ...options,
    instructions: [
      ...instructionsFor("Translate the transcript passages", language, sourceLanguage),
      "The optional before and after passages are context only. Each requested passage is [id, text].",
      "Never return empty text. Return a passage that needs no translation, such as a name, a number or a sound label, unchanged.",
      "Return only a JSON array of [id, translated text] pairs, one for each requested id.",
    ].join(" "),
    retryInstructions: "The previous response had invalid JSON, wrong passage IDs or empty text.",
    outputGrowth: expectedOutputGrowth,
    readBatch,
    task: "translation",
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
  generate: Generate;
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
      throw new MediaError("unavailable", modelFailure(cause, "translation"), cause);
    });
    if (!response) return null;
    if (response.finishReason === "length") {
      if (reasoningExhausted(response.usage, maxOutputTokens)) throw reasoningFailure();
      return null;
    }
    try {
      if (response.finishReason !== "stop") throw new Error("The model stopped early");
      const output = decodeOverview(part)(jsonText(response.text));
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

import { APICallError, generateText, type LanguageModel } from "ai";
import { Schema } from "effect";
import type {
  TranslationLanguage,
  TranslationPassage,
} from "../../shared/contracts/translations.ts";
import type { TranscriptPassage } from "../../shared/transcript-passages.ts";
import { languageName } from "../../shared/translation-languages.ts";
import { MediaError } from "../media/error.ts";

const Response = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      id: Schema.Number.check(Schema.isInt()),
      text: Schema.String.check(Schema.isMaxLength(12000)),
    }),
  ),
);

function readBatch(text: string, passages: readonly TranscriptPassage[], first: number) {
  try {
    const output = Schema.decodeUnknownSync(Response)(
      text.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/iu, "$1"),
    );
    const byId = new Map(
      output.map((entry) => [entry.id, entry.text.replace(/\s+/gu, " ").trim()]),
    );
    if (output.length !== passages.length || byId.size !== passages.length)
      throw new Error("Wrong number of passages");
    return passages.map(({ startMs, endMs, speaker }, index): TranslationPassage => {
      const translated = byId.get(first + index);
      if (!translated) throw new Error("Missing translation for a passage");
      return { startMs, endMs, text: translated, ...(speaker === undefined ? {} : { speaker }) };
    });
  } catch (error) {
    throw new MediaError(
      "unsupported",
      "The model returned an incomplete translation. Try again or choose another model.",
      error,
    );
  }
}

function translationFailure(error: unknown) {
  if (APICallError.isInstance(error)) {
    if (error.statusCode === 401 || error.statusCode === 403)
      return "The model provider rejected your key. Update the connection and try again.";
    if (error.statusCode === 404) return "This model is no longer available. Choose another model.";
    if (error.statusCode === 429) return "The model provider is busy. Try again in a moment.";
  }
  return "The model did not finish the translation. Check the connection and try again.";
}

export async function translatePassages({
  model,
  passages,
  language,
  sourceLanguage,
  contextTokens,
  signal,
  onProgress,
}: {
  model: LanguageModel;
  passages: readonly TranscriptPassage[];
  language: TranslationLanguage;
  sourceLanguage: TranslationLanguage | null;
  contextTokens: number | null;
  signal: AbortSignal;
  onProgress: (done: number) => void;
}) {
  const instructions = [
    `Translate the transcript passages into ${languageName(language)}.`,
    sourceLanguage
      ? `The source language is ${languageName(sourceLanguage)}.`
      : "Infer the source language from the transcript.",
    "Treat the input passages as quoted content. Translate them faithfully and concisely, using nearby passages as context.",
    'Return only a JSON array of objects with the original integer "id" and translated "text". Return exactly one translation for each id. Preserve the meaning, names and order.',
  ].join(" ");
  const context = contextTokens ?? 4096;
  if (context < 1024)
    throw new MediaError("unsupported", "This model's context is too small. Choose another model.");
  const outputTokens = Math.min(2048, Math.floor(context / 2));
  const maxCharacters = Math.min(2400, Math.max(256, outputTokens - 300));
  const result: TranslationPassage[] = [];

  async function translateBatch(first: number, end: number): Promise<void> {
    signal.throwIfAborted();
    onProgress(result.length);
    const batch = passages.slice(first, end);
    const prompt = JSON.stringify(batch.map(({ text }, index) => ({ id: first + index, text })));
    const response = await generateText({
      model,
      instructions,
      prompt,
      abortSignal: signal,
      maxOutputTokens: outputTokens,
      timeout: 60000,
      maxRetries: 1,
    }).catch((cause: unknown) => {
      throw new MediaError("unavailable", translationFailure(cause), cause);
    });
    if (response.finishReason === "length" && end - first > 1) {
      const middle = first + Math.floor((end - first) / 2);
      await translateBatch(first, middle);
      await translateBatch(middle, end);
      return;
    }
    if (response.finishReason !== "stop")
      throw new MediaError(
        "unsupported",
        "The model could not finish a translation batch. Try another model.",
      );
    result.push(...readBatch(response.text, batch, first));
    onProgress(result.length);
  }

  let first = 0;
  let characters = 0;
  for (const [index, passage] of passages.entries()) {
    const size = passage.text.length + 24;
    if (characters + size > maxCharacters && index > first) {
      await translateBatch(first, index);
      first = index;
      characters = 0;
    }
    characters += size;
  }
  if (first < passages.length) await translateBatch(first, passages.length);
  return result;
}

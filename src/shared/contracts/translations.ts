import { Schema } from "effect";
import { ModelChoice } from "./ask.ts";
import { SpeakerId, TranscriptSpeaker } from "./transcriptions.ts";

const Count = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));

export const translationLanguages = [
  "ar",
  "bg",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "et",
  "fi",
  "fr",
  "he",
  "hi",
  "hr",
  "hu",
  "id",
  "it",
  "ja",
  "ko",
  "lt",
  "lv",
  "mt",
  "nl",
  "no",
  "pl",
  "pt",
  "ro",
  "ru",
  "sk",
  "sl",
  "sv",
  "th",
  "tr",
  "uk",
  "vi",
  "zh",
] as const;
export const TranslationLanguage = Schema.Literals(translationLanguages);
export type TranslationLanguage = typeof TranslationLanguage.Type;

export const TranslationRequest = Schema.Struct({
  revision: Count,
  language: TranslationLanguage,
  sourceLanguage: Schema.NullOr(TranslationLanguage),
  model: ModelChoice,
});
export type TranslationRequest = typeof TranslationRequest.Type;

export const translationStates = [
  "queued",
  "running",
  "completed",
  "failed",
  "interrupted",
  "cancelled",
] as const;

export const TranslationStatus = Schema.Struct({
  language: TranslationLanguage,
  status: Schema.Literals(translationStates),
  revision: Count,
  resultRevision: Schema.NullOr(Count),
  done: Count,
  total: Count,
  error: Schema.NullOr(Schema.String),
});
export type TranslationStatus = typeof TranslationStatus.Type;
export const TranslationList = Schema.Array(TranslationStatus);

export const TranslationPassage = Schema.Struct({
  startMs: Count,
  endMs: Count,
  text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(12000)),
  speaker: Schema.optional(SpeakerId),
});
export type TranslationPassage = typeof TranslationPassage.Type;

export const TranslationResult = Schema.Struct({
  language: TranslationLanguage,
  revision: Count,
  passages: Schema.Array(TranslationPassage),
  speakers: Schema.Array(TranscriptSpeaker),
});
export type TranslationResult = typeof TranslationResult.Type;

export const translationActive = ({ status }: TranslationStatus) =>
  status === "queued" || status === "running";

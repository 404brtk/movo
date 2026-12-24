import { Schema } from "effect";
import { ModelChoice } from "./ask.ts";
import { translationLanguages, TranslationLanguage } from "./languages.ts";
import {
  ChapterId,
  ChapterTitle,
  lineText,
  maxKeyPointCharacters,
  maxSummaryCharacters,
  paragraphsText,
} from "./overview.ts";
import { SpeakerId, Transcript } from "./transcriptions.ts";

const Count = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));
const Timestamp = Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0));

export const TranslationRequest = Schema.Struct({
  sourceRevision: Count,
  language: TranslationLanguage,
  sourceLanguage: Schema.NullOr(TranslationLanguage),
  model: ModelChoice,
  fresh: Schema.Boolean,
});
export type TranslationRequest = typeof TranslationRequest.Type;

export const TranslationCancel = Schema.Struct({ attempt: Schema.String.check(Schema.isUUID(4)) });

export const translationStates = [
  "queued",
  "running",
  "completed",
  "failed",
  "interrupted",
  "cancelled",
] as const;
export const translationScopes = ["all", "overview"] as const;
export type TranslationScope = (typeof translationScopes)[number];

export const TranslationStaleness = Schema.Struct({
  passages: Count,
  summary: Schema.Boolean,
  chapters: Count,
});
export type TranslationStaleness = typeof TranslationStaleness.Type;

export const TranslationStatus = Schema.Struct({
  language: TranslationLanguage,
  sourceLanguage: Schema.NullOr(TranslationLanguage),
  status: Schema.Literals(translationStates),
  scope: Schema.Literals(translationScopes),
  attempt: Schema.String,
  modelName: Schema.String,
  done: Count,
  total: Count,
  error: Schema.NullOr(Schema.String),
  revision: Schema.NullOr(Count),
  translatedAt: Schema.NullOr(Timestamp),
  translatedBy: Schema.NullOr(Schema.String),
  summaryError: Schema.NullOr(Schema.String),
  stale: Schema.NullOr(TranslationStaleness),
});
export type TranslationStatus = typeof TranslationStatus.Type;
export const TranslationList = Schema.Array(TranslationStatus);

export const TranslatedSummaryText = paragraphsText(maxSummaryCharacters * 2);
export const TranslatedKeyPointText = lineText(maxKeyPointCharacters * 2);

export const TranslatedSummary = Schema.Struct({
  text: TranslatedSummaryText,
  keyPoints: Schema.Array(Schema.Struct({ startMs: Count, text: TranslatedKeyPointText })),
});
export type TranslatedSummary = typeof TranslatedSummary.Type;

export const TranslatedChapter = Schema.Struct({ id: ChapterId, title: ChapterTitle });
export type TranslatedChapter = typeof TranslatedChapter.Type;

const TranslatedOriginal = Schema.Struct({
  startMs: Count,
  endMs: Count,
  speaker: Schema.optionalKey(SpeakerId),
  text: Schema.NullOr(Schema.String),
});

export const TranslationView = Schema.Struct({
  language: TranslationLanguage,
  revision: Count,
  resultRevision: Count,
  transcript: Transcript,
  summary: Schema.NullOr(TranslatedSummary),
  summarySourceAt: Schema.NullOr(Timestamp),
  chapters: Schema.Array(TranslatedChapter),
  originals: Schema.Array(TranslatedOriginal),
});
export type TranslationView = typeof TranslationView.Type;

export const TranslatedSummaryEdit = Schema.Struct({
  text: TranslatedSummaryText,
  keyPoints: Schema.Array(TranslatedKeyPointText),
});
export type TranslatedSummaryEdit = typeof TranslatedSummaryEdit.Type;

export const translationActive = ({ status }: Pick<TranslationStatus, "status">) =>
  status === "queued" || status === "running";

export const transcriptVersions = ["original", ...translationLanguages] as const;
export type TranscriptVersion = (typeof transcriptVersions)[number];

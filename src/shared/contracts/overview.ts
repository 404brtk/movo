import { Schema } from "effect";
import { failureKinds } from "./ask.ts";
import { TranslationLanguage, translationLanguages } from "./languages.ts";

export const maxSummaryCharacters = 4000;
export const maxKeyPoints = 12;
export const maxKeyPointCharacters = 300;
export const maxChapterTitleCharacters = 120;
export const maxChapters = 200;
export const summarySources = ["model", "edited"] as const;
export const chaptersSources = ["site", "model", "manual"] as const;
export const overviewScopes = ["all", "summary", "chapters"] as const;

const Milliseconds = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));
const Timestamp = Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0));
const Places = Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0));
export const lineText = (maximum: number) =>
  Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maximum),
    Schema.isPattern(/\S/u),
    Schema.isPattern(/^[^\p{Cc}]+$/u),
  );

export const ChapterTitle = lineText(maxChapterTitleCharacters);
export const KeyPointText = lineText(maxKeyPointCharacters);
export const paragraphsText = (maximum: number) =>
  Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maximum),
    Schema.isPattern(/\S/u),
    Schema.isPattern(/^(?:[^\p{Cc}]|\n)+$/u),
  );
export const SummaryText = paragraphsText(maxSummaryCharacters);
export const ChapterId = Schema.String.check(Schema.isUUID(4));
export const OverviewScope = Schema.Literals(overviewScopes);
export type OverviewScope = typeof OverviewScope.Type;
export type ChaptersSource = (typeof chaptersSources)[number];

export const KeyPoint = Schema.Struct({ startMs: Milliseconds, text: KeyPointText });
export type KeyPoint = typeof KeyPoint.Type;
export const Chapter = Schema.Struct({ id: ChapterId, startMs: Milliseconds, title: ChapterTitle });
export type Chapter = typeof Chapter.Type;

export const RecordingSummary = Schema.Struct({
  text: SummaryText,
  keyPoints: Schema.Array(KeyPoint),
  source: Schema.Literals(summarySources),
  modelName: Schema.NullOr(Schema.String),
  updatedAt: Timestamp,
});
export type RecordingSummary = typeof RecordingSummary.Type;

export const RecordingOverview = Schema.Struct({
  summary: Schema.NullOr(RecordingSummary),
  stale: Schema.NullOr(
    Schema.Union([
      Schema.Struct({ reason: Schema.Literal("transcribed-again") }),
      Schema.Struct({ reason: Schema.Literal("unverified") }),
      Schema.Struct({ reason: Schema.Literal("changed"), places: Schema.NullOr(Places) }),
    ]),
  ),
  chapters: Schema.Array(Chapter),
  chaptersSource: Schema.NullOr(Schema.Literals(chaptersSources)),
  writing: Schema.NullOr(
    Schema.Struct({
      scope: OverviewScope,
      part: Schema.NullOr(Milliseconds),
      parts: Schema.NullOr(Milliseconds),
    }),
  ),
  failure: Schema.NullOr(
    Schema.Struct({
      scope: OverviewScope,
      message: Schema.String,
      kind: Schema.Literals(failureKinds),
    }),
  ),
});
export type RecordingOverview = typeof RecordingOverview.Type;

export const OverviewWriteRequest = Schema.Struct({ scope: OverviewScope });
export const SummaryEdit = Schema.Struct({
  text: SummaryText,
  keyPoints: Schema.Array(KeyPoint).check(Schema.isMaxLength(maxKeyPoints)),
});
export type SummaryEdit = typeof SummaryEdit.Type;
export const ChapterTranslation = Schema.Struct({
  language: TranslationLanguage,
  title: ChapterTitle,
  sourceTitle: ChapterTitle,
});
export type ChapterTranslation = typeof ChapterTranslation.Type;
export const ChapterCreate = Schema.Struct({
  id: Schema.optional(ChapterId),
  startMs: Milliseconds,
  title: ChapterTitle,
  translations: Schema.optional(
    Schema.Array(ChapterTranslation).check(Schema.isMaxLength(translationLanguages.length)),
  ),
});
export type ChapterCreate = typeof ChapterCreate.Type;
export const ChapterRemoval = Schema.Struct({
  overview: RecordingOverview,
  removed: ChapterCreate,
});
export type ChapterRemoval = typeof ChapterRemoval.Type;
export const ChapterUpdate = Schema.Struct({
  startMs: Schema.optional(Milliseconds),
  title: Schema.optional(ChapterTitle),
}).check(
  Schema.makeFilter(
    (update) =>
      update.startMs !== undefined || update.title !== undefined || "Change the time or title.",
  ),
);
export type ChapterUpdate = typeof ChapterUpdate.Type;

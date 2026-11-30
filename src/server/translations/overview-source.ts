import { and, asc, eq } from "drizzle-orm";
import type { TranslationLanguage } from "../../shared/contracts/languages.ts";
import type { AppDatabase } from "../db/database.ts";
import { recordingChapters, recordingOverviews } from "../overview/overview.schema.ts";
import { translationChapters } from "./translations.schema.ts";

export function readOverview(database: Pick<AppDatabase, "select">, mediaId: string) {
  const overview = database
    .select({
      summary: recordingOverviews.summary,
      keyPoints: recordingOverviews.keyPoints,
      summaryUpdatedAt: recordingOverviews.summaryUpdatedAt,
    })
    .from(recordingOverviews)
    .where(eq(recordingOverviews.mediaId, mediaId))
    .get();
  const chapters = database
    .select({ id: recordingChapters.id, title: recordingChapters.title })
    .from(recordingChapters)
    .where(eq(recordingChapters.mediaId, mediaId))
    .orderBy(asc(recordingChapters.startMs))
    .all();
  const summary = overview?.summary ?? null;
  return {
    summary,
    keyPoints: summary === null ? [] : (overview?.keyPoints ?? []),
    summaryUpdatedAt: summary === null ? null : (overview?.summaryUpdatedAt ?? null),
    chapters,
  };
}

export type OverviewSnapshot = ReturnType<typeof readOverview>;

export const translatedChapterRows = (
  database: Pick<AppDatabase, "select">,
  mediaId: string,
  language: TranslationLanguage,
) =>
  new Map(
    database
      .select({
        chapterId: translationChapters.chapterId,
        title: translationChapters.title,
        sourceTitle: translationChapters.sourceTitle,
      })
      .from(translationChapters)
      .where(
        and(eq(translationChapters.mediaId, mediaId), eq(translationChapters.language, language)),
      )
      .all()
      .map((row) => [row.chapterId, row]),
  );

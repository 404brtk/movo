import { and, eq } from "drizzle-orm";
import { Schema } from "effect";
import type { ChapterTranslation } from "../../shared/contracts/overview.ts";
import type { Transcript } from "../../shared/contracts/transcriptions.ts";
import { TranslationView } from "../../shared/contracts/translations.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";
import { type TranslationLanguage } from "../../shared/contracts/languages.ts";
import type { AppDatabase } from "../db/database.ts";
import { MediaError } from "../media/error.ts";
import { setSearchTranslations } from "../media/search.ts";
import { recordingChapters } from "../overview/overview.schema.ts";
import { transcriptionJobs } from "../transcriptions/transcriptions.schema.ts";
import { translationChapters, translations } from "./translations.schema.ts";
import { translatedOriginals } from "./versions.ts";

type TranslationDatabase = Pick<
  AppDatabase,
  "select" | "update" | "insert" | "delete" | "run" | "all"
>;

export const forTranslation = (mediaId: string, language: TranslationLanguage) =>
  and(eq(translations.mediaId, mediaId), eq(translations.language, language));

export const translationRow = (
  database: Pick<AppDatabase, "select">,
  mediaId: string,
  language: TranslationLanguage,
) => database.select().from(translations).where(forTranslation(mediaId, language)).get();

export const sourceTranscript = (database: Pick<AppDatabase, "select">, mediaId: string) =>
  database
    .select({
      revision: transcriptionJobs.revision,
      transcript: transcriptionJobs.transcript,
    })
    .from(transcriptionJobs)
    .where(eq(transcriptionJobs.mediaId, mediaId))
    .get();

const missing = () => new MediaError("notFound", "This translation is not ready.");

export function translationView(
  database: Pick<AppDatabase, "select">,
  mediaId: string,
  language: TranslationLanguage,
) {
  const row = translationRow(database, mediaId, language);
  if (!row?.transcript) throw missing();
  const source = sourceTranscript(database, mediaId)?.transcript;
  const speakers = source?.speakers;
  const chapters = database
    .select({ id: translationChapters.chapterId, title: translationChapters.title })
    .from(translationChapters)
    .innerJoin(recordingChapters, eq(recordingChapters.id, translationChapters.chapterId))
    .where(
      and(eq(translationChapters.mediaId, mediaId), eq(translationChapters.language, language)),
    )
    .all();
  return Schema.decodeUnknownSync(TranslationView)({
    language,
    revision: row.revision,
    resultRevision: row.resultRevision,
    transcript: {
      language,
      words: row.transcript.words,
      ...(speakers?.length ? { speakers } : {}),
    },
    summary: row.summary === null ? null : { text: row.summary, keyPoints: row.keyPoints ?? [] },
    summarySourceAt: row.summary === null ? null : row.summarySourceAt,
    chapters,
    originals: translatedOriginals(
      row.sources ?? [],
      source ? transcriptPassages(source.words) : [],
    ),
  });
}

export function editableTranslation(
  database: Pick<AppDatabase, "select">,
  mediaId: string,
  language: TranslationLanguage,
) {
  const row = translationRow(database, mediaId, language);
  if (!row?.transcript) throw missing();
  if (row.scope === "all" && (row.status === "queued" || row.status === "running"))
    throw new MediaError(
      "conflict",
      "Wait for the translation to finish, or stop it, before editing it.",
    );
  return { transcript: row.transcript, revision: row.revision, resultRevision: row.resultRevision };
}

export function saveTranslatedTranscript(
  database: TranslationDatabase,
  mediaId: string,
  language: TranslationLanguage,
  transcript: Transcript,
  revision: number,
) {
  database
    .update(translations)
    .set({ transcript: { language, words: transcript.words }, revision })
    .where(forTranslation(mediaId, language))
    .run();
  setSearchTranslations(database, mediaId);
}

export function clearTranslatedSummaries(database: TranslationDatabase, mediaId: string) {
  database
    .update(translations)
    .set({ summary: null, keyPoints: null, summarySourceAt: null, summaryError: null })
    .where(eq(translations.mediaId, mediaId))
    .run();
  setSearchTranslations(database, mediaId);
}

function saveChapterTitle(
  database: TranslationDatabase,
  mediaId: string,
  chapterId: string,
  { language, title, sourceTitle }: ChapterTranslation,
) {
  database
    .insert(translationChapters)
    .values({ mediaId, language, chapterId, title, sourceTitle })
    .onConflictDoUpdate({
      target: [
        translationChapters.mediaId,
        translationChapters.language,
        translationChapters.chapterId,
      ],
      set: { title, sourceTitle },
    })
    .run();
}

export function setTranslatedChapter(
  database: TranslationDatabase,
  mediaId: string,
  language: TranslationLanguage,
  chapterId: string,
  title: string,
) {
  if (!translationRow(database, mediaId, language)?.transcript)
    throw new MediaError("notFound", "This translation no longer exists.");
  saveChapterTitle(database, mediaId, chapterId, { language, title, sourceTitle: title });
}

export const chapterTranslations = (
  database: Pick<AppDatabase, "select">,
  mediaId: string,
  chapterId: string,
): ChapterTranslation[] =>
  database
    .select({
      language: translationChapters.language,
      title: translationChapters.title,
      sourceTitle: translationChapters.sourceTitle,
    })
    .from(translationChapters)
    .where(
      and(eq(translationChapters.mediaId, mediaId), eq(translationChapters.chapterId, chapterId)),
    )
    .all();

export function restoreChapterTranslations(
  database: TranslationDatabase,
  mediaId: string,
  chapterId: string,
  titles: readonly ChapterTranslation[],
) {
  for (const title of titles)
    if (translationRow(database, mediaId, title.language)?.transcript)
      saveChapterTitle(database, mediaId, chapterId, title);
}

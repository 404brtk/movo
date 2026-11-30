import { infiniteQueryOptions, keepPreviousData, type QueryKey } from "@tanstack/react-query";
import type { TranslationLanguage } from "../../shared/contracts/languages.ts";
import {
  defaultHistoryPage,
  type PassageEdit,
  type TranscriptHistory,
  type TranscriptReplace,
  type TranscriptRestore,
} from "../../shared/contracts/transcriptions.ts";
import {
  editTranscript,
  editTranslation,
  readTranscriptChanges,
  readTranslationChanges,
  replaceInTranscript,
  replaceInTranslation,
  restoreTranscript,
  restoreTranslation,
  transcriptionOptions,
  translationOptions,
} from "./api.ts";

export interface VersionContent {
  revision: number;
  resultRevision: number;
}

export interface TranscriptVersion {
  mediaId: string;
  language: TranslationLanguage | null;
  queryKey: QueryKey;
  edit: (edit: PassageEdit) => Promise<VersionContent>;
  replace: (replace: TranscriptReplace) => Promise<VersionContent>;
  restore: (restore: TranscriptRestore) => Promise<VersionContent>;
  readChanges: (
    page: { limit: number; offset: number },
    signal?: AbortSignal | null,
  ) => Promise<TranscriptHistory>;
}

export const originalVersion = (mediaId: string): TranscriptVersion => ({
  mediaId,
  language: null,
  queryKey: transcriptionOptions(mediaId).queryKey,
  edit: (edit) => editTranscript(mediaId, edit),
  replace: (replace) => replaceInTranscript(mediaId, replace),
  restore: (restore) => restoreTranscript(mediaId, restore),
  readChanges: (page, signal) => readTranscriptChanges(mediaId, page, signal),
});

export const translatedVersion = (
  mediaId: string,
  language: TranslationLanguage,
): TranscriptVersion => ({
  mediaId,
  language,
  queryKey: translationOptions(mediaId, language).queryKey,
  edit: (edit) => editTranslation(mediaId, language, edit),
  replace: (replace) => replaceInTranslation(mediaId, language, replace),
  restore: (restore) => restoreTranslation(mediaId, language, restore),
  readChanges: (page, signal) => readTranslationChanges(mediaId, language, page, signal),
});

export const transcriptVersion = (mediaId: string, language: TranslationLanguage | null) =>
  language === null ? originalVersion(mediaId) : translatedVersion(mediaId, language);

export const versionHistoryOptions = (version: TranscriptVersion, revision: number) =>
  infiniteQueryOptions({
    queryKey: [...version.queryKey, "changes", revision],
    queryFn: ({ pageParam, signal }) =>
      version.readChanges({ limit: defaultHistoryPage, offset: pageParam }, signal),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((total, page) => total + page.changes.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
    placeholderData: keepPreviousData,
  });

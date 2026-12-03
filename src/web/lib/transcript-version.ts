import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  type QueryKey,
} from "@tanstack/react-query";
import type { TranslationLanguage } from "../../shared/contracts/languages.ts";
import {
  defaultHistoryPage,
  type ChangePlaces,
  type PassageEdit,
  type TranscriptHistory,
  type TranscriptReplace,
  type TranscriptRestore,
  type TranscriptUndo,
} from "../../shared/contracts/transcriptions.ts";
import {
  editTranscript,
  editTranslation,
  readTranscriptChangePlaces,
  readTranscriptChanges,
  readTranslationChangePlaces,
  readTranslationChanges,
  replaceInTranscript,
  replaceInTranslation,
  restoreTranscript,
  restoreTranslation,
  undoTranscriptChange,
  undoTranslationChange,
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
  undo: (undo: TranscriptUndo) => Promise<VersionContent>;
  readChanges: (
    page: { limit: number; offset: number },
    signal?: AbortSignal | null,
  ) => Promise<TranscriptHistory>;
  readPlaces: (revision: number, signal?: AbortSignal | null) => Promise<ChangePlaces>;
}

export const originalVersion = (mediaId: string): TranscriptVersion => ({
  mediaId,
  language: null,
  queryKey: transcriptionOptions(mediaId).queryKey,
  edit: (edit) => editTranscript(mediaId, edit),
  replace: (replace) => replaceInTranscript(mediaId, replace),
  restore: (restore) => restoreTranscript(mediaId, restore),
  undo: (undo) => undoTranscriptChange(mediaId, undo),
  readChanges: (page, signal) => readTranscriptChanges(mediaId, page, signal),
  readPlaces: (revision, signal) => readTranscriptChangePlaces(mediaId, revision, signal),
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
  undo: (undo) => undoTranslationChange(mediaId, language, undo),
  readChanges: (page, signal) => readTranslationChanges(mediaId, language, page, signal),
  readPlaces: (revision, signal) =>
    readTranslationChangePlaces(mediaId, language, revision, signal),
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

export const changePlacesOptions = (version: TranscriptVersion, revision: number) =>
  queryOptions({
    queryKey: [...version.queryKey, "change-places", revision],
    queryFn: ({ signal }) => version.readPlaces(revision, signal),
    staleTime: Infinity,
  });

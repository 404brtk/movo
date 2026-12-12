import { useTranslation } from "react-i18next";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { TranslationLanguage } from "../../shared/contracts/languages.ts";
import type { TranslationStatus, TranslationView } from "../../shared/contracts/translations.ts";
import { languageName } from "../lib/language-name.ts";
import { overviewOptions, translationOptions, translationsOptions } from "../lib/api.ts";

const storageKey = (mediaId: string) => `movo.recording-language.${mediaId}`;

function readRemembered(mediaId: string) {
  try {
    return localStorage.getItem(storageKey(mediaId));
  } catch {
    return null;
  }
}

export const languageOfMatch = (mediaId: string, language: TranslationLanguage | undefined) =>
  language ?? (readRemembered(mediaId) ? ("original" as const) : undefined);

function remember(mediaId: string, language: TranslationLanguage | null) {
  try {
    if (language) localStorage.setItem(storageKey(mediaId), language);
    else localStorage.removeItem(storageKey(mediaId));
  } catch {
    return;
  }
}

export interface TranslateRequest {
  language: TranslationLanguage | null;
  fresh: boolean;
}

export interface RecordingLanguage {
  mediaId: string;
  language: TranslationLanguage | null;
  originalLanguage: TranslationLanguage | null;
  nameOf: (language: TranslationLanguage | null) => string;
  translations: readonly TranslationStatus[];
  saved: readonly TranslationStatus[];
  statusOf: (language: TranslationLanguage) => TranslationStatus | undefined;
  view: TranslationView | undefined;
  viewError: Error | null;
  retryView: () => void;
  localize: <Chapter extends { id: string; title: string }>(
    chapters: readonly Chapter[],
  ) => readonly Chapter[];
  choose: (language: TranslationLanguage | null) => void;
  translate: (request: TranslateRequest) => void;
  translating: TranslateRequest | null;
  closeTranslate: () => void;
}

const RecordingLanguageContext = createContext<RecordingLanguage | null>(null);

export function useRecordingLanguage() {
  const context = useContext(RecordingLanguageContext);
  if (!context) throw new Error("useRecordingLanguage needs a RecordingLanguageProvider.");
  return context;
}

export function RecordingLanguageProvider({
  mediaId,
  requested,
  originalLanguage,
  onChoose,
  children,
}: {
  mediaId: string;
  requested: TranslationLanguage | null | undefined;
  originalLanguage: TranslationLanguage | null;
  onChoose: (language: TranslationLanguage | null) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation("recording");
  const list = useQuery(translationsOptions(mediaId));
  const translations = useMemo(() => list.data ?? [], [list.data]);
  const saved = useMemo(
    () => translations.filter((translation) => translation.revision !== null),
    [translations],
  );
  const [remembered, setRemembered] = useState(() => readRemembered(mediaId));
  const wanted =
    requested === undefined
      ? saved.find(({ language }) => language === remembered)?.language
      : requested;
  const language =
    wanted && (list.isPending || saved.some((translation) => translation.language === wanted))
      ? wanted
      : null;
  const view = useQuery(translationOptions(mediaId, language));
  const refetchView = view.refetch;
  const reading = translations.find((translation) => translation.language === language);
  const published = reading
    ? `${reading.revision}:${reading.status}:${reading.summaryError}:${reading.stale?.chapters}`
    : null;
  const { refetch } = view;
  useEffect(() => {
    if (published) void refetch();
  }, [published, refetch]);
  const client = useQueryClient();
  const writingSummary = useQuery({
    ...overviewOptions(mediaId),
    select: (overview) => overview.writing !== null,
  }).data;
  useEffect(() => {
    if (writingSummary === false)
      void client.invalidateQueries({ queryKey: translationsOptions(mediaId).queryKey });
  }, [writingSummary, client, mediaId]);
  const [translating, setTranslating] = useState<TranslateRequest | null>(null);
  const choose = useCallback(
    (next: TranslationLanguage | null) => {
      remember(mediaId, next);
      setRemembered(next);
      onChoose(next);
    },
    [mediaId, onChoose],
  );
  const originalName = originalLanguage ? languageName(originalLanguage) : t("original");
  const value = useMemo<RecordingLanguage>(
    () => ({
      mediaId,
      language,
      originalLanguage,
      nameOf: (code) => (code ? languageName(code) : originalName),
      translations,
      saved,
      statusOf: (code) => translations.find((translation) => translation.language === code),
      view: language ? view.data : undefined,
      viewError: language ? view.error : null,
      retryView: () => void refetchView(),
      localize: (chapters) => {
        const titles = new Map(
          (language ? view.data?.chapters : undefined)?.map(({ id, title }) => [id, title]),
        );
        if (
          !chapters.some((chapter) => (titles.get(chapter.id) ?? chapter.title) !== chapter.title)
        )
          return chapters;
        return chapters.map((chapter) => {
          const title = titles.get(chapter.id);
          return title === undefined || title === chapter.title ? chapter : { ...chapter, title };
        });
      },
      choose,
      translate: setTranslating,
      translating,
      closeTranslate: () => setTranslating(null),
    }),
    [
      mediaId,
      language,
      originalLanguage,
      originalName,
      translations,
      saved,
      view.data,
      view.error,
      refetchView,
      choose,
      translating,
    ],
  );
  return <RecordingLanguageContext value={value}>{children}</RecordingLanguageContext>;
}

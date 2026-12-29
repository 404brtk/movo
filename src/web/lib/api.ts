import { requestError } from "./errors.ts";
import i18n, { interfaceLanguage } from "../i18n.ts";
import { Result, Schema } from "effect";
import { hc } from "hono/client";
import {
  infiniteQueryOptions,
  keepPreviousData,
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/react-query";
import type { AppType } from "../../server/http/app.ts";
import { Activity } from "../../shared/contracts/activity.ts";
import { OnboardingStatus } from "../../shared/contracts/onboarding.ts";
import { importNative, type ImportFile } from "./desktop-media.ts";
import { correctionActive, CorrectionView } from "../../shared/contracts/corrections.ts";
import {
  AiConnection,
  AiConnectionList,
  AiModelList,
  ChatDetail,
  ChatList,
  DefaultModel,
  LocalServerList,
  ModelChoice,
  type ChatScope,
  type ConnectRequest,
  type Passage,
} from "../../shared/contracts/ask.ts";
import {
  DictionaryList,
  DictionaryPreview,
  DictionarySaveResult,
  type DictionaryPreviewRequest,
  type DictionarySave,
} from "../../shared/contracts/dictionary.ts";
import { LibraryList, type LibraryQuery } from "../../shared/contracts/library.ts";
import {
  type MeaningIndex,
  type SearchByMeaningChoice,
  SearchByMeaningStatus,
} from "../../shared/contracts/search-by-meaning.ts";
import {
  ChapterRemoval,
  RecordingOverview,
  type ChapterCreate,
  type ChapterUpdate,
  type OverviewScope,
  type SummaryEdit,
} from "../../shared/contracts/overview.ts";
import {
  ApiErrorResponse,
  maxImportBytes,
  MediaItem,
  MediaDeletion,
  MediaList,
  type ChangeRecordingTags,
} from "../../shared/contracts/media.ts";
import {
  Tag,
  tagIdList,
  TagList,
  type CreateTag,
  type UpdateTag,
} from "../../shared/contracts/tags.ts";
import {
  activeInstallationPhases,
  MediaToolsStatus,
  type ToolInstallation,
  YtdlpStatus,
} from "../../shared/contracts/media-tools.ts";
import {
  DownloadCollectionPage,
  DownloadJob,
  DownloadJobList,
  DownloadPreview,
  type DownloadRequest,
} from "../../shared/contracts/downloads.ts";
import {
  activeModelPhases,
  ModelCatalog,
  ModelStatus,
  CorrectionSetting,
  SpeakerLabels,
  TranscriptionModelChoice,
} from "../../shared/contracts/models.ts";
import {
  TranscriptHistory,
  ChangePlaces,
  TranscriptionJob,
  TranscriptionStatus,
  type TranscriptionRetry,
  type PassageEdit,
  type SpeakerAssignment,
  type SpeakerMerge,
  type SpeakerRename,
  type TranscriptExportFormat,
  type TranscriptExportOptions,
  type TranscriptReplace,
  type TranscriptRestore,
  type TranscriptUndo,
} from "../../shared/contracts/transcriptions.ts";
import {
  TranslationList,
  TranslationStatus,
  TranslationView,
  translationActive,
  type TranslatedSummaryEdit,
  type TranslationRequest,
} from "../../shared/contracts/translations.ts";
import type { TranslationLanguage } from "../../shared/contracts/languages.ts";

const client = hc<AppType>("/");
const jsonBody = (body: unknown) => ({
  init: { body: JSON.stringify(body), headers: { "content-type": "application/json" } },
});

type ApiProblem =
  | typeof ApiErrorResponse.Type
  | "network"
  | "response"
  | "http"
  | "invalid"
  | "empty"
  | "fileLarge";

export class ApiError extends Error {
  readonly problem: ApiProblem;
  readonly status: number;

  constructor(status: number, problem: ApiProblem, cause?: unknown) {
    super(undefined, { cause });
    this.problem = problem;
    this.name = "ApiError";
    this.status = status;
  }

  override get message() {
    const problem = this.problem;
    return typeof problem === "string"
      ? i18n.t(problem, { ns: "errors", status: this.status })
      : requestError(problem.error, problem.code, problem.parameters);
  }
}

async function readResponse<S extends Schema.ConstraintDecoder<unknown>>(
  request: Promise<Response>,
  schema: S,
): Promise<S["Type"]> {
  let response: Response;
  try {
    response = await request;
  } catch (cause) {
    throw new ApiError(0, "network", cause);
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch (cause) {
    throw new ApiError(response.status, "response", cause);
  }
  if (!response.ok) {
    const error = Schema.decodeUnknownResult(ApiErrorResponse)(payload);
    throw new ApiError(response.status, Result.isSuccess(error) ? error.success : "http");
  }
  const result = Schema.decodeUnknownResult(schema)(payload);
  if (Result.isFailure(result)) throw new ApiError(response.status, "invalid", result.failure);
  return result.success;
}

export const mediaRecordingsKey = ["media"] as const;
export const mediaListKey = [...mediaRecordingsKey, "list"] as const;

export const mediaListOptions = (query: LibraryQuery) =>
  queryOptions({
    queryKey: [...mediaListKey, query],
    queryFn: ({ signal }) =>
      readResponse(client.api.media.$get({ query }, { init: { signal } }), LibraryList),
    placeholderData: keepPreviousData,
    refetchInterval: (listing) =>
      listing.state.data?.transcribing || indexingByMeaning(listing.state.data?.searchByMeaning)
        ? 2000
        : false,
    retry: false,
  });

const indexingByMeaning = (index: MeaningIndex | undefined) =>
  index !== undefined && index.error === null && index.indexed < index.total;

export const searchByMeaningKey = ["search-by-meaning"] as const;
export const searchByMeaningOptions = queryOptions({
  queryKey: searchByMeaningKey,
  queryFn: ({ signal }) =>
    readResponse(
      client.api["search-by-meaning"].$get({}, { init: { signal } }),
      SearchByMeaningStatus,
    ),
  refetchInterval: (query) =>
    query.state.data?.enabled && indexingByMeaning(query.state.data) ? 2000 : false,
  retry: false,
});
export const chooseSearchByMeaning = (choice: SearchByMeaningChoice) =>
  readResponse(client.api["search-by-meaning"].$put({}, jsonBody(choice)), SearchByMeaningStatus);

export const mediaItemOptions = (id: string) =>
  queryOptions({
    queryKey: [...mediaRecordingsKey, id],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.media[":id"].$get({ param: { id } }, { init: { signal } }),
        MediaItem,
      ),
    retry: false,
  });

const pollWhileInstalling = (query: {
  state: { data?: { installation: ToolInstallation } | undefined };
}) =>
  activeInstallationPhases.includes(query.state.data?.installation.phase ?? "") ? 1000 : false;

export const mediaToolsOptions = queryOptions({
  queryKey: ["media-tools"],
  queryFn: ({ signal }) =>
    readResponse(client.api["media-tools"].$get({}, { init: { signal } }), MediaToolsStatus),
  refetchInterval: pollWhileInstalling,
  retry: false,
});

export function installMediaTools() {
  return readResponse(client.api["media-tools"].install.$post(), MediaToolsStatus);
}

export function removeMediaTools() {
  return readResponse(client.api["media-tools"].$delete(), MediaToolsStatus);
}

export const ytdlpOptions = queryOptions({
  queryKey: ["ytdlp"],
  queryFn: ({ signal }) =>
    readResponse(client.api.ytdlp.$get({}, { init: { signal } }), YtdlpStatus),
  refetchInterval: pollWhileInstalling,
  retry: false,
});

export function installYtdlp() {
  return readResponse(client.api.ytdlp.install.$post(), YtdlpStatus);
}

export function removeYtdlp() {
  return readResponse(client.api.ytdlp.$delete(), YtdlpStatus);
}

export async function importMedia(
  file: ImportFile,
  {
    transcribe,
    tagIds,
    signal,
  }: { transcribe: boolean; tagIds: readonly string[]; signal: AbortSignal },
) {
  const tags = tagIdList(tagIds);
  if (file.size === 0) throw new ApiError(400, "empty");
  if (file.size > maxImportBytes) throw new ApiError(413, "fileLarge");
  if ("token" in file) {
    const result = await importNative(file.token, transcribe, tagIds, signal);
    if ("error" in result) throw new ApiError(result.rejected ? 400 : 500, result);
    return result.item;
  }
  return readResponse(
    client.api.media.$post(
      {
        query: {
          ...(transcribe ? { transcribe: "true" as const } : {}),
          ...(tags ? { tags } : {}),
        },
      },
      {
        init: {
          body: file,
          signal,
          headers: { "x-file-name": encodeURIComponent(file.name) },
        },
      },
    ),
    MediaItem,
  );
}

export const mediaFileUrl = (id: string) => `/api/media/${encodeURIComponent(id)}/file`;
export const renameMedia = (id: string, title: string) =>
  readResponse(client.api.media[":id"].$patch({ param: { id } }, jsonBody({ title })), MediaItem);
export const pinMedia = (id: string, pinned: boolean) =>
  readResponse(
    pinned
      ? client.api.media[":id"].pin.$put({ param: { id } })
      : client.api.media[":id"].pin.$delete({ param: { id } }),
    MediaItem,
  );
export const deleteMedia = (id: string) =>
  readResponse(client.api.media[":id"].$delete({ param: { id } }), MediaDeletion);
export const removeMediaFile = (id: string) =>
  readResponse(client.api.media[":id"].file.$delete({ param: { id } }), MediaDeletion);
export const transcriptionExportUrl = (
  id: string,
  format: TranscriptExportFormat,
  { speakers, timestamps }: TranscriptExportOptions,
  language: TranslationLanguage | null,
) =>
  `/api/media/${encodeURIComponent(id)}/transcription/export/${format}?${new URLSearchParams({
    speakers,
    timestamps: String(timestamps),
    labels: interfaceLanguage(),
    ...(language ? { language } : {}),
  })}`;

export const tagsOptions = queryOptions({
  queryKey: ["tags"],
  queryFn: ({ signal }) => readResponse(client.api.tags.$get({}, { init: { signal } }), TagList),
  retry: false,
});
export function cacheImportedItem(queryClient: QueryClient, item: MediaItem) {
  queryClient.setQueryData(mediaItemOptions(item.id).queryKey, item);
  void queryClient.invalidateQueries({ queryKey: mediaListKey });
  if (item.tags.length > 0) void queryClient.invalidateQueries({ queryKey: tagsOptions.queryKey });
}
export const createTag = (request: CreateTag) =>
  readResponse(client.api.tags.$post({}, jsonBody(request)), Tag);
export const updateTag = (id: string, change: UpdateTag) =>
  readResponse(client.api.tags[":id"].$patch({ param: { id } }, jsonBody(change)), Tag);
export const deleteTag = (id: string) =>
  readResponse(client.api.tags[":id"].$delete({ param: { id } }), Tag);
export const changeRecordingTags = (request: ChangeRecordingTags) =>
  readResponse(client.api.media.tags.$post({}, jsonBody(request)), MediaList);

export const modelsOptions = queryOptions({
  queryKey: ["models"],
  queryFn: ({ signal }) =>
    readResponse(client.api.models.$get({}, { init: { signal } }), ModelCatalog),
  refetchInterval: (query) =>
    query.state.data?.models.some((model) => activeModelPhases.includes(model.installation.phase))
      ? 1000
      : false,
  retry: false,
});
export const installModel = (id: string) =>
  readResponse(client.api.models[":id"].install.$post({ param: { id } }), ModelStatus);
export const cancelModelInstallation = (id: string) =>
  readResponse(client.api.models[":id"].cancel.$post({ param: { id } }), ModelStatus);
export const chooseCorrection = (choice: CorrectionSetting) =>
  readResponse(client.api.models.correction.$put({}, jsonBody(choice)), CorrectionSetting);
export const chooseTranscriptionModel = (choice: TranscriptionModelChoice) =>
  readResponse(
    client.api.models.transcription.$put({}, jsonBody(choice)),
    TranscriptionModelChoice,
  );
export const chooseSpeakerLabels = (choice: SpeakerLabels) =>
  readResponse(client.api.models["speaker-labels"].$put({}, jsonBody(choice)), SpeakerLabels);

export const onboardingOptions = queryOptions({
  queryKey: ["onboarding"],
  queryFn: ({ signal }) =>
    readResponse(client.api.onboarding.$get({}, { init: { signal } }), OnboardingStatus),
  staleTime: Infinity,
  retry: 2,
  retryDelay: (attempt) => Math.min(250 * 2 ** attempt, 1000),
});
export const completeOnboarding = () =>
  readResponse(client.api.onboarding.complete.$post(), OnboardingStatus);

export const activityOptions = queryOptions({
  queryKey: ["activity"],
  queryFn: ({ signal }) =>
    readResponse(client.api.activity.$get({}, { init: { signal } }), Activity),
  staleTime: 0,
  retry: false,
});

export const downloadsOptions = queryOptions({
  queryKey: ["downloads"],
  queryFn: ({ signal }) =>
    readResponse(client.api.downloads.$get({}, { init: { signal } }), DownloadJobList),
  refetchInterval: (query) =>
    query.state.data?.some((job) => job.status === "queued" || job.status === "running")
      ? 1000
      : false,
  retry: false,
});

export const downloadPreviewKey = ["download-preview"] as const;

export const previewOptions = (url: string) =>
  queryOptions({
    queryKey: [...downloadPreviewKey, url],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.downloads.preview.$post(
          {},
          {
            init: {
              signal,
              body: JSON.stringify({ url }),
              headers: { "content-type": "application/json" },
            },
          },
        ),
        DownloadPreview,
      ),
    enabled: Boolean(url),
    staleTime: Infinity,
    retry: false,
  });

export const collectionOptions = (url: string) =>
  infiniteQueryOptions({
    queryKey: ["download-collection", url],
    queryFn: ({ pageParam, signal }) =>
      readResponse(
        client.api.downloads.collection.$post(
          {},
          { init: { ...jsonBody({ url, cursor: pageParam ?? undefined }).init, signal } },
        ),
        DownloadCollectionPage,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: Infinity,
    retry: false,
  });

export const enqueueDownload = (request: DownloadRequest) =>
  readResponse(client.api.downloads.$post({}, jsonBody(request)), DownloadJobList);
export const cancelDownload = (id: string) =>
  readResponse(client.api.downloads[":id"].cancel.$post({ param: { id } }), DownloadJob);
export const retryDownload = (id: string) =>
  readResponse(client.api.downloads[":id"].retry.$post({ param: { id } }), DownloadJob);
export const removeDownload = (id: string) =>
  readResponse(client.api.downloads[":id"].$delete({ param: { id } }), DownloadJobList);
export const clearDownloads = () => readResponse(client.api.downloads.$delete(), DownloadJobList);

export const transcriptionOptions = (id: string) =>
  queryOptions({
    queryKey: ["transcription", id],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.media[":id"].transcription.$get({ param: { id } }, { init: { signal } }),
        TranscriptionStatus,
      ),
    refetchInterval: (query) =>
      ["queued", "running"].includes(query.state.data?.status ?? "") ? 1000 : false,
    retry: false,
  });
export const overviewOptions = (id: string) =>
  queryOptions({
    queryKey: ["overview", id],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.media[":id"].overview.$get({ param: { id } }, { init: { signal } }),
        RecordingOverview,
      ),
    refetchInterval: (query) => (query.state.data?.writing ? 1000 : false),
    retry: false,
  });
export const writeOverview = (id: string, scope: OverviewScope) =>
  readResponse(
    client.api.media[":id"].overview.write.$post({ param: { id } }, jsonBody({ scope })),
    RecordingOverview,
  );
export const stopOverview = (id: string) =>
  readResponse(client.api.media[":id"].overview.stop.$post({ param: { id } }), RecordingOverview);
export const editSummary = (id: string, edit: SummaryEdit) =>
  readResponse(
    client.api.media[":id"].summary.$put({ param: { id } }, jsonBody(edit)),
    RecordingOverview,
  );
export const deleteSummary = (id: string) =>
  readResponse(client.api.media[":id"].summary.$delete({ param: { id } }), RecordingOverview);
const languageQuery = (language: TranslationLanguage | null) => (language ? { language } : {});
export const createChapter = (
  id: string,
  chapter: ChapterCreate,
  language: TranslationLanguage | null = null,
) =>
  readResponse(
    client.api.media[":id"].chapters.$post(
      { param: { id }, query: languageQuery(language) },
      jsonBody(chapter),
    ),
    RecordingOverview,
  );
export const updateChapter = (
  id: string,
  chapterId: string,
  update: ChapterUpdate,
  language: TranslationLanguage | null = null,
) =>
  readResponse(
    client.api.media[":id"].chapters[":chapterId"].$patch(
      { param: { id, chapterId }, query: languageQuery(language) },
      jsonBody(update),
    ),
    RecordingOverview,
  );
export const deleteChapter = (id: string, chapterId: string) =>
  readResponse(
    client.api.media[":id"].chapters[":chapterId"].$delete({ param: { id, chapterId } }),
    ChapterRemoval,
  );
export const deleteChapters = (id: string) =>
  readResponse(client.api.media[":id"].chapters.$delete({ param: { id } }), RecordingOverview);
export const translationsOptions = (id: string) =>
  queryOptions({
    queryKey: ["translations", id],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.media[":id"].translations.$get({ param: { id } }, { init: { signal } }),
        TranslationList,
      ),
    refetchInterval: (query) => (query.state.data?.some(translationActive) ? 1000 : false),
    retry: false,
  });
export const translationOptions = (id: string, language: TranslationLanguage | null) =>
  queryOptions({
    queryKey: [...translationsOptions(id).queryKey, language],
    queryFn: language
      ? ({ signal }) =>
          readResponse(
            client.api.media[":id"].translations[":language"].$get(
              { param: { id, language } },
              { init: { signal } },
            ),
            TranslationView,
          )
      : skipToken,
    retry: false,
  });
export const enqueueTranslation = (id: string, request: TranslationRequest) =>
  readResponse(
    client.api.media[":id"].translations.$post({ param: { id } }, jsonBody(request)),
    TranslationStatus,
  );
export const correctionOptions = (id: string, revision: number | undefined) =>
  queryOptions({
    queryKey: ["correction", id, revision],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.media[":id"].correction.$get({ param: { id } }, { init: { signal } }),
        CorrectionView,
      ),
    refetchInterval: (query) => {
      const status = query.state.data;
      return status && correctionActive(status) ? 1000 : false;
    },
    placeholderData: keepPreviousData,
    retry: false,
  });
export const correctionAttemptOptions = (id: string, attempt: string) =>
  queryOptions({
    queryKey: ["correction-attempt", id, attempt],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.media[":id"].correction.attempts[":attempt"].$get(
          { param: { id, attempt } },
          { init: { signal } },
        ),
        CorrectionView,
      ),
    refetchInterval: (query) => {
      const status = query.state.data;
      return status && correctionActive(status) ? 1000 : false;
    },
    retry: false,
  });
export const startCorrection = (id: string) =>
  readResponse(client.api.media[":id"].correction.$post({ param: { id } }), CorrectionView);
export const resumeCorrection = (id: string, attempt: string) =>
  readResponse(
    client.api.media[":id"].correction.resume.$post({ param: { id } }, jsonBody({ attempt })),
    CorrectionView,
  );
export const cancelCorrection = (id: string, attempt: string) =>
  readResponse(
    client.api.media[":id"].correction.cancel.$post({ param: { id } }, jsonBody({ attempt })),
    CorrectionView,
  );
export const cancelTranslation = (id: string, language: TranslationLanguage, attempt: string) =>
  readResponse(
    client.api.media[":id"].translations[":language"].cancel.$post(
      { param: { id, language } },
      jsonBody({ attempt }),
    ),
    TranslationStatus,
  );
export const deleteTranslation = (id: string, language: TranslationLanguage) =>
  readResponse(
    client.api.media[":id"].translations[":language"].$delete({ param: { id, language } }),
    TranslationList,
  );
export const resumeTranslation = (id: string, language: TranslationLanguage) =>
  readResponse(
    client.api.media[":id"].translations[":language"].resume.$post({ param: { id, language } }),
    TranslationStatus,
  );
export const retryTranslatedSummary = (id: string, language: TranslationLanguage) =>
  readResponse(
    client.api.media[":id"].translations[":language"].summary.retry.$post({
      param: { id, language },
    }),
    TranslationStatus,
  );
export const editTranslatedSummary = (
  id: string,
  language: TranslationLanguage,
  edit: TranslatedSummaryEdit,
) =>
  readResponse(
    client.api.media[":id"].translations[":language"].summary.$put(
      { param: { id, language } },
      jsonBody(edit),
    ),
    TranslationView,
  );
export const editTranslation = (id: string, language: TranslationLanguage, edit: PassageEdit) =>
  readResponse(
    client.api.media[":id"].translations[":language"].edit.$post(
      { param: { id, language } },
      jsonBody(edit),
    ),
    TranslationView,
  );
export const replaceInTranslation = (
  id: string,
  language: TranslationLanguage,
  replace: TranscriptReplace,
) =>
  readResponse(
    client.api.media[":id"].translations[":language"].replace.$post(
      { param: { id, language } },
      jsonBody(replace),
    ),
    TranslationView,
  );
export const restoreTranslation = (
  id: string,
  language: TranslationLanguage,
  restore: TranscriptRestore,
) =>
  readResponse(
    client.api.media[":id"].translations[":language"].restore.$post(
      { param: { id, language } },
      jsonBody(restore),
    ),
    TranslationView,
  );
export const undoTranslationChange = (
  id: string,
  language: TranslationLanguage,
  undo: TranscriptUndo,
) =>
  readResponse(
    client.api.media[":id"].translations[":language"].undo.$post(
      { param: { id, language } },
      jsonBody(undo),
    ),
    TranslationView,
  );
export const readTranslationChanges = (
  id: string,
  language: TranslationLanguage,
  page: { limit: number; offset: number },
  signal: AbortSignal | null = null,
) =>
  readResponse(
    client.api.media[":id"].translations[":language"].changes.$get(
      {
        param: { id, language },
        query: { limit: String(page.limit), offset: String(page.offset) },
      },
      { init: { signal } },
    ),
    TranscriptHistory,
  );
export const readTranslationChangePlaces = (
  id: string,
  language: TranslationLanguage,
  revision: number,
  signal: AbortSignal | null = null,
) =>
  readResponse(
    client.api.media[":id"].translations[":language"].changes[":revision"].$get(
      { param: { id, language, revision: String(revision) } },
      { init: { signal } },
    ),
    ChangePlaces,
  );
export const enqueueTranscription = (id: string) =>
  readResponse(client.api.media[":id"].transcription.$post({ param: { id } }), TranscriptionJob);
export const cancelTranscription = (id: string) =>
  readResponse(
    client.api.media[":id"].transcription.cancel.$post({ param: { id } }),
    TranscriptionStatus,
  );
export const retryTranscription = (id: string, choice?: TranscriptionRetry) =>
  readResponse(
    client.api.media[":id"].transcription.retry.$post(
      { param: { id } },
      choice ? jsonBody(choice) : undefined,
    ),
    TranscriptionJob,
  );
export const readTranscriptChanges = (
  id: string,
  page: { limit: number; offset: number },
  signal: AbortSignal | null = null,
) =>
  readResponse(
    client.api.media[":id"].transcription.changes.$get(
      { param: { id }, query: { limit: String(page.limit), offset: String(page.offset) } },
      { init: { signal } },
    ),
    TranscriptHistory,
  );
export const readTranscriptChangePlaces = (
  id: string,
  revision: number,
  signal: AbortSignal | null = null,
) =>
  readResponse(
    client.api.media[":id"].transcription.changes[":revision"].$get(
      { param: { id, revision: String(revision) } },
      { init: { signal } },
    ),
    ChangePlaces,
  );
export const editTranscript = (id: string, edit: PassageEdit) =>
  readResponse(
    client.api.media[":id"].transcription.edit.$post({ param: { id } }, jsonBody(edit)),
    TranscriptionJob,
  );
export const replaceInTranscript = (id: string, replace: TranscriptReplace) =>
  readResponse(
    client.api.media[":id"].transcription.replace.$post({ param: { id } }, jsonBody(replace)),
    TranscriptionJob,
  );
export const restoreTranscript = (id: string, restore: TranscriptRestore) =>
  readResponse(
    client.api.media[":id"].transcription.restore.$post({ param: { id } }, jsonBody(restore)),
    TranscriptionJob,
  );
export const undoTranscriptChange = (id: string, undo: TranscriptUndo) =>
  readResponse(
    client.api.media[":id"].transcription.undo.$post({ param: { id } }, jsonBody(undo)),
    TranscriptionJob,
  );
export const assignSpeaker = (id: string, assignment: SpeakerAssignment) =>
  readResponse(
    client.api.media[":id"].transcription.speakers.assign.$post(
      { param: { id } },
      jsonBody(assignment),
    ),
    TranscriptionJob,
  );
export const mergeSpeakers = (id: string, merge: SpeakerMerge) =>
  readResponse(
    client.api.media[":id"].transcription.speakers.merge.$post({ param: { id } }, jsonBody(merge)),
    TranscriptionJob,
  );
export const renameSpeaker = (id: string, rename: SpeakerRename) =>
  readResponse(
    client.api.media[":id"].transcription.speakers.rename.$post(
      { param: { id } },
      jsonBody(rename),
    ),
    TranscriptionJob,
  );

export const dictionaryOptions = queryOptions({
  queryKey: ["dictionary"],
  queryFn: ({ signal }) =>
    readResponse(client.api.dictionary.$get({}, { init: { signal } }), DictionaryList),
  retry: false,
});
export const dictionaryPreviewOptions = (request: DictionaryPreviewRequest) =>
  queryOptions({
    queryKey: [...dictionaryOptions.queryKey, "preview", request],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.dictionary.preview.$post(
          {},
          {
            init: {
              signal,
              body: JSON.stringify(request),
              headers: { "content-type": "application/json" },
            },
          },
        ),
        DictionaryPreview,
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });
export const saveDictionaryEntry = (id: string | null, save: DictionarySave) =>
  readResponse(
    id === null
      ? client.api.dictionary.$post({}, jsonBody(save))
      : client.api.dictionary[":id"].$put({ param: { id } }, jsonBody(save)),
    DictionarySaveResult,
  );
export const removeDictionaryEntry = (id: string) =>
  readResponse(client.api.dictionary[":id"].$delete({ param: { id } }), DictionaryList);

const minute = 60_000;
export const askKey = ["ask"] as const;
export const connectionsOptions = queryOptions({
  queryKey: [...askKey, "connections"],
  queryFn: ({ signal }) =>
    readResponse(client.api.ask.connections.$get({}, { init: { signal } }), AiConnectionList),
  retry: false,
});
export const connectionModelsOptions = (id: string, kind: string) =>
  queryOptions({
    queryKey: [...askKey, "models", id],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.ask.connections[":id"].models.$get({ param: { id } }, { init: { signal } }),
        AiModelList,
      ),
    staleTime: kind === "server" ? minute / 2 : 60 * minute,
    retry: false,
  });
export const localServersOptions = queryOptions({
  queryKey: [...askKey, "local"],
  queryFn: ({ signal }) =>
    readResponse(client.api.ask.local.$get({}, { init: { signal } }), LocalServerList),
  staleTime: minute / 2,
  refetchInterval: minute / 2,
  retry: false,
});
export const defaultModelOptions = queryOptions({
  queryKey: [...askKey, "default"],
  queryFn: ({ signal }) =>
    readResponse(client.api.ask.default.$get({}, { init: { signal } }), DefaultModel),
  retry: false,
});
export const connectService = (request: ConnectRequest) =>
  readResponse(client.api.ask.connections.$post({}, jsonBody(request)), AiConnection);
export const disconnectService = (id: string) =>
  readResponse(client.api.ask.connections[":id"].$delete({ param: { id } }), AiConnection);
export const setDefaultModel = (choice: ModelChoice) =>
  readResponse(client.api.ask.default.$put({}, jsonBody(choice)), ModelChoice);

export const chatListOptions = (mediaId: string | null) =>
  queryOptions({
    queryKey: [...askKey, "chats", mediaId],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.ask.chats.$get({ query: mediaId ? { mediaId } : {} }, { init: { signal } }),
        ChatList,
      ),
    retry: false,
  });
export const chatOptions = (id: string) =>
  queryOptions({
    queryKey: [...askKey, "chat", id],
    queryFn: ({ signal }) =>
      readResponse(
        client.api.ask.chats[":id"].$get({ param: { id } }, { init: { signal } }),
        ChatDetail,
      ),
    retry: false,
  });
export const createChat = (mediaId: string | null, scope: ChatScope | null = null) =>
  readResponse(client.api.ask.chats.$post({}, jsonBody({ mediaId, scope })), ChatDetail);
export const askQuestion = (
  id: string,
  text: string,
  passage: Passage | null,
  language: TranslationLanguage | null = null,
) =>
  readResponse(
    client.api.ask.chats[":id"].messages.$post(
      { param: { id } },
      jsonBody({ text, ...(passage ? { passage } : {}), ...(language ? { language } : {}) }),
    ),
    ChatDetail,
  );
export const setChatScope = (id: string, scope: ChatScope | null) =>
  readResponse(
    client.api.ask.chats[":id"].scope.$put({ param: { id } }, jsonBody({ scope })),
    ChatDetail,
  );
export async function deleteChat(id: string) {
  let response: Response;
  try {
    response = await client.api.ask.chats[":id"].$delete({ param: { id } });
  } catch (cause) {
    throw new ApiError(0, "network", cause);
  }
  if (!response.ok) await readResponse(Promise.resolve(response), ChatDetail);
}
export const stopAnswer = (id: string) =>
  readResponse(client.api.ask.chats[":id"].stop.$post({ param: { id } }), ChatDetail);
export const setChatModel = (id: string, choice: ModelChoice) =>
  readResponse(
    client.api.ask.chats[":id"].model.$put({ param: { id } }, jsonBody(choice)),
    ChatDetail,
  );
export const liveAnswerUrl = (id: string) => `/api/ask/chats/${encodeURIComponent(id)}/live`;

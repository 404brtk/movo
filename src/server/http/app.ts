import { serveStatic } from "@hono/node-server/serve-static";
import { sValidator } from "@hono/standard-validator";
import { sql } from "drizzle-orm";
import { Cause, Effect, Exit, Schema } from "effect";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { streamSSE } from "hono/streaming";
import {
  ChatListQuery,
  ChatQuestion,
  ConnectRequest,
  ModelChoice,
  NewChat,
  ScopeChange,
} from "../../shared/contracts/ask.ts";
import {
  DictionaryEntryId,
  DictionaryPreviewRequest,
  DictionarySave,
  maxTermCharacters,
  maxTermVariants,
} from "../../shared/contracts/dictionary.ts";
import {
  DownloadCollectionRequest,
  DownloadPreviewRequest,
  DownloadRequest,
  maxDownloadRequestBytes,
} from "../../shared/contracts/downloads.ts";
import { LibraryQuery, maxSearchLength } from "../../shared/contracts/library.ts";
import {
  CorrectionSetting,
  SpeakerLabels,
  TranscriptionModelChoice,
} from "../../shared/contracts/models.ts";
import { SearchByMeaningChoice } from "../../shared/contracts/search-by-meaning.ts";
import { createSemanticSearch, type SemanticSearch } from "../semantic/semantic-search.ts";
import {
  ChangeRecordingTags,
  ImportMediaQuery,
  RenameMediaRequest,
  SetRecordingTags,
} from "../../shared/contracts/media.ts";
import {
  CreateTag,
  maxTaggedRecordings,
  maxTagNameCharacters,
  maxTagsPerRecording,
  TagId,
  tagIdsIn,
  UpdateTag,
} from "../../shared/contracts/tags.ts";
import {
  TranslatedSummaryEdit,
  TranslationCancel,
  TranslationRequest,
} from "../../shared/contracts/translations.ts";
import { TranslationLanguage } from "../../shared/contracts/languages.ts";
import { CorrectionAttempt, CorrectionAttemptRequest } from "../../shared/contracts/corrections.ts";
import { createCorrections, type Corrections } from "../corrections/corrections.ts";
import {
  defaultHistoryPage,
  maxHistoryPage,
  maxSpeakerNameCharacters,
  maxWordCharacters,
  PassageEdit,
  SpeakerAssignment,
  SpeakerMerge,
  SpeakerRename,
  defaultTranscriptExportOptions,
  TranscriptExportFormat,
  TranscriptExportQuery,
  TranscriptHistoryQuery,
  ChangeRevisionParam,
  TranscriptionRetry,
  TranscriptReplace,
  TranscriptRestore,
  TranscriptUndo,
} from "../../shared/contracts/transcriptions.ts";
import {
  ChapterCreate,
  ChapterUpdate,
  maxChapterTitleCharacters,
  maxKeyPoints,
  maxSummaryCharacters,
  OverviewWriteRequest,
  SummaryEdit,
} from "../../shared/contracts/overview.ts";
import { exportTranscript } from "../../shared/transcript-export.ts";
import {
  createDownloads,
  requestDownload,
  type Downloads,
  type DownloadsConfig,
} from "../downloads/jobs.ts";
import { createMediaDownloader, type MediaDownloader } from "../downloads/ytdlp.ts";
import type { AppDatabase } from "../db/database.ts";
import { readActivity } from "../activity.ts";
import { MediaError, type MediaErrorReason } from "../media/error.ts";
import { createMediaLibrary } from "../media/library.ts";
import { createMediaTools, type MediaTools } from "../media-tools/tools.ts";
import { createYtdlp, type Ytdlp } from "../media-tools/ytdlp.ts";
import { createModels, type Models } from "../models/models.ts";
import { createOnboarding } from "../onboarding/onboarding.ts";
import { createTranscriptions, type Transcriptions } from "../transcriptions/jobs.ts";
import { createTranscriptionEngine } from "../transcriptions/engine.ts";
import { createDictionary } from "../transcriptions/dictionary.ts";
import type { McpHandler } from "../mcp/server.ts";
import { createAsk, type Ask, type LiveAnswerEvent } from "../ask/ask.ts";
import { createOverviews, type Overviews } from "../overview/overviews.ts";
import { createTags } from "../tags/tags.ts";
import { createTranslations, type Translations } from "../translations/jobs.ts";
import { attachmentDisposition } from "./attachment.ts";

const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

const errorStatuses = {
  invalid: 400,
  tooLarge: 413,
  unsupported: 415,
  notFound: 404,
  conflict: 409,
  unavailable: 503,
  storage: 500,
} as const satisfies Record<MediaErrorReason, number>;

async function runMedia<A>(operation: Effect.Effect<A, MediaError>, signal?: AbortSignal) {
  const exit = await Effect.runPromiseExit(operation, { signal });
  if (Exit.isSuccess(exit)) return exit.value;
  if (signal?.aborted && Cause.hasInterruptsOnly(exit.cause)) throw signal.reason;
  throw Cause.squash(exit.cause);
}

async function readJson<S extends Schema.ConstraintDecoder<unknown>>(
  payload: Promise<unknown>,
  schema: S,
  message: string,
) {
  try {
    return Schema.decodeUnknownSync(schema)(await payload);
  } catch (cause) {
    throw new MediaError("invalid", message, cause);
  }
}

const readDownloadRequest = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  payload: Promise<unknown>,
) =>
  readJson(
    payload,
    schema,
    "Provide a valid JSON object with at least one video URL and supported download options.",
  );

function readDictionaryId(id: string) {
  if (!Schema.is(DictionaryEntryId)(id)) throw MediaError.fromCode("notFound", "entryMissing");
  return id;
}

function readTagId(id: string) {
  if (!Schema.is(TagId)(id)) throw MediaError.fromCode("notFound", "tagMissing");
  return id;
}

const tagLimit = bodyLimit({
  maxSize: 64 * 1024,
  onError: (context) => context.json({ error: "Tag requests must be 64 KiB or smaller." }, 413),
});

const tagNameMessage = `Use a tag name of 1–${maxTagNameCharacters} characters on one line, and one of the listed colours.`;
const tagListMessage = `Choose up to ${maxTagsPerRecording} different tags.`;

const askLimit = bodyLimit({
  maxSize: 64 * 1024,
  onError: (context) => context.json({ error: "Ask requests must be 64 KiB or smaller." }, 413),
});

const modelChoiceMessage = "Choose a model from a connected service.";

const dictionaryLimit = bodyLimit({
  maxSize: 1024 * 1024,
  onError: (context) =>
    context.json({ error: "Dictionary requests must be 1 MiB or smaller." }, 413),
});

const dictionaryDraftMessage = `Provide a spelling and lists of up to ${maxTermVariants} words or phrases of at most ${maxTermCharacters} characters each.`;

const settingLimit = bodyLimit({
  maxSize: 4096,
  onError: (context) => context.json({ error: "Settings requests must be 4 KiB or smaller." }, 413),
});

const transcriptionModelMessage = "Choose a transcription model from Settings.";
const transcriptionRetryMessage =
  "Choose a transcription model and a speaker model from Settings, or turn speaker labels off.";
const speakerLabelsMessage = "Choose a speaker model from Settings, or turn speaker labels off.";

const transcriptChangeLimit = bodyLimit({
  maxSize: 64 * 1024,
  onError: (context) =>
    context.json({ error: "Transcript changes must be 64 KiB or smaller." }, 413),
});

const overviewLimit = bodyLimit({
  maxSize: 64 * 1024,
  onError: (context) =>
    context.json({ error: "Summary and chapter changes must be 64 KiB or smaller." }, 413),
});

const chapterMessage = `Provide a time inside the recording and a single-line title of at most ${maxChapterTitleCharacters} characters.`;
const readChangeRevision = (revision: string) => {
  try {
    return Schema.decodeUnknownSync(ChangeRevisionParam)(revision);
  } catch (cause) {
    throw MediaError.fromCode("invalid", "invalidVersion", cause);
  }
};
const readCorrectionAttempt = (attempt: string) => {
  try {
    return Schema.decodeUnknownSync(CorrectionAttempt)(attempt);
  } catch (cause) {
    throw MediaError.fromCode("invalid", "correctionSelection", cause);
  }
};
const historyQueryMessage = `Request between 1 and ${maxHistoryPage} changes with a non-negative offset.`;
const passageEditMessage = `Provide the transcript revision, a word range and its new text. Words can have at most ${maxWordCharacters} characters.`;
const replaceMessage =
  "Provide the transcript revision, the text to find, its replacement and optionally speaker ids.";
const restoreMessage = "Provide the transcript revision and the version to restore.";
const undoMessage = "Provide the transcript revision and the change to undo.";

function readTranslationLanguage(value: string) {
  if (!Schema.is(TranslationLanguage)(value))
    throw MediaError.fromCode("invalid", "translationLanguage");
  return value;
}

const inLanguage = sValidator(
  "query",
  Schema.toStandardSchemaV1(Schema.Struct({ language: Schema.optional(TranslationLanguage) })),
  (result) => {
    if (!result.success) throw MediaError.fromCode("invalid", "translationLanguage");
  },
);

export function createApp(
  database: AppDatabase,
  config: DownloadsConfig,
  staticDirectory?: string,
  {
    tools = createMediaTools(config),
    ytdlp = createYtdlp(config),
    downloader = createMediaDownloader(() => ytdlp.resolve("ytdlp"), tools),
    downloads: downloadsService,
    models = createModels({ database }),
    transcriptions = createTranscriptions(
      database,
      config,
      tools,
      createTranscriptionEngine(tools, models),
      {
        wakeCorrections: () => corrections.wake(),
        abortCorrection: (attempt) => corrections.abort(attempt),
      },
    ),
    mcp,
    ask: askService,
    overviews: overviewService,
    translations = createTranslations(database),
    corrections = createCorrections(database, transcriptions),
    searchByMeaning = createSemanticSearch(database, models),
  }: {
    tools?: MediaTools;
    ytdlp?: Ytdlp;
    downloader?: MediaDownloader;
    downloads?: Downloads;
    models?: Models;
    transcriptions?: Transcriptions;
    mcp?: Pick<McpHandler, "handler">;
    ask?: Ask;
    overviews?: Overviews;
    translations?: Translations;
    corrections?: Corrections;
    searchByMeaning?: SemanticSearch;
  } = {},
) {
  const downloads = downloadsService ?? createDownloads(database, config, tools, downloader);
  const library = createMediaLibrary(
    database,
    config.dataDirectory,
    () => tools.resolve("ffprobe"),
    searchByMeaning,
  );
  const overviews =
    overviewService ?? createOverviews(database, { library, transcriptions, translations });
  const tags = createTags(database, library);
  const ask =
    askService ??
    createAsk(database, {
      library,
      downloads,
      transcriptions,
      overviews,
      translations,
      corrections,
      tags,
    });
  const dictionary = createDictionary(database, transcriptions);
  const onboarding = createOnboarding(database);
  const app = new Hono();
  app.use("*", async (context, next) => {
    const requestUrl = new URL(context.req.url);
    if (!loopbackHosts.has(requestUrl.hostname)) {
      return context.json({ error: "Local requests only" }, 403);
    }
    const origin = context.req.header("origin");
    if (origin && origin !== requestUrl.origin) {
      return context.json({ error: "Origin is not allowed" }, 403);
    }
    return next();
  });

  const downloadBodyLimit = bodyLimit({
    maxSize: maxDownloadRequestBytes,
    onError: (context) =>
      context.json({ error: "Download requests must be 1 MiB or smaller." }, 413),
  });
  app.use("/api/downloads", downloadBodyLimit);
  app.use("/api/downloads/*", downloadBodyLimit);
  app.use("/api/ask/*", askLimit);
  if (mcp)
    app.all(
      "/mcp",
      bodyLimit({
        maxSize: 64 * 1024,
        onError: (context) =>
          context.json({ error: "MCP requests must be 64 KiB or smaller." }, 413),
      }),
      (context) => mcp.handler(context.req.raw),
    );

  const api = new Hono()
    .get("/health", (context) => {
      database.get(sql`select 1`);
      return context.json({ status: "ok" } as const);
    })
    .get("/onboarding", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(onboarding.status()));
    })
    .post("/onboarding/complete", async (context) =>
      context.json(await runMedia(onboarding.complete())),
    )
    .get("/activity", (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(readActivity(database));
    })
    .get("/media-tools", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(tools.status()));
    })
    .post("/media-tools/install", async (context) =>
      context.json(await runMedia(tools.install()), 202),
    )
    .delete("/media-tools", async (context) => context.json(await runMedia(tools.remove())))
    .get("/ytdlp", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(ytdlp.status()));
    })
    .post("/ytdlp/install", async (context) => context.json(await runMedia(ytdlp.install()), 202))
    .delete("/ytdlp", async (context) => context.json(await runMedia(ytdlp.remove())))
    .get("/models", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(models.list()));
    })
    .put("/models/correction", settingLimit, async (context) => {
      const { correctWithAi } = await readJson(
        context.req.json(),
        CorrectionSetting,
        "Choose whether to correct new transcripts with AI.",
      );
      return context.json(await runMedia(models.chooseCorrection(correctWithAi)));
    })
    .get("/search-by-meaning", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(searchByMeaning.status()));
    })
    .put("/search-by-meaning", settingLimit, async (context) => {
      const { enabled } = await readJson(
        context.req.json(),
        SearchByMeaningChoice,
        "Choose whether to search by meaning.",
      );
      return context.json(await runMedia(searchByMeaning.choose(enabled)));
    })
    .put("/models/transcription", settingLimit, async (context) => {
      const { transcriptionModelId } = await readJson(
        context.req.json(),
        TranscriptionModelChoice,
        transcriptionModelMessage,
      );
      return context.json(await runMedia(models.chooseTranscription(transcriptionModelId)));
    })
    .put("/models/speaker-labels", settingLimit, async (context) => {
      const { speakerModelId } = await readJson(
        context.req.json(),
        SpeakerLabels,
        speakerLabelsMessage,
      );
      return context.json(await runMedia(models.chooseSpeakerLabels(speakerModelId)));
    })
    .post("/models/:id/install", async (context) =>
      context.json(await runMedia(models.install(context.req.param("id"))), 202),
    )
    .post("/models/:id/cancel", async (context) =>
      context.json(await runMedia(models.cancel(context.req.param("id")))),
    )
    .get("/downloads", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(downloads.list()));
    })
    .post("/downloads/preview", async (context) =>
      context.json(
        await runMedia(
          downloads.preview(
            (await readDownloadRequest(DownloadPreviewRequest, context.req.json())).url,
          ),
          context.req.raw.signal,
        ),
      ),
    )
    .post("/downloads/collection", async (context) => {
      const request = await readJson(
        context.req.json(),
        DownloadCollectionRequest,
        "Provide a YouTube collection URL and a valid cursor.",
      );
      return context.json(
        await runMedia(downloader.previewCollection(request), context.req.raw.signal),
      );
    })
    .post("/downloads", async (context) =>
      context.json(
        await runMedia(
          requestDownload(
            downloads,
            transcriptions,
            await readDownloadRequest(DownloadRequest, context.req.json()),
          ),
        ),
        202,
      ),
    )
    .delete("/downloads", async (context) => context.json(await runMedia(downloads.clear())))
    .get("/downloads/:id", async (context) =>
      context.json(await runMedia(downloads.get(context.req.param("id")))),
    )
    .delete("/downloads/:id", async (context) =>
      context.json(await runMedia(downloads.remove(context.req.param("id")))),
    )
    .post("/downloads/:id/cancel", async (context) =>
      context.json(await runMedia(downloads.cancel(context.req.param("id")))),
    )
    .post("/downloads/:id/retry", async (context) =>
      context.json(await runMedia(downloads.retry(context.req.param("id"))), 202),
    )
    .get(
      "/media",
      sValidator("query", Schema.toStandardSchemaV1(LibraryQuery), (result) => {
        if (!result.success)
          throw new MediaError(
            "invalid",
            `Use a search of up to ${maxSearchLength} characters and supported library filters, with up to ${maxTagsPerRecording} tags.`,
          );
      }),
      async (context) => context.json(await runMedia(library.browse(context.req.valid("query")))),
    )
    .get("/tags", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(tags.list()));
    })
    .post("/tags", tagLimit, async (context) => {
      const request = await readJson(context.req.json(), CreateTag, tagNameMessage);
      return context.json(await runMedia(tags.create(request)), 201);
    })
    .patch("/tags/:id", tagLimit, async (context) => {
      const request = await readJson(context.req.json(), UpdateTag, tagNameMessage);
      return context.json(await runMedia(tags.update(readTagId(context.req.param("id")), request)));
    })
    .delete("/tags/:id", async (context) =>
      context.json(await runMedia(tags.remove(readTagId(context.req.param("id"))))),
    )
    .post("/media/tags", tagLimit, async (context) => {
      const request = await readJson(
        context.req.json(),
        ChangeRecordingTags,
        `Choose between 1 and ${maxTaggedRecordings.toLocaleString("en-US")} different recordings and the tags to add to or remove from them.`,
      );
      return context.json(await runMedia(tags.change(request)));
    })
    .put("/media/:id/tags", tagLimit, async (context) => {
      const request = await readJson(context.req.json(), SetRecordingTags, tagListMessage);
      return context.json(
        await runMedia(tags.setForRecording(context.req.param("id"), request.tagIds)),
      );
    })
    .get("/media/:id", async (context) =>
      context.json(await runMedia(library.get(context.req.param("id")))),
    )
    .patch(
      "/media/:id",
      bodyLimit({
        maxSize: 4096,
        onError: (context) =>
          context.json({ error: "Title requests must be 4 KiB or smaller." }, 413),
      }),
      async (context) => {
        const request = await readJson(
          context.req.json(),
          RenameMediaRequest,
          "Provide a JSON object with a title of 1–512 characters without control characters.",
        );
        return context.json(await runMedia(library.rename(context.req.param("id"), request.title)));
      },
    )
    .put("/media/:id/pin", async (context) =>
      context.json(await runMedia(library.setPinned(context.req.param("id"), true))),
    )
    .delete("/media/:id/pin", async (context) =>
      context.json(await runMedia(library.setPinned(context.req.param("id"), false))),
    )
    .delete("/media/:id", async (context) =>
      context.json(await runMedia(transcriptions.removeMedia(context.req.param("id")))),
    )
    .get("/media/:id/transcription", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(transcriptions.get(context.req.param("id"))));
    })
    .get(
      "/media/:id/transcription/export/:format",
      sValidator("query", Schema.toStandardSchemaV1(TranscriptExportQuery), (result) => {
        if (!result.success) throw MediaError.fromCode("invalid", "exportOptions");
      }),
      async (context) => {
        let format: TranscriptExportFormat;
        try {
          format = Schema.decodeUnknownSync(TranscriptExportFormat)(context.req.param("format"));
        } catch (cause) {
          throw MediaError.fromCode("invalid", "exportFormat", cause);
        }
        const {
          speakers = defaultTranscriptExportOptions.speakers,
          timestamps = String(defaultTranscriptExportOptions.timestamps),
          language,
          labels,
        } = context.req.valid("query");
        const options = { speakers, timestamps: timestamps === "true", labels };
        const id = context.req.param("id");
        const transcript = language
          ? (await runMedia(translations.view(id, language))).transcript
          : (await runMedia(transcriptions.get(id)))?.transcript;
        if (!transcript) throw MediaError.fromCode("invalid", "exportIncomplete");
        const item = await runMedia(library.get(id));
        const title = language ? `${item.title}.${language}` : item.title;
        const contentTypes = {
          txt: "text/plain; charset=utf-8",
          srt: "application/x-subrip; charset=utf-8",
          vtt: "text/vtt; charset=utf-8",
        };
        return new Response(exportTranscript(transcript, format, options), {
          headers: {
            "Content-Type": contentTypes[format],
            "Content-Disposition": attachmentDisposition(`${title}.${format}`),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      },
    )
    .get("/media/:id/translations", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(translations.list(context.req.param("id"))));
    })
    .post(
      "/media/:id/translations",
      bodyLimit({
        maxSize: 4096,
        onError: (context) =>
          context.json({ error: "Translation requests must be 4 KiB or smaller." }, 413),
      }),
      async (context) => {
        const request = await readJson(
          context.req.json(),
          TranslationRequest,
          "Choose a language and a connected model.",
        );
        return context.json(
          await runMedia(translations.enqueue(context.req.param("id"), request)),
          202,
        );
      },
    )
    .get("/media/:id/translations/:language", async (context) => {
      context.header("Cache-Control", "private, no-store");
      return context.json(
        await runMedia(
          translations.view(
            context.req.param("id"),
            readTranslationLanguage(context.req.param("language")),
          ),
        ),
      );
    })
    .delete("/media/:id/translations/:language", async (context) => {
      await runMedia(
        translations.remove(
          context.req.param("id"),
          readTranslationLanguage(context.req.param("language")),
        ),
      );
      return context.json(await runMedia(translations.list(context.req.param("id"))));
    })
    .get("/media/:id/correction", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(corrections.get(context.req.param("id"))));
    })
    .get("/media/:id/correction/attempts/:attempt", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(
        await runMedia(
          corrections.attempt(
            context.req.param("id"),
            readCorrectionAttempt(context.req.param("attempt")),
          ),
        ),
      );
    })
    .post("/media/:id/correction", async (context) =>
      context.json(await runMedia(corrections.enqueue(context.req.param("id"))), 202),
    )
    .post("/media/:id/correction/resume", async (context) => {
      const { attempt } = await readJson(
        context.req.json(),
        CorrectionAttemptRequest,
        "Provide the correction attempt to continue.",
      );
      return context.json(
        await runMedia(corrections.resume(context.req.param("id"), attempt)),
        202,
      );
    })
    .post("/media/:id/correction/cancel", async (context) => {
      const { attempt } = await readJson(
        context.req.json(),
        CorrectionAttemptRequest,
        "Provide the correction attempt to stop.",
      );
      return context.json(await runMedia(corrections.cancel(context.req.param("id"), attempt)));
    })
    .post("/media/:id/translations/:language/cancel", async (context) => {
      const { attempt } = await readJson(
        context.req.json(),
        TranslationCancel,
        "Provide the translation attempt to stop.",
      );
      return context.json(
        await runMedia(
          translations.cancel(
            context.req.param("id"),
            readTranslationLanguage(context.req.param("language")),
            attempt,
          ),
        ),
      );
    })
    .post("/media/:id/translations/:language/resume", async (context) =>
      context.json(
        await runMedia(
          translations.resume(
            context.req.param("id"),
            readTranslationLanguage(context.req.param("language")),
          ),
        ),
        202,
      ),
    )
    .post("/media/:id/translations/:language/summary/retry", async (context) =>
      context.json(
        await runMedia(
          translations.retrySummary(
            context.req.param("id"),
            readTranslationLanguage(context.req.param("language")),
          ),
        ),
        202,
      ),
    )
    .put("/media/:id/translations/:language/summary", overviewLimit, async (context) => {
      const edit = await readJson(
        context.req.json(),
        TranslatedSummaryEdit,
        "Provide the summary text and one text for each key point.",
      );
      return context.json(
        await runMedia(
          translations.editSummary(
            context.req.param("id"),
            readTranslationLanguage(context.req.param("language")),
            edit,
          ),
        ),
      );
    })
    .get(
      "/media/:id/translations/:language/changes",
      sValidator("query", Schema.toStandardSchemaV1(TranscriptHistoryQuery), (result) => {
        if (!result.success) throw new MediaError("invalid", historyQueryMessage);
      }),
      async (context) => {
        const { limit = defaultHistoryPage, offset = 0 } = context.req.valid("query");
        context.header("Cache-Control", "no-store");
        return context.json(
          await runMedia(
            transcriptions
              .translation(readTranslationLanguage(context.req.param("language")))
              .history(context.req.param("id"), { limit, offset }),
          ),
        );
      },
    )
    .get("/media/:id/translations/:language/changes/:revision", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(
        await runMedia(
          transcriptions
            .translation(readTranslationLanguage(context.req.param("language")))
            .places(context.req.param("id"), readChangeRevision(context.req.param("revision"))),
        ),
      );
    })
    .post("/media/:id/translations/:language/edit", transcriptChangeLimit, async (context) => {
      const request = await readJson(context.req.json(), PassageEdit, passageEditMessage);
      return context.json(
        await runMedia(
          transcriptions
            .translation(readTranslationLanguage(context.req.param("language")))
            .edit(context.req.param("id"), request, "app"),
        ),
      );
    })
    .post("/media/:id/translations/:language/replace", transcriptChangeLimit, async (context) => {
      const request = await readJson(context.req.json(), TranscriptReplace, replaceMessage);
      return context.json(
        await runMedia(
          transcriptions
            .translation(readTranslationLanguage(context.req.param("language")))
            .replace(context.req.param("id"), request, "app"),
        ),
      );
    })
    .post("/media/:id/translations/:language/restore", transcriptChangeLimit, async (context) => {
      const request = await readJson(context.req.json(), TranscriptRestore, restoreMessage);
      return context.json(
        await runMedia(
          transcriptions
            .translation(readTranslationLanguage(context.req.param("language")))
            .restore(context.req.param("id"), request, "app"),
        ),
      );
    })
    .post("/media/:id/translations/:language/undo", transcriptChangeLimit, async (context) => {
      const request = await readJson(context.req.json(), TranscriptUndo, undoMessage);
      return context.json(
        await runMedia(
          transcriptions
            .translation(readTranslationLanguage(context.req.param("language")))
            .undo(context.req.param("id"), request, "app"),
        ),
      );
    })
    .get(
      "/media/:id/transcription/changes",
      sValidator("query", Schema.toStandardSchemaV1(TranscriptHistoryQuery), (result) => {
        if (!result.success) throw new MediaError("invalid", historyQueryMessage);
      }),
      async (context) => {
        const { limit = defaultHistoryPage, offset = 0 } = context.req.valid("query");
        context.header("Cache-Control", "no-store");
        return context.json(
          await runMedia(transcriptions.history(context.req.param("id"), { limit, offset })),
        );
      },
    )
    .get("/media/:id/transcription/changes/:revision", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(
        await runMedia(
          transcriptions.places(
            context.req.param("id"),
            readChangeRevision(context.req.param("revision")),
          ),
        ),
      );
    })
    .post("/media/:id/transcription/edit", transcriptChangeLimit, async (context) => {
      const request = await readJson(context.req.json(), PassageEdit, passageEditMessage);
      return context.json(
        await runMedia(transcriptions.edit(context.req.param("id"), request, "app")),
      );
    })
    .post("/media/:id/transcription/replace", transcriptChangeLimit, async (context) => {
      const request = await readJson(context.req.json(), TranscriptReplace, replaceMessage);
      return context.json(
        await runMedia(transcriptions.replace(context.req.param("id"), request, "app")),
      );
    })
    .post("/media/:id/transcription/restore", transcriptChangeLimit, async (context) => {
      const request = await readJson(context.req.json(), TranscriptRestore, restoreMessage);
      return context.json(
        await runMedia(transcriptions.restore(context.req.param("id"), request, "app")),
      );
    })
    .post("/media/:id/transcription/undo", transcriptChangeLimit, async (context) => {
      const request = await readJson(context.req.json(), TranscriptUndo, undoMessage);
      return context.json(
        await runMedia(transcriptions.undo(context.req.param("id"), request, "app")),
      );
    })
    .post("/media/:id/transcription/speakers/assign", transcriptChangeLimit, async (context) => {
      const request = await readJson(
        context.req.json(),
        SpeakerAssignment,
        "Provide the transcript revision, a word range and the speaker to assign.",
      );
      return context.json(
        await runMedia(transcriptions.assignSpeaker(context.req.param("id"), request, "app")),
      );
    })
    .post("/media/:id/transcription/speakers/merge", transcriptChangeLimit, async (context) => {
      const request = await readJson(
        context.req.json(),
        SpeakerMerge,
        "Provide the transcript revision, the speaker to merge and a different speaker to merge into.",
      );
      return context.json(
        await runMedia(transcriptions.mergeSpeakers(context.req.param("id"), request, "app")),
      );
    })
    .post("/media/:id/transcription/speakers/rename", transcriptChangeLimit, async (context) => {
      const request = await readJson(
        context.req.json(),
        SpeakerRename,
        `Provide the speaker and a name of at most ${maxSpeakerNameCharacters} characters.`,
      );
      return context.json(
        await runMedia(
          Effect.map(
            transcriptions.renameSpeaker(context.req.param("id"), request),
            ({ job }) => job,
          ),
        ),
      );
    })
    .get("/media/:id/overview", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(overviews.get(context.req.param("id"))));
    })
    .post("/media/:id/overview/write", overviewLimit, async (context) => {
      const { scope } = await readJson(
        context.req.json(),
        OverviewWriteRequest,
        "Choose to write the summary, the chapters or both.",
      );
      return context.json(await runMedia(overviews.write(context.req.param("id"), scope)), 202);
    })
    .post("/media/:id/overview/stop", async (context) =>
      context.json(await runMedia(overviews.stop(context.req.param("id")))),
    )
    .put("/media/:id/summary", overviewLimit, async (context) => {
      const edit = await readJson(
        context.req.json(),
        SummaryEdit,
        `Provide a summary of at most ${maxSummaryCharacters} characters and up to ${maxKeyPoints} key points, each with a time and a single line of text.`,
      );
      return context.json(await runMedia(overviews.editSummary(context.req.param("id"), edit)));
    })
    .delete("/media/:id/summary", async (context) =>
      context.json(await runMedia(overviews.deleteSummary(context.req.param("id")))),
    )
    .post("/media/:id/chapters", overviewLimit, inLanguage, async (context) => {
      const chapter = await readJson(context.req.json(), ChapterCreate, chapterMessage);
      return context.json(
        await runMedia(
          overviews.createChapter(
            context.req.param("id"),
            chapter,
            context.req.valid("query").language,
          ),
        ),
        201,
      );
    })
    .delete("/media/:id/chapters", async (context) =>
      context.json(await runMedia(overviews.deleteChapters(context.req.param("id")))),
    )
    .patch("/media/:id/chapters/:chapterId", overviewLimit, inLanguage, async (context) => {
      const update = await readJson(context.req.json(), ChapterUpdate, chapterMessage);
      return context.json(
        await runMedia(
          overviews.updateChapter(
            context.req.param("id"),
            context.req.param("chapterId"),
            update,
            context.req.valid("query").language,
          ),
        ),
      );
    })
    .delete("/media/:id/chapters/:chapterId", async (context) =>
      context.json(
        await runMedia(
          overviews.deleteChapter(context.req.param("id"), context.req.param("chapterId")),
        ),
      ),
    )
    .get("/dictionary", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(dictionary.list()));
    })
    .post("/dictionary/preview", dictionaryLimit, async (context) => {
      const request = await readJson(
        context.req.json(),
        DictionaryPreviewRequest,
        dictionaryDraftMessage,
      );
      return context.json(await runMedia(dictionary.preview(request), context.req.raw.signal));
    })
    .post("/dictionary", dictionaryLimit, async (context) => {
      const request = await readJson(context.req.json(), DictionarySave, dictionaryDraftMessage);
      return context.json(await runMedia(dictionary.save(null, request)), 201);
    })
    .put("/dictionary/:id", dictionaryLimit, async (context) => {
      const request = await readJson(context.req.json(), DictionarySave, dictionaryDraftMessage);
      return context.json(
        await runMedia(dictionary.save(readDictionaryId(context.req.param("id")), request)),
      );
    })
    .delete("/dictionary/:id", async (context) =>
      context.json(await runMedia(dictionary.remove(readDictionaryId(context.req.param("id"))))),
    )
    .post("/media/:id/transcription", async (context) =>
      context.json(await runMedia(transcriptions.enqueue(context.req.param("id"))), 202),
    )
    .post("/media/:id/transcription/cancel", async (context) =>
      context.json(await runMedia(transcriptions.cancel(context.req.param("id")))),
    )
    .post("/media/:id/transcription/retry", settingLimit, async (context) => {
      const choice = await readJson(
        context.req.text().then((body): unknown => (body ? JSON.parse(body) : {})),
        TranscriptionRetry,
        transcriptionRetryMessage,
      );
      return context.json(
        await runMedia(transcriptions.retry(context.req.param("id"), choice)),
        202,
      );
    })
    .get("/ask/connections", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(ask.connections()));
    })
    .post("/ask/connections", async (context) => {
      const request = await readJson(
        context.req.json(),
        ConnectRequest,
        "Provide an API key for Anthropic, Gemini, OpenAI or OpenRouter, or a server address.",
      );
      return context.json(await runMedia(ask.connect(request), context.req.raw.signal), 201);
    })
    .delete("/ask/connections/:id", async (context) =>
      context.json(await runMedia(ask.disconnect(context.req.param("id")))),
    )
    .get("/ask/connections/:id/models", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(
        await runMedia(ask.models(context.req.param("id")), context.req.raw.signal),
      );
    })
    .get("/ask/local", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(ask.localServers(), context.req.raw.signal));
    })
    .get("/ask/default", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(ask.defaultModel()));
    })
    .put("/ask/default", async (context) => {
      const choice = await readJson(context.req.json(), ModelChoice, modelChoiceMessage);
      return context.json(await runMedia(ask.setDefaultModel(choice)));
    })
    .get(
      "/ask/chats",
      sValidator("query", Schema.toStandardSchemaV1(ChatListQuery), (result) => {
        if (!result.success) throw MediaError.fromCode("invalid", "recordingId");
      }),
      async (context) => {
        context.header("Cache-Control", "no-store");
        return context.json(await runMedia(ask.chats(context.req.valid("query").mediaId)));
      },
    )
    .post("/ask/chats", async (context) => {
      const request = await readJson(
        context.req.json(),
        NewChat,
        "Provide a recording ID, or null for a library chat.",
      );
      return context.json(
        await runMedia(ask.createChat(request.mediaId, request.scope ?? null)),
        201,
      );
    })
    .get("/ask/chats/:id", async (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(await runMedia(ask.chat(context.req.param("id"))));
    })
    .delete("/ask/chats/:id", async (context) => {
      await runMedia(ask.deleteChat(context.req.param("id")));
      return context.body(null, 204);
    })
    .put("/ask/chats/:id/model", async (context) => {
      const choice = await readJson(context.req.json(), ModelChoice, modelChoiceMessage);
      return context.json(await runMedia(ask.setChatModel(context.req.param("id"), choice)));
    })
    .post("/ask/chats/:id/messages", async (context) => {
      const request = await readJson(
        context.req.json(),
        ChatQuestion,
        "Write a question of up to 8,000 characters.",
      );
      return context.json(
        await runMedia(
          ask.ask(
            context.req.param("id"),
            request.text,
            request.passage ?? null,
            request.language ?? null,
          ),
        ),
        202,
      );
    })
    .put("/ask/chats/:id/scope", async (context) => {
      const request = await readJson(
        context.req.json(),
        ScopeChange,
        "Choose audio, video or up to 200 recordings, or null for the whole library.",
      );
      return context.json(await runMedia(ask.setScope(context.req.param("id"), request.scope)));
    })
    .post("/ask/chats/:id/stop", async (context) =>
      context.json(await runMedia(ask.stop(context.req.param("id")))),
    )
    .get("/ask/chats/:id/live", (context) => {
      const current = ask.liveAnswer(context.req.param("id"));
      context.header("Cache-Control", "no-store");
      return streamSSE(context, async (stream) => {
        if (!current) {
          await stream.writeSSE({ event: "end", data: "" });
          return;
        }
        await new Promise<void>((resolve) => {
          const send = (event: LiveAnswerEvent) => {
            const written = stream.writeSSE({
              event: event.type,
              data:
                event.type === "delta"
                  ? JSON.stringify(event.text)
                  : event.type === "activity"
                    ? JSON.stringify(event.activity)
                    : "",
            });
            if (event.type === "end") void written.finally(finish);
          };
          const finish = () => {
            current.listeners.delete(send);
            resolve();
          };
          current.listeners.add(send);
          stream.onAbort(finish);
          void stream.writeSSE({
            event: "snapshot",
            data: JSON.stringify({ text: current.text, activity: current.activity }),
          });
        });
      });
    })
    .post(
      "/media",
      sValidator("query", Schema.toStandardSchemaV1(ImportMediaQuery), (result) => {
        if (!result.success)
          throw new MediaError(
            "invalid",
            `Choose whether to transcribe after importing, and up to ${maxTagsPerRecording} tags.`,
          );
      }),
      async (context) => {
        let originalName: string;
        try {
          originalName = decodeURIComponent(context.req.header("x-file-name") ?? "");
        } catch (cause) {
          throw MediaError.fromCode("invalid", "invalidName", cause);
        }
        const length = context.req.header("content-length");
        const query = context.req.valid("query");
        const transcribe = query.transcribe === "true";
        const item = await runMedia(
          Effect.gen(function* () {
            if (transcribe) yield* transcriptions.check();
            return yield* library.import(
              context.req.raw.body,
              originalName,
              length === undefined ? undefined : Number(length),
              transcribe,
              tagIdsIn(query.tags),
            );
          }),
          context.req.raw.signal,
        );
        return context.json(item, 201);
      },
    )
    .delete("/media/:id/file", async (context) =>
      context.json(await runMedia(transcriptions.removeMediaFile(context.req.param("id")))),
    )
    .on(["GET", "HEAD"], "/media/:id/file", async (context, next) => {
      const { item, path } = await runMedia(library.file(context.req.param("id")));
      const response = await serveStatic({
        path,
        onNotFound: () => {
          throw MediaError.fromCode("notFound", "copyMissing");
        },
      })(context, next);
      if (response) {
        response.headers.set("Content-Type", item.contentType);
        response.headers.set("Accept-Ranges", "bytes");
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.set("X-Content-Type-Options", "nosniff");
      }
      return response;
    });
  const routes = app.route("/api", api);
  app.all("/api/*", (context) => context.json({ error: "Not found" }, 404));

  if (staticDirectory) {
    app.use("*", async (context, next) => {
      context.header(
        "Content-Security-Policy",
        [
          "default-src 'self'",
          "connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob:",
          "media-src 'self' blob:",
          "object-src 'none'",
          "frame-src 'none'",
          "frame-ancestors 'none'",
          "base-uri 'none'",
          "form-action 'self'",
        ].join("; "),
      );
      context.header("Referrer-Policy", "no-referrer");
      context.header("X-Content-Type-Options", "nosniff");
      await next();
      if (context.res.headers.get("content-type")?.startsWith("text/html")) {
        context.header("Cache-Control", "no-store");
      }
    });
    app.use("*", serveStatic({ root: staticDirectory }));
    app.get("*", serveStatic({ path: `${staticDirectory}/index.html` }));
  }
  app.onError((error, context) => {
    const { aborted, reason } = context.req.raw.signal;
    if (aborted && (error === reason || error.cause === reason))
      return new Response(null, { status: 499 });
    if (error instanceof MediaError) {
      if (error.reason === "storage") console.error(error);
      return context.json(error.response, errorStatuses[error.reason]);
    }
    console.error(error);
    return context.json({ error: "Local service error" }, 500);
  });
  app.notFound((context) => context.json({ error: "Not found" }, 404));
  return routes;
}

export type AppType = ReturnType<typeof createApp>;

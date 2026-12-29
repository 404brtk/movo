import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { NodeRuntime } from "@effect/platform-node";
import { serve } from "@hono/node-server";
import { Effect, Fiber } from "effect";
import { readServerConfig } from "./config.ts";
import { desktopSession } from "./desktop.ts";
import { createNotifications } from "./notifications.ts";
import { openDatabase } from "./db/database.ts";
import { createApp } from "./http/app.ts";
import { createMediaTools } from "./media-tools/tools.ts";
import { createDownloads } from "./downloads/jobs.ts";
import { createMediaDownloader } from "./downloads/ytdlp.ts";
import { createYtdlp } from "./media-tools/ytdlp.ts";
import { createModels } from "./models/models.ts";
import { acquireDataDirectory, LibraryInUse } from "./instance.ts";
import { createTranscriptions } from "./transcriptions/jobs.ts";
import { createTranscriptionEngine } from "./transcriptions/engine.ts";
import { createMediaLibrary } from "./media/library.ts";
import { createMcpHandler } from "./mcp/server.ts";
import { createAsk } from "./ask/ask.ts";
import { createOverviews } from "./overview/overviews.ts";
import { createTags } from "./tags/tags.ts";
import { createTranslations } from "./translations/jobs.ts";
import { createCorrections } from "./corrections/corrections.ts";
import { createSemanticSearch } from "./semantic/semantic-search.ts";
import { windowsSystemDirectory } from "./process/platform.ts";

const desktop = process.argv.includes("--desktop");

function startupError(code: "configuration" | "libraryBusy" | "portBusy") {
  if (desktop) process.stdout.write(`MOVO_STARTUP_ERROR ${code}\n`);
}

const program = Effect.gen(function* () {
  const config = yield* Effect.try(() => readServerConfig(process.env, { desktop })).pipe(
    Effect.tapError(() => Effect.sync(() => startupError("configuration"))),
  );
  if (process.platform === "win32") yield* Effect.try(() => windowsSystemDirectory());
  yield* acquireDataDirectory(config.dataDirectory).pipe(
    Effect.tapError((error) =>
      error instanceof LibraryInUse ? Effect.sync(() => startupError("libraryBusy")) : Effect.void,
    ),
  );
  const database = yield* openDatabase(config.databasePath);
  const staticDirectory = process.env.NODE_ENV === "production" ? resolve("dist/web") : undefined;
  if (staticDirectory && !existsSync(resolve(staticDirectory, "index.html"))) {
    return yield* Effect.fail(
      new Error("Build the application before starting the production server"),
    );
  }
  const tools = yield* Effect.acquireRelease(
    Effect.sync(() => createMediaTools(config)),
    (managedTools) => managedTools.close(),
  );
  yield* tools.removeObsolete();
  const notifications = desktop
    ? createNotifications((notice) => {
        process.stdout.write(`MOVO_NOTIFICATION ${JSON.stringify(notice)}\n`);
      })
    : undefined;
  const models = yield* Effect.acquireRelease(
    Effect.sync(() => createModels({ database, onFinished: notifications?.model })),
    (manager) => manager.close(),
  );
  const searchByMeaning = yield* Effect.acquireRelease(
    Effect.sync(() => createSemanticSearch(database, models)),
    (service) => service.close(),
  );
  const library = createMediaLibrary(
    database,
    config.dataDirectory,
    () => tools.resolve("ffprobe"),
    searchByMeaning,
  );
  yield* library.recoverDeletions();
  yield* library.removeInterruptedImports();
  yield* library.syncSearchIndex();
  const ytdlp = yield* Effect.acquireRelease(
    Effect.sync(() => createYtdlp(config)),
    (managedYtdlp) => managedYtdlp.close(),
  );
  yield* ytdlp.removeObsolete();
  const downloader = yield* Effect.acquireRelease(
    Effect.sync(() => createMediaDownloader(() => ytdlp.resolve("ytdlp"), tools)),
    (service) => service.closeCollections(),
  );
  const downloads = createDownloads(database, config, tools, downloader, notifications?.downloads);
  const transcriptions = createTranscriptions(
    database,
    config,
    tools,
    createTranscriptionEngine(tools, models),
    {
      wakeCorrections: () => corrections.wake(),
      abortCorrection: (attempt) => corrections.abort(attempt),
      events: notifications?.transcriptions,
    },
  );
  const corrections = createCorrections(database, transcriptions);
  const tags = createTags(database, library);
  const downloadWorker = yield* downloads.start();
  const transcriptionWorker = yield* transcriptions.start();
  const translations = createTranslations(database);
  const translationWorker = yield* translations.start();
  const correctionWorker = yield* corrections.start();
  const meaningWorker = yield* searchByMeaning.start();
  const overviews = yield* Effect.acquireRelease(
    Effect.sync(() => createOverviews(database, { library, transcriptions, translations })),
    (service) => service.close(),
  );
  yield* overviews.recover();
  const mcp = yield* Effect.acquireRelease(
    Effect.sync(() =>
      createMcpHandler({
        library,
        downloads,
        transcriptions,
        overviews,
        translations,
        corrections,
        tags,
        port: config.port,
      }),
    ),
    (handler) => Effect.promise(() => handler.dispose()),
  );
  const ask = yield* Effect.acquireRelease(
    Effect.sync(() =>
      createAsk(database, {
        library,
        downloads,
        transcriptions,
        overviews,
        translations,
        corrections,
        tags,
      }),
    ),
    (service) => service.close(),
  );
  yield* ask.recover();
  const app = createApp(database, config, staticDirectory, {
    tools,
    ytdlp,
    downloader,
    downloads,
    models,
    transcriptions,
    translations,
    corrections,
    mcp,
    ask,
    overviews,
    searchByMeaning,
  });
  yield* Effect.acquireRelease(
    Effect.tryPromise(
      () =>
        new Promise<ReturnType<typeof serve>>((resolveServer, rejectServer) => {
          const server = serve({ fetch: app.fetch, hostname: config.hostname, port: config.port });
          const failed = (error: NodeJS.ErrnoException) => {
            if (error.code === "EADDRINUSE") startupError("portBusy");
            rejectServer(error);
          };
          server.once("error", failed);
          server.once("listening", () => {
            server.off("error", failed);
            resolveServer(server);
          });
        }),
    ),
    (server) =>
      Effect.promise(
        () =>
          new Promise<void>((resolveClose, rejectClose) => {
            server.close((error) => (error ? rejectClose(error) : resolveClose()));
            if ("closeAllConnections" in server) {
              server.closeAllConnections();
            }
          }),
      ),
  );
  if (desktop) process.stdout.write(`MOVO_READY ${config.port}\n`);
  else yield* Effect.log(`Local service listening on http://${config.hostname}:${config.port}`);
  const workers = Effect.all(
    [
      Fiber.join(downloadWorker),
      Fiber.join(transcriptionWorker),
      Fiber.join(translationWorker),
      Fiber.join(correctionWorker),
      Fiber.join(meaningWorker),
    ],
    {
      concurrency: "unbounded",
    },
  );
  return yield* desktop
    ? Effect.raceFirst(workers, desktopSession({ library, transcriptions, tools }))
    : workers;
});

NodeRuntime.runMain(Effect.scoped(program));

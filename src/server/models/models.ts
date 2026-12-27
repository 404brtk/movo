import { Effect, Schema, Semaphore } from "effect";
import {
  ModelId,
  ModelStatus,
  SpeakerModelId,
  TranscriptionModelId,
  type ModelInstallation,
} from "../../shared/contracts/models.ts";
import type { AppDatabase } from "../db/database.ts";
import { idleInstallation, reconcileInstallation } from "../files/installation.ts";
import { errorMessage, MediaError } from "../media/error.ts";
import { createModelCache, huggingFaceCacheDirectory, modelCachePath } from "./cache.ts";
import { modelCatalog, type ModelDefinition, type ModelPaths } from "./catalog.ts";
import {
  readCorrectWithAi,
  readSpeakerModelId,
  readTranscriptionModelId,
  saveCorrectWithAi,
  saveSpeakerModelId,
  saveTranscriptionModelId,
} from "./settings.ts";

const modelError = (cause: unknown) =>
  cause instanceof MediaError ? cause : MediaError.fromCode("storage", "modelPrepare", cause);

const shutdownError = (cause: unknown) =>
  MediaError.fromCode("unavailable", "modelShutdown", cause);

const settingsStorage = <A>(operation: () => A) =>
  Effect.try({
    try: operation,
    catch: (cause) => MediaError.fromCode("storage", "modelSettings", cause),
  });

const missingMessages = {
  transcription: "missingTranscription",
  speakers: "missingSpeakers",
  search: "missingSearch",
} as const;

function createModel(
  cacheDirectory: string,
  definition: ModelDefinition,
  onInstalled: () => void,
  onFinished?: (name: string, success: boolean) => void,
) {
  const files = Object.entries(definition.files).map(([role, file]) => ({
    role,
    file,
    cache: createModelCache(cacheDirectory, file),
  }));
  const bytes = files.reduce((total, { file }) => total + file.bytes, 0);
  const lifetime = new AbortController();
  let installation: ModelInstallation = idleInstallation();
  let running: Promise<void> | undefined;
  let controller: AbortController | undefined;
  let closed = false;
  const availability = async (signal = lifetime.signal) => {
    const states = await Promise.all(files.map(({ cache }) => cache.inspect(signal)));
    return (
      states.find((entry) => entry.state === "broken") ??
      states.find((entry) => entry.state === "missing") ?? { state: "ready", message: null }
    );
  };
  const status = async () => {
    const observed = installation;
    const current = await availability();
    if (!running && installation === observed)
      installation = reconcileInstallation(installation, current.state === "ready");
    return Schema.decodeUnknownSync(ModelStatus)({
      ...definition,
      bytes,
      parts: files.map(({ file, role }) => ({
        role,
        name: file.title,
        bytes: file.bytes,
        license: file.license,
        sourceUrl: file.sourceUrl,
      })),
      ...current,
      installation,
    });
  };
  const download = async (signal: AbortSignal) => {
    const pending = [];
    let completedBytes = 0;
    for (const { file, cache } of files) {
      const current = await cache.inspect(signal);
      if (current.state === "broken")
        throw new MediaError("unavailable", current.message ?? "The cached model needs repair.");
      if (current.state === "ready") completedBytes += file.bytes;
      else pending.push({ file, cache });
    }
    installation = { ...installation, downloadedBytes: completedBytes };
    for (const { file, cache } of pending) {
      signal.throwIfAborted();
      await cache.download(signal, (fileBytes) => {
        const downloadedBytes = completedBytes + fileBytes;
        installation = {
          phase: downloadedBytes === bytes ? "verifying" : "downloading",
          downloadedBytes,
          error: null,
        };
      });
      completedBytes += file.bytes;
    }
    const installed = await availability(signal);
    signal.throwIfAborted();
    if (installed.state !== "ready")
      throw new MediaError(
        "unavailable",
        installed.message ?? errorMessage("modelFileRemoved", { name: definition.name }),
      );
  };
  const failure = (cause: unknown) => (closed ? shutdownError(cause) : modelError(cause));
  return {
    status: () => Effect.tryPromise({ try: status, catch: failure }),
    resolve: () =>
      Effect.tryPromise({
        try: async (): Promise<ModelPaths> => {
          if (closed) throw failure(undefined);
          const current = await status();
          if (current.state === "broken")
            throw new MediaError(
              "unavailable",
              current.message ?? "The cached model needs repair.",
            );
          if (current.state === "missing")
            throw MediaError.withParameters("unavailable", missingMessages[definition.role], {
              name: definition.name,
            });
          return Object.fromEntries(
            files.map(({ role, file }) => [role, modelCachePath(cacheDirectory, file)]),
          );
        },
        catch: failure,
      }),
    install: () =>
      Effect.tryPromise({
        try: async () => {
          const current = await status();
          if (closed) throw failure(undefined);
          if (running || current.state === "ready") return current;
          if (current.state === "broken")
            throw new MediaError(
              "unavailable",
              current.message ?? "The cached model needs repair.",
            );
          controller = new AbortController();
          const operation = controller;
          installation = { phase: "checking", downloadedBytes: 0, error: null };
          const signal = AbortSignal.any([operation.signal, AbortSignal.timeout(30 * 60 * 1000)]);
          running = download(signal)
            .then(() => {
              onInstalled();
              installation = { ...installation, phase: "complete" };
              onFinished?.(definition.name, true);
              return undefined;
            })
            .catch((cause: unknown) => {
              const cleanupFailed = cause instanceof MediaError && cause.reason === "storage";
              const cancelled = operation.signal.aborted && !closed && !cleanupFailed;
              installation = {
                ...installation,
                phase: cleanupFailed
                  ? "failed"
                  : closed
                    ? "interrupted"
                    : cancelled
                      ? "cancelled"
                      : "failed",
                error: cancelled
                  ? null
                  : closed && !cleanupFailed
                    ? errorMessage("modelInterrupted")
                    : modelError(cause).message,
              };
              if (installation.phase === "failed") onFinished?.(definition.name, false);
            })
            .finally(() => {
              running = undefined;
              controller = undefined;
            });
          return Schema.decodeUnknownSync(ModelStatus)({ ...current, installation });
        },
        catch: failure,
      }),
    cancel: () =>
      Effect.tryPromise({
        try: async () => {
          controller?.abort();
          await running;
          return status();
        },
        catch: failure,
      }),
    close: () =>
      Effect.promise(async () => {
        closed = true;
        controller?.abort();
        await running;
        lifetime.abort();
      }),
  };
}

export function createModels({
  database,
  cacheDirectory = huggingFaceCacheDirectory(),
  definitions = modelCatalog,
  onFinished,
}: {
  database: AppDatabase;
  cacheDirectory?: string;
  definitions?: readonly ModelDefinition[];
  onFinished?: ((name: string, success: boolean) => void) | undefined;
}) {
  const models = new Map(
    definitions.map((definition) => [
      definition.id,
      {
        definition,
        ...createModel(
          cacheDirectory,
          definition,
          () => {
            if (Schema.is(TranscriptionModelId)(definition.id))
              saveTranscriptionModelId(database, definition.id);
            if (Schema.is(SpeakerModelId)(definition.id))
              saveSpeakerModelId(database, definition.id);
          },
          onFinished,
        ),
      },
    ]),
  );
  const choosing = Semaphore.makeUnsafe(1);
  const model = (id: string) => {
    const found = Schema.is(ModelId)(id) ? models.get(id) : undefined;
    return found
      ? Effect.succeed(found)
      : Effect.fail(MediaError.fromCode("notFound", "modelMissing"));
  };
  const requireInstalled = (
    id: ModelId,
    missingMessage: "transcriptionModelMissing" | "speakerModelMissing",
  ) =>
    Effect.gen(function* () {
      const chosen = yield* model(id);
      const status = yield* chosen.status();
      if (status.state !== "ready")
        yield* Effect.fail(
          status.state === "broken"
            ? new MediaError("invalid", status.message ?? "The cached model needs repair.")
            : MediaError.withParameters("invalid", missingMessage, {
                name: chosen.definition.name,
              }),
        );
    });
  return {
    list: () =>
      Effect.all({
        models: Effect.forEach([...models.values()], (entry) => entry.status()),
        transcriptionModelId: settingsStorage(() => readTranscriptionModelId(database)),
        speakerModelId: settingsStorage(() => readSpeakerModelId(database)),
        correctWithAi: settingsStorage(() => readCorrectWithAi(database)),
      }),
    chooseCorrection: (correctWithAi: boolean) =>
      settingsStorage(() => {
        saveCorrectWithAi(database, correctWithAi);
        return { correctWithAi };
      }),
    chooseTranscription: (transcriptionModelId: TranscriptionModelId) =>
      Effect.gen(function* () {
        yield* requireInstalled(transcriptionModelId, "transcriptionModelMissing");
        yield* settingsStorage(() => saveTranscriptionModelId(database, transcriptionModelId));
        return { transcriptionModelId };
      }).pipe(Semaphore.withPermit(choosing)),
    chooseSpeakerLabels: (speakerModelId: SpeakerModelId | null) =>
      Effect.gen(function* () {
        if (speakerModelId !== null) yield* requireInstalled(speakerModelId, "speakerModelMissing");
        yield* settingsStorage(() => saveSpeakerModelId(database, speakerModelId));
        return { speakerModelId };
      }).pipe(Semaphore.withPermit(choosing)),
    resolve: (id: string) => Effect.flatMap(model(id), (entry) => entry.resolve()),
    install: (id: string) => Effect.flatMap(model(id), (entry) => entry.install()),
    cancel: (id: string) => Effect.flatMap(model(id), (entry) => entry.cancel()),
    close: () =>
      Effect.forEach([...models.values()], (entry) => entry.close(), {
        concurrency: "unbounded",
        discard: true,
      }),
  };
}

export type Models = ReturnType<typeof createModels>;

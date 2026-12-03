import type { LanguageModel } from "ai";
import { Cause, Effect, Exit, Semaphore } from "effect";
import { findConnection } from "../ask/connections.ts";
import { providerError } from "../ask/model-errors.ts";
import type { languageModel } from "../ask/providers.ts";
import type { AppDatabase } from "../db/database.ts";
import { MediaError } from "../media/error.ts";
import { modelOutputTimeout, streamResponse, type ModelRequest } from "./passage-batches.ts";

export const cloudConcurrency = 2;

const disconnected = () =>
  new MediaError("unavailable", "The model connection was removed. Connect a model and try again.");

const rejectedKey = (error: unknown) => {
  const status = providerError(error)?.statusCode;
  return status === 401 || status === 403;
};

export function createModelRequests(database: AppDatabase, createModel: typeof languageModel) {
  const cloudRequests = Semaphore.makeUnsafe(cloudConcurrency);
  return ({
    connectionId,
    modelId,
    signal,
    ensureSource,
  }: {
    connectionId: string | null;
    modelId: string;
    signal: AbortSignal;
    ensureSource: () => void;
  }) => {
    const connection = connectionId ? findConnection(database, connectionId) : undefined;
    if (!connection) throw disconnected();
    const assertCurrent = () => {
      ensureSource();
      const latest = findConnection(database, connection.id);
      if (!latest) throw disconnected();
      return latest;
    };
    let reached = { verifiedAt: connection.verifiedAt, model: createModel(connection, modelId) };
    const currentModel = () => {
      const latest = assertCurrent();
      if (latest.verifiedAt !== reached.verifiedAt)
        reached = { verifiedAt: latest.verifiedAt, model: createModel(latest, modelId) };
      return reached.model;
    };
    const cloud = connection.kind !== "server";
    const stream = async (options: ModelRequest) => {
      signal.throwIfAborted();
      const send = (model: LanguageModel) =>
        streamResponse({ ...options, model, timeout: modelOutputTimeout, maxRetries: 1 });
      const model = currentModel();
      const verifiedAt = reached.verifiedAt;
      try {
        return await send(model);
      } catch (cause) {
        if (!rejectedKey(cause) || signal.aborted) throw cause;
        const renewed = currentModel();
        if (reached.verifiedAt === verifiedAt) throw cause;
        return send(renewed);
      }
    };
    const generate = async (options: ModelRequest) => {
      if (!cloud) return stream(options);
      const exit = await Effect.runPromiseExit(
        Effect.tryPromise({ try: () => stream(options), catch: (cause) => cause }).pipe(
          Semaphore.withPermit(cloudRequests),
        ),
        { signal },
      );
      if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);
      return exit.value;
    };
    return { connection, cloud, generate, assertCurrent };
  };
}

export type ModelRequests = ReturnType<typeof createModelRequests>;
export type RequestedModel = ReturnType<ModelRequests>;

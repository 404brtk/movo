import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import { Schema } from "effect";
import {
  localServers,
  providerNames,
  type AiModel,
  type ConnectionKind,
  type LocalServer,
} from "../../shared/contracts/ask.ts";
import { errorMessage, MediaError } from "../media/error.ts";
import { isRejectedKeyStatus } from "./model-errors.ts";

export interface ConnectionSecret {
  kind: ConnectionKind;
  baseUrl: string | null;
  apiKey: string | null;
}

const listTimeoutMs = 15_000;
const localProbeTimeoutMs = 1500;
const ollamaShowConcurrency = 4;

const OpenAiModels = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({ id: Schema.String, owned_by: Schema.optional(Schema.String) }),
  ),
});
const LlamaCppProps = Schema.Struct({
  default_generation_settings: Schema.optional(
    Schema.Struct({ n_ctx: Schema.optional(Schema.Number) }),
  ),
  chat_template_caps: Schema.optional(
    Schema.Struct({ supports_tools: Schema.optional(Schema.Boolean) }),
  ),
});
const AnthropicModels = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      display_name: Schema.String,
      max_input_tokens: Schema.optional(Schema.NullOr(Schema.Number)),
      lifecycle: Schema.optional(Schema.String),
    }),
  ),
  has_more: Schema.Boolean,
  last_id: Schema.NullOr(Schema.String),
});
const GeminiModels = Schema.Struct({
  models: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      displayName: Schema.optional(Schema.String),
      inputTokenLimit: Schema.optional(Schema.NullOr(Schema.Number)),
      supportedGenerationMethods: Schema.optional(Schema.Array(Schema.String)),
    }),
  ),
  nextPageToken: Schema.optional(Schema.String),
});
const OpenRouterModels = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      supported_parameters: Schema.Array(Schema.String),
      context_length: Schema.optional(Schema.NullOr(Schema.Number)),
      top_provider: Schema.optional(
        Schema.NullOr(
          Schema.Struct({ context_length: Schema.optional(Schema.NullOr(Schema.Number)) }),
        ),
      ),
    }),
  ),
});
const OllamaShow = Schema.Struct({ capabilities: Schema.optional(Schema.Array(Schema.String)) });
const OllamaRunning = Schema.Struct({
  models: Schema.Array(
    Schema.Struct({ name: Schema.String, context_length: Schema.optional(Schema.Number) }),
  ),
});
const LmStudioModels = Schema.Struct({
  models: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      capabilities: Schema.optional(
        Schema.Struct({ trained_for_tool_use: Schema.optional(Schema.Boolean) }),
      ),
      loaded_instances: Schema.optional(
        Schema.Array(
          Schema.Struct({
            config: Schema.optional(
              Schema.Struct({ context_length: Schema.optional(Schema.Number) }),
            ),
          }),
        ),
      ),
    }),
  ),
});

export const unnamedServer = errorMessage("unnamedServer");

const fetchWithoutRedirects: typeof fetch = (input, init) =>
  fetch(input, { ...init, redirect: "error" });

async function requestJson<S extends Schema.ConstraintDecoder<unknown>>(
  source: string,
  url: string,
  init: Omit<RequestInit, "signal"> & { timeoutMs: number; signal?: AbortSignal | undefined },
  schema: S,
): Promise<S["Type"]> {
  const { timeoutMs, signal, ...request } = init;
  const timeout = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetchWithoutRedirects(url, {
      ...request,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (cause) {
    throw MediaError.withParameters(
      "unavailable",
      timeout.aborted ? "providerTimeout" : "providerUnreachable",
      { source },
      cause,
    );
  }
  const keyRejected = () =>
    source === unnamedServer
      ? MediaError.fromCode("invalid", "serverKey")
      : MediaError.withParameters("invalid", "providerKey", { source });
  if (isRejectedKeyStatus(response.status)) throw keyRejected();
  if (!response.ok) {
    if (
      response.status === 400 &&
      isRejectedKeyStatus(response.status, await response.text().catch(() => ""))
    )
      throw keyRejected();
    throw MediaError.withParameters("unavailable", "providerHttp", {
      source,
      status: response.status,
    });
  }
  try {
    return Schema.decodeUnknownSync(schema)(await response.json());
  } catch (cause) {
    throw MediaError.withParameters("unavailable", "providerList", { source }, cause);
  }
}

const bearer = (apiKey: string | null): Record<string, string> =>
  apiKey ? { authorization: `Bearer ${apiKey}` } : {};

const positiveCount = (value: number | null | undefined) =>
  value !== null && value !== undefined && value > 0 ? value : null;

function nextCursor(seen: Set<string>, next: string | null | undefined, source: string) {
  if (!next) return undefined;
  if (seen.has(next)) throw MediaError.withParameters("unavailable", "providerList", { source });
  seen.add(next);
  return next;
}

const nonChatOpenAiFamilies =
  /embedding|tts|whisper|transcribe|dall-e|image|moderation|realtime|audio|sora|babbage|davinci|search/u;

export const isOpenAiChatModel = (id: string) => !nonChatOpenAiFamilies.test(id);

const nonChatGeminiFamilies =
  /(?:^|[-./])(?:aqa|tts|veo|lyria|imagen)(?:[-./]|$)|embedding|image|nano-banana|audio|transcribe|translate|robotics|computer-use|deep-research|decision/iu;

export const isGeminiChatModel = (id: string) => !nonChatGeminiFamilies.test(id);

async function listGemini(apiKey: string, signal?: AbortSignal) {
  const models: AiModel[] = [];
  const seenTokens = new Set<string>();
  let pageToken: string | undefined;
  do {
    const url = new URL("https://generativelanguage.googleapis.com/v1beta/models");
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const page: typeof GeminiModels.Type = await requestJson(
      providerNames.gemini,
      url.href,
      {
        headers: { "x-goog-api-key": apiKey },
        signal,
        timeoutMs: listTimeoutMs,
      },
      GeminiModels,
    );
    for (const model of page.models) {
      if (!model.supportedGenerationMethods?.includes("generateContent")) continue;
      const id = model.name.replace(/^models\//u, "");
      if (!id || !isGeminiChatModel(id)) continue;
      models.push({
        id,
        name: model.displayName?.trim() || id,
        contextTokens: positiveCount(model.inputTokenLimit),
        tools: id.startsWith("gemini-") ? "yes" : "unknown",
      });
    }
    pageToken = nextCursor(seenTokens, page.nextPageToken, providerNames.gemini);
  } while (pageToken);
  return models;
}

async function listAnthropic(apiKey: string, signal?: AbortSignal) {
  const models: AiModel[] = [];
  const seenCursors = new Set<string>();
  let after: string | undefined;
  do {
    const url = new URL("https://api.anthropic.com/v1/models");
    url.searchParams.set("limit", "1000");
    url.searchParams.set("lifecycle", "active");
    if (after) url.searchParams.set("after_id", after);
    const page: typeof AnthropicModels.Type = await requestJson(
      providerNames.anthropic,
      url.href,
      {
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        signal,
        timeoutMs: listTimeoutMs,
      },
      AnthropicModels,
    );
    for (const model of page.data)
      if ((model.lifecycle ?? "active") === "active")
        models.push({
          id: model.id,
          name: model.display_name,
          contextTokens: positiveCount(model.max_input_tokens),
          tools: "yes",
        });
    after = page.has_more
      ? nextCursor(seenCursors, page.last_id, providerNames.anthropic)
      : undefined;
  } while (after);
  return models;
}

async function listOpenAi(apiKey: string, signal?: AbortSignal) {
  const page = await requestJson(
    providerNames.openai,
    "https://api.openai.com/v1/models",
    { headers: bearer(apiKey), signal, timeoutMs: listTimeoutMs },
    OpenAiModels,
  );
  return page.data
    .filter((model) => isOpenAiChatModel(model.id))
    .map((model): AiModel => ({ id: model.id, name: model.id, contextTokens: null, tools: "yes" }))
    .toSorted((first, second) => second.id.localeCompare(first.id));
}

async function listOpenRouter(apiKey: string, signal?: AbortSignal) {
  const request = { headers: bearer(apiKey), signal, timeoutMs: listTimeoutMs };
  const [, page] = await Promise.all([
    requestJson(
      providerNames.openrouter,
      "https://openrouter.ai/api/v1/key",
      request,
      Schema.Unknown,
    ),
    requestJson(
      providerNames.openrouter,
      "https://openrouter.ai/api/v1/models?output_modalities=text",
      request,
      OpenRouterModels,
    ),
  ]);
  return page.data.map((model): AiModel => ({
    id: model.id,
    name: model.name,
    contextTokens: positiveCount(model.top_provider?.context_length ?? model.context_length),
    tools: model.supported_parameters.includes("tools") ? "yes" : "no",
  }));
}

async function ollamaToolSupport(baseUrl: string, apiKey: string | null, id: string) {
  try {
    const shown = await requestJson(
      unnamedServer,
      `${baseUrl}/api/show`,
      {
        method: "POST",
        headers: { ...bearer(apiKey), "content-type": "application/json" },
        body: JSON.stringify({ model: id }),
        timeoutMs: localProbeTimeoutMs * 2,
      },
      OllamaShow,
    );
    if (!shown.capabilities) return "unknown";
    return shown.capabilities.includes("tools") ? "yes" : "no";
  } catch {
    return "unknown";
  }
}

type ServerDetails = Map<string, Pick<AiModel, "tools" | "contextTokens">>;

async function lmStudioDetails(baseUrl: string, apiKey: string | null): Promise<ServerDetails> {
  const listing = await requestJson(
    unnamedServer,
    `${baseUrl}/api/v1/models`,
    { headers: bearer(apiKey), timeoutMs: localProbeTimeoutMs * 2 },
    LmStudioModels,
  );
  return new Map(
    listing.models.map((model) => [
      model.key,
      {
        tools:
          model.capabilities?.trained_for_tool_use === undefined
            ? "unknown"
            : model.capabilities.trained_for_tool_use
              ? "yes"
              : "no",
        contextTokens: positiveCount(model.loaded_instances?.[0]?.config?.context_length),
      },
    ]),
  );
}

async function ollamaDetails(
  baseUrl: string,
  apiKey: string | null,
  ids: readonly string[],
): Promise<ServerDetails> {
  const running = await requestJson(
    unnamedServer,
    `${baseUrl}/api/ps`,
    { headers: bearer(apiKey), timeoutMs: localProbeTimeoutMs * 2 },
    OllamaRunning,
  );
  const contexts = new Map(
    running.models.map((model) => [model.name, positiveCount(model.context_length)]),
  );
  const details: ServerDetails = new Map();
  for (let start = 0; start < ids.length; start += ollamaShowConcurrency) {
    const batch = ids.slice(start, start + ollamaShowConcurrency);
    const support = await Promise.all(batch.map((id) => ollamaToolSupport(baseUrl, apiKey, id)));
    batch.forEach((id, index) =>
      details.set(id, {
        tools: support[index] ?? "unknown",
        contextTokens: contexts.get(id) ?? null,
      }),
    );
  }
  return details;
}

async function llamaCppDetails(
  baseUrl: string,
  apiKey: string | null,
  ids: readonly string[],
): Promise<ServerDetails> {
  const props = await requestJson(
    unnamedServer,
    `${baseUrl}/props`,
    { headers: bearer(apiKey), timeoutMs: localProbeTimeoutMs * 2 },
    LlamaCppProps,
  );
  const supportsTools = props.chat_template_caps?.supports_tools;
  const detail = {
    tools: supportsTools === undefined ? "unknown" : supportsTools ? "yes" : "no",
    contextTokens: positiveCount(props.default_generation_settings?.n_ctx),
  } as const;
  return new Map(ids.map((id) => [id, detail]));
}

async function serverDetails(
  baseUrl: string,
  apiKey: string | null,
  ids: readonly string[],
  llamaCpp: boolean,
) {
  if (llamaCpp)
    try {
      return await llamaCppDetails(baseUrl, apiKey, ids);
    } catch {
      return new Map() as ServerDetails;
    }
  try {
    return await lmStudioDetails(baseUrl, apiKey);
  } catch {
    try {
      return await ollamaDetails(baseUrl, apiKey, ids);
    } catch {
      return new Map() as ServerDetails;
    }
  }
}

async function listServer(baseUrl: string, apiKey: string | null, signal?: AbortSignal) {
  const page = await requestJson(
    unnamedServer,
    `${baseUrl}/v1/models`,
    { headers: bearer(apiKey), signal, timeoutMs: listTimeoutMs },
    OpenAiModels,
  );
  const ids = page.data.map((model) => model.id);
  const details = await serverDetails(
    baseUrl,
    apiKey,
    ids,
    page.data.some((model) => model.owned_by === "llamacpp"),
  );
  return ids.map((id): AiModel => ({
    id,
    name: id,
    contextTokens: details.get(id)?.contextTokens ?? null,
    tools: details.get(id)?.tools ?? "unknown",
  }));
}

const modelLists: Record<
  ConnectionKind,
  (connection: ConnectionSecret, signal?: AbortSignal) => Promise<AiModel[]>
> = {
  anthropic: (connection, signal) => listAnthropic(connection.apiKey ?? "", signal),
  gemini: (connection, signal) => listGemini(connection.apiKey ?? "", signal),
  openai: (connection, signal) => listOpenAi(connection.apiKey ?? "", signal),
  openrouter: (connection, signal) => listOpenRouter(connection.apiKey ?? "", signal),
  server: (connection, signal) => listServer(connection.baseUrl ?? "", connection.apiKey, signal),
};

export const listModels = (connection: ConnectionSecret, signal?: AbortSignal) =>
  modelLists[connection.kind](connection, signal);

export async function detectLocalServers(signal?: AbortSignal) {
  const found = await Promise.all(
    localServers.map(async ({ name, port, ownedBy }): Promise<LocalServer | null> => {
      const baseUrl = `http://127.0.0.1:${port}`;
      try {
        const page = await requestJson(
          name,
          `${baseUrl}/v1/models`,
          { signal, timeoutMs: localProbeTimeoutMs },
          OpenAiModels,
        );
        if (ownedBy && !page.data.some((model) => model.owned_by === ownedBy)) return null;
        return { name, baseUrl, modelIds: page.data.map((model) => model.id) };
      } catch {
        return null;
      }
    }),
  );
  return found.filter((server) => server !== null);
}

const keyOf = (connection: ConnectionSecret) =>
  connection.apiKey ? { apiKey: connection.apiKey } : {};

const modelFactories: Record<
  ConnectionKind,
  (connection: ConnectionSecret, modelId: string) => LanguageModel
> = {
  anthropic: (connection, modelId) => createAnthropic(keyOf(connection))(modelId),
  gemini: (connection, modelId) => createGoogle(keyOf(connection))(modelId),
  openai: (connection, modelId) => createOpenAI(keyOf(connection))(modelId),
  openrouter: (connection, modelId) =>
    createOpenRouter({
      ...keyOf(connection),
      extraBody: { plugins: [{ id: "context-compression", enabled: false }] },
    })(modelId),
  server: (connection, modelId) =>
    createOpenAICompatible({
      name: "server",
      baseURL: `${connection.baseUrl}/v1`,
      fetch: fetchWithoutRedirects,
      ...keyOf(connection),
    })(modelId),
};

export const languageModel = (connection: ConnectionSecret, modelId: string) =>
  modelFactories[connection.kind](connection, modelId);

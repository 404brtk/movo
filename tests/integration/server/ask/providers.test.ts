import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { generateText, streamText } from "ai";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { isContextOverflow } from "../../../../src/server/ask/model-errors.ts";
import {
  isGeminiChatModel,
  isOpenAiChatModel,
  languageModel,
  listModels,
} from "../../../../src/server/ask/providers.ts";
import { MediaError } from "../../../../src/server/media/error.ts";

type Handler = (path: string, body: string) => { status?: number; json?: unknown } | undefined;

async function serve(handler: Handler) {
  const requests: string[] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let body = "";
    request.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on("end", () => {
      const path = request.url ?? "";
      requests.push(`${request.method} ${path} ${request.headers.authorization ?? ""}`.trim());
      const reply = handler(path, body);
      response.statusCode = reply?.status ?? (reply ? 200 : 404);
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(reply?.json ?? { error: "not found" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The test server has no port.");
  const { port } = address;
  return { baseUrl: `http://127.0.0.1:${port}`, requests };
}

const openAiList = (ids: string[]) => ({
  json: { object: "list", data: ids.map((id) => ({ id })) },
});

const openRouterReplies = (keyStatus: number) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === "https://openrouter.ai/api/v1/key")
      return Response.json({ data: { label: "movo" } }, { status: keyStatus });
    return Response.json({
      data: [
        {
          id: "anthropic/claude",
          name: "Anthropic: Claude",
          context_length: 200_000,
          supported_parameters: ["tools"],
        },
        {
          id: "vendor/wide",
          name: "Vendor: Wide",
          context_length: 1_048_576,
          top_provider: { context_length: 262_144 },
          supported_parameters: [],
        },
      ],
    });
  });

describe("Anthropic", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects repeated pagination cursors", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({
        data: [],
        has_more: true,
        last_id: "stuck",
      }),
    );
    await expect(
      listModels({ kind: "anthropic", baseUrl: null, apiKey: "sk-ant-live" }),
    ).rejects.toMatchObject({ reason: "unavailable", code: "providerList" });
  });
});

describe("OpenAI", () => {
  it("keeps chat models from OpenAI's list and leaves out other model families", () => {
    expect(["gpt-5.5", "o4-mini", "gpt-4.1"].filter(isOpenAiChatModel)).toHaveLength(3);
    expect(
      [
        "text-embedding-3-large",
        "tts-1",
        "whisper-1",
        "gpt-4o-transcribe",
        "dall-e-3",
        "gpt-image-1",
        "omni-moderation-latest",
        "gpt-4o-realtime-preview",
        "gpt-4o-audio-preview",
        "sora-2",
        "babbage-002",
        "gpt-4o-search-preview",
      ].filter(isOpenAiChatModel),
    ).toEqual([]);
  });
});

describe("OpenRouter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects a key its public model list would accept", async () => {
    openRouterReplies(401);
    await expect(
      listModels({ kind: "openrouter", baseUrl: null, apiKey: "sk-or-dead" }),
    ).rejects.toEqual(
      new MediaError(
        "invalid",
        "OpenRouter didn't accept this key. Check that you copied it completely and try again.",
        undefined,
        "providerKey",
        { source: "OpenRouter" },
      ),
    );
  });

  it("lists text models with their tool capability and serving provider context", async () => {
    const fetch = openRouterReplies(200);
    expect(await listModels({ kind: "openrouter", baseUrl: null, apiKey: "sk-or-live" })).toEqual([
      { id: "anthropic/claude", name: "Anthropic: Claude", contextTokens: 200_000, tools: "yes" },
      { id: "vendor/wide", name: "Vendor: Wide", contextTokens: 262_144, tools: "no" },
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("asks OpenRouter to reject a prompt that is too long rather than compress it", async () => {
    const bodies: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      bodies.push(typeof init?.body === "string" ? JSON.parse(init.body) : null);
      return Response.json(
        { error: { message: "This endpoint's maximum context length is 8192 tokens." } },
        { status: 400 },
      );
    });
    const errors: unknown[] = [];
    const result = streamText({
      model: languageModel(
        { kind: "openrouter", baseUrl: null, apiKey: "sk-or-live" },
        "vendor/small",
      ),
      prompt: "A long transcript",
      maxRetries: 0,
      onError: ({ error }) => {
        errors.push(error);
      },
    });
    await result.consumeStream();
    expect(bodies[0]).toMatchObject({
      plugins: [{ id: "context-compression", enabled: false }],
    });
    expect(errors).toHaveLength(1);
    expect(isContextOverflow(errors[0])).toBe(true);
  });
});

describe("Gemini", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps chat models from Gemini's list and leaves out other model families", () => {
    expect(
      [
        "gemini-2.5-flash",
        "gemini-2.5-pro",
        "gemini-2.5-flash-lite",
        "gemini-3-flash-preview",
        "gemini-3.1-pro-preview",
        "gemma-3-27b-it",
      ].filter(isGeminiChatModel),
    ).toHaveLength(6);
    expect(
      [
        "gemini-embedding-001",
        "text-embedding-004",
        "imagen-3.0-generate-002",
        "veo-3.0-generate-001",
        "lyria-3-pro-preview",
        "aqa",
        "gemini-2.5-flash-preview-tts",
        "gemini-2.5-flash-image",
        "nano-banana-pro-preview",
        "gemini-2.5-flash-native-audio-preview",
        "gemini-3.5-transcribe",
        "gemini-3.5-live-translate-preview",
        "gemini-robotics-er-1.5-preview",
        "gemini-2.5-computer-use-preview-10-2025",
        "deep-research-pro-preview-12-2025",
        "gemini-decision-1",
      ].filter(isGeminiChatModel),
    ).toEqual([]);
  });

  it("paginates models with x-goog-api-key, filters non-chat models and marks non-Gemini tool support unknown", async () => {
    const calls: { url: string; key: string | null }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
      calls.push({ url, key: headers.get("x-goog-api-key") });
      if (url === "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000")
        return Response.json({
          models: [
            {
              name: "models/gemini-2.5-flash",
              displayName: "Gemini 2.5 Flash",
              inputTokenLimit: 1_048_576,
              supportedGenerationMethods: ["generateContent", "countTokens"],
            },
            {
              name: "models/gemini-2.5-flash-image",
              displayName: "Gemini 2.5 Flash Image",
              inputTokenLimit: 32_768,
              supportedGenerationMethods: ["generateContent"],
            },
            {
              name: "models/text-embedding-004",
              displayName: "Text Embedding 004",
              inputTokenLimit: 2048,
              supportedGenerationMethods: ["embedContent"],
            },
          ],
          nextPageToken: "page-2",
        });
      if (
        url ===
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=page-2"
      )
        return Response.json({
          models: [
            {
              name: "models/gemma-3-27b-it",
              displayName: "Gemma 3 27B",
              inputTokenLimit: 131_072,
              supportedGenerationMethods: ["generateContent"],
            },
            {
              name: "models/learnlm-2.0-flash-experimental",
              displayName: "LearnLM 2.0 Flash",
              inputTokenLimit: 1_048_576,
              supportedGenerationMethods: ["generateContent"],
            },
            {
              name: "models/gemini-2.5-pro",
              inputTokenLimit: 0,
              supportedGenerationMethods: ["generateContent"],
            },
          ],
        });
      return Response.json({ error: { message: "not found" } }, { status: 404 });
    });

    expect(await listModels({ kind: "gemini", baseUrl: null, apiKey: "AIza-live-key" })).toEqual([
      {
        id: "gemini-2.5-flash",
        name: "Gemini 2.5 Flash",
        contextTokens: 1_048_576,
        tools: "yes",
      },
      {
        id: "gemma-3-27b-it",
        name: "Gemma 3 27B",
        contextTokens: 131_072,
        tools: "unknown",
      },
      {
        id: "learnlm-2.0-flash-experimental",
        name: "LearnLM 2.0 Flash",
        contextTokens: 1_048_576,
        tools: "unknown",
      },
      {
        id: "gemini-2.5-pro",
        name: "gemini-2.5-pro",
        contextTokens: null,
        tools: "yes",
      },
    ]);
    expect(calls).toEqual([
      {
        url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
        key: "AIza-live-key",
      },
      {
        url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=page-2",
        key: "AIza-live-key",
      },
    ]);
  });

  it("rejects malformed model payloads and repeated pagination tokens", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({}));
    await expect(
      listModels({ kind: "gemini", baseUrl: null, apiKey: "AIza-live-key" }),
    ).rejects.toMatchObject({ reason: "unavailable", code: "providerList" });

    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ models: [], nextPageToken: "stuck" }),
    );
    await expect(
      listModels({ kind: "gemini", baseUrl: null, apiKey: "AIza-live-key" }),
    ).rejects.toMatchObject({ reason: "unavailable", code: "providerList" });
  });

  it.each([
    [
      "API_KEY_INVALID",
      {
        code: 400,
        message: "API key not valid. Please pass a valid API key.",
        status: "INVALID_ARGUMENT",
        details: [{ reason: "API_KEY_INVALID" }],
      },
    ],
    [
      "API_KEY_EXPIRED",
      {
        code: 400,
        message: "API key expired. Please renew the API key.",
        status: "INVALID_ARGUMENT",
        details: [{ reason: "API_KEY_EXPIRED" }],
      },
    ],
  ])("reports Gemini's HTTP 400 %s as a rejected key", async (_label, error) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ error }, { status: 400 }));
    await expect(
      listModels({ kind: "gemini", baseUrl: null, apiKey: "AIza-bad-key" }),
    ).rejects.toEqual(
      new MediaError(
        "invalid",
        "Gemini didn't accept this key. Check that you copied it completely and try again.",
        undefined,
        "providerKey",
        { source: "Gemini" },
      ),
    );
  });

  it("recognizes Gemini's context overflow response from languageModel", async () => {
    const requests: { url: string; key: string | null }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
      requests.push({ url, key: headers.get("x-goog-api-key") });
      return Response.json(
        {
          error: {
            code: 400,
            message:
              "The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).",
            status: "INVALID_ARGUMENT",
          },
        },
        { status: 400 },
      );
    });
    const errors: unknown[] = [];
    const result = streamText({
      model: languageModel(
        { kind: "gemini", baseUrl: null, apiKey: "AIza-live-key" },
        "gemini-2.5-flash",
      ),
      prompt: "A long transcript",
      maxRetries: 0,
      onError: ({ error }) => {
        errors.push(error);
      },
    });
    await result.consumeStream();
    expect(requests).toEqual([
      {
        url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse",
        key: "AIza-live-key",
      },
    ]);
    expect(errors).toHaveLength(1);
    expect(isContextOverflow(errors[0])).toBe(true);
  });
});

describe("own servers", () => {
  it("disallows HTTP redirects for model requests", async () => {
    const request = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json({ error: { message: "Access denied" } }, { status: 401 }),
      );
    const baseUrl = "http://127.0.0.1:1234";
    await expect(
      generateText({
        model: languageModel({ kind: "server", baseUrl, apiKey: null }, "local-model"),
        prompt: "Hello",
        maxRetries: 0,
      }),
    ).rejects.toThrow("Access denied");
    expect(request).toHaveBeenCalledWith(
      `${baseUrl}/v1/chat/completions`,
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("reads tool support and the loaded context from LM Studio", async () => {
    const { baseUrl } = await serve((path) => {
      if (path === "/v1/models") return openAiList(["qwen2.5-7b-instruct", "tiny-model"]);
      if (path === "/api/v1/models")
        return {
          json: {
            models: [
              {
                type: "llm",
                key: "qwen2.5-7b-instruct",
                capabilities: { vision: false, trained_for_tool_use: true },
                loaded_instances: [{ id: "qwen", config: { context_length: 16384 } }],
                max_context_length: 32768,
              },
              {
                type: "llm",
                key: "tiny-model",
                capabilities: { vision: false, trained_for_tool_use: false },
                loaded_instances: [],
              },
            ],
          },
        };
      return undefined;
    });
    expect(await listModels({ kind: "server", baseUrl, apiKey: null })).toEqual([
      {
        id: "qwen2.5-7b-instruct",
        name: "qwen2.5-7b-instruct",
        contextTokens: 16384,
        tools: "yes",
      },
      { id: "tiny-model", name: "tiny-model", contextTokens: null, tools: "no" },
    ]);
  });

  it("reads tool support from Ollama's model details and the context of running models", async () => {
    const { baseUrl, requests } = await serve((path, body) => {
      if (path === "/v1/models") return openAiList(["qwen3:8b", "gemma:2b"]);
      if (path === "/api/ps")
        return {
          json: { models: [{ name: "qwen3:8b", model: "qwen3:8b", context_length: 4096 }] },
        };
      if (path === "/api/show")
        return {
          json: {
            capabilities: body.includes("qwen3") ? ["completion", "tools"] : ["completion"],
          },
        };
      return undefined;
    });
    expect(await listModels({ kind: "server", baseUrl, apiKey: "local-key-1" })).toEqual([
      { id: "qwen3:8b", name: "qwen3:8b", contextTokens: 4096, tools: "yes" },
      { id: "gemma:2b", name: "gemma:2b", contextTokens: null, tools: "no" },
    ]);
    expect(requests).toContain("GET /v1/models Bearer local-key-1");
  });

  it("reads tool support and the context from llama-server's properties", async () => {
    const { baseUrl, requests } = await serve((path) => {
      if (path === "/v1/models")
        return { json: { data: [{ id: "gemma-4-E4B-it-GGUF:Q4_K_M", owned_by: "llamacpp" }] } };
      if (path === "/props")
        return {
          json: {
            default_generation_settings: { n_ctx: 131_072 },
            chat_template_caps: { supports_tools: true },
          },
        };
      return undefined;
    });
    expect(await listModels({ kind: "server", baseUrl, apiKey: null })).toEqual([
      {
        id: "gemma-4-E4B-it-GGUF:Q4_K_M",
        name: "gemma-4-E4B-it-GGUF:Q4_K_M",
        contextTokens: 131_072,
        tools: "yes",
      },
    ]);
    expect(requests).toEqual(["GET /v1/models", "GET /props"]);
  });

  it("lists models of other OpenAI-compatible servers without capability data", async () => {
    const { baseUrl } = await serve((path) =>
      path === "/v1/models" ? openAiList(["llama"]) : undefined,
    );
    expect(await listModels({ kind: "server", baseUrl, apiKey: null })).toEqual([
      { id: "llama", name: "llama", contextTokens: null, tools: "unknown" },
    ]);
  });

  it("reports a server that rejects the key", async () => {
    const { baseUrl } = await serve(() => ({ status: 401, json: { error: "unauthorized" } }));
    await expect(listModels({ kind: "server", baseUrl, apiKey: "wrong-key" })).rejects.toEqual(
      new MediaError("invalid", "The server didn't accept this key.", undefined, "serverKey"),
    );
  });
});

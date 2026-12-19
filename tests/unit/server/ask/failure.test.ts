import { APICallError, RetryError } from "ai";
import { describe, expect, it } from "vitest";
import { describeFailure } from "../../../../src/server/ask/ask.ts";
import { isContextOverflow, isRejectedKey } from "../../../../src/server/ask/model-errors.ts";

const apiError = (statusCode: number, message = "failed", responseBody?: string) =>
  new APICallError({
    message,
    url: "https://example.com/v1/chat",
    requestBodyValues: {},
    statusCode,
    ...(responseBody === undefined ? {} : { responseBody }),
  });
const anthropic = { kind: "anthropic", baseUrl: null } as const;
const gemini = { kind: "gemini", baseUrl: null } as const;
const ollama = { kind: "server", baseUrl: "http://127.0.0.1:11434" } as const;

describe("describeFailure", () => {
  it.each([
    [apiError(401), anthropic, { kind: "key", message: "Anthropic no longer accepts your key." }],
    [
      apiError(
        400,
        "API key not valid. Please pass a valid API key.",
        JSON.stringify({ error: { code: 400, details: [{ reason: "API_KEY_INVALID" }] } }),
      ),
      gemini,
      { kind: "key", message: "Gemini no longer accepts your key." },
    ],
    [
      apiError(
        400,
        "API key expired. Please renew the API key.",
        JSON.stringify({ error: { code: 400, details: [{ reason: "API_KEY_EXPIRED" }] } }),
      ),
      gemini,
      { kind: "key", message: "Gemini no longer accepts your key." },
    ],
    [
      apiError(400, "Function calling is not enabled for models/gemma-3-27b-it"),
      gemini,
      { kind: "tools", message: "Model A can't read transcripts." },
    ],
    [
      apiError(
        400,
        "The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).",
      ),
      gemini,
      { kind: "other", message: "This chat is too long for Model A. Start a new chat." },
    ],
    [apiError(404), anthropic, { kind: "model", message: "Model A isn't available any more." }],
    [
      apiError(529),
      anthropic,
      { kind: "busy", message: "Anthropic didn't answer. It may be busy." },
    ],
    [
      apiError(429),
      anthropic,
      { kind: "busy", message: "Anthropic didn't answer. It may be busy." },
    ],
    [
      apiError(400, "registry.ollama.ai/library/gemma:2b does not support tools"),
      ollama,
      { kind: "tools", message: "Model A can't read transcripts." },
    ],
    [
      apiError(
        400,
        "Bad Request",
        JSON.stringify({ error: { message: "Tool use is not supported" } }),
      ),
      ollama,
      { kind: "tools", message: "Model A can't read transcripts." },
    ],
    [
      new Error("fetch failed", { cause: new Error("connect ECONNREFUSED 127.0.0.1:11434") }),
      ollama,
      { kind: "server", message: "Ollama isn't running." },
    ],
    [
      apiError(400, "prompt is too long: 345320 tokens > 199999 maximum"),
      anthropic,
      { kind: "other", message: "This chat is too long for Model A. Start a new chat." },
    ],
    [
      apiError(400, "the request exceeds the available context size, try increasing it"),
      ollama,
      { kind: "other", message: "This chat is too long for Model A. Start a new chat." },
    ],
    [
      apiError(400, "max_tokens is too large"),
      anthropic,
      { kind: "other", message: "Anthropic didn't answer: max_tokens is too large" },
    ],
    [
      new Error("Unexpected end of stream"),
      anthropic,
      { kind: "other", message: "Anthropic didn't answer: Unexpected end of stream" },
    ],
  ])("names %s", (error, connection, expected) => {
    expect(describeFailure(error, connection, "Model A")).toEqual(expected);
  });
});

describe("isContextOverflow", () => {
  it.each([
    [apiError(400, "prompt is too long: 345320 tokens > 199999 maximum"), true],
    [apiError(400, "This model's maximum context length is 128000 tokens."), true],
    [apiError(400, "the request exceeds the available context size, try increasing it"), true],
    [
      apiError(
        400,
        "The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).",
      ),
      true,
    ],
    [apiError(413, "Request exceeds the context window"), true],
    [apiError(400, "max_tokens is too large"), false],
    [apiError(429, "maximum context length reached for this minute"), false],
    [new Error("prompt is too long"), false],
  ])("recognizes %s", (error, expected) => {
    expect(isContextOverflow(error)).toBe(expected);
  });

  it("reads the provider's code from the response body", () => {
    const error = new APICallError({
      message: "Bad Request",
      url: "https://api.openai.com/v1/responses",
      requestBodyValues: {},
      statusCode: 400,
      responseBody: JSON.stringify({ error: { code: "context_length_exceeded" } }),
    });
    expect(isContextOverflow(error)).toBe(true);
  });
});

describe("isRejectedKey", () => {
  it.each([
    [apiError(401), true],
    [apiError(403), true],
    [apiError(400, "API key not valid. Please pass a valid API key."), true],
    [apiError(400, "API key expired. Please renew the API key."), true],
    [
      apiError(
        400,
        "Bad Request",
        JSON.stringify({ error: { details: [{ reason: "API_KEY_INVALID" }] } }),
      ),
      true,
    ],
    [
      apiError(
        400,
        "Bad Request",
        JSON.stringify({ error: { details: [{ reason: "API_KEY_EXPIRED" }] } }),
      ),
      true,
    ],
    [
      new RetryError({
        message: "Failed after 2 attempts",
        reason: "maxRetriesExceeded",
        errors: [apiError(400, "API key not valid.")],
      }),
      true,
    ],
    [apiError(400, "max_tokens is too large"), false],
    [new Error("API key not valid."), false],
  ])("recognizes %s", (error, expected) => {
    expect(isRejectedKey(error)).toBe(expected);
  });
});

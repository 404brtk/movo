import { Schema } from "effect";
import { expect } from "vitest";
import type { createApp } from "../../src/server/http/app.ts";

export const mcpEndpoint = "http://127.0.0.1:4310/mcp";

export const ToolResult = Schema.Struct({
  isError: Schema.Boolean,
  content: Schema.Array(Schema.Struct({ type: Schema.Literal("text"), text: Schema.String })),
  structuredContent: Schema.optional(Schema.Unknown),
});
const RpcResponse = Schema.Struct({
  result: Schema.optional(Schema.Unknown),
  error: Schema.optional(Schema.Struct({ code: Schema.Number, message: Schema.String })),
});

type App = Pick<ReturnType<typeof createApp>, "request">;
let requestId = 0;

export const nextRequestId = () => ++requestId;

export function rpc(app: App, method: string, params: Record<string, unknown> = {}, headers = {}) {
  return app.request(mcpEndpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": method,
      ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}),
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextRequestId(),
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": { name: "movo-test", version: "1.0.0" },
        },
      },
    }),
  });
}

export async function rpcResult(response: Response) {
  expect(response.status).toBe(200);
  return Schema.decodeUnknownSync(RpcResponse)(await response.json());
}

export async function callTool(app: App, name: string, args: Record<string, unknown>) {
  const { result } = await rpcResult(await rpc(app, "tools/call", { name, arguments: args }));
  return Schema.decodeUnknownSync(ToolResult)(result);
}

export async function toolSuccess<A>(
  schema: Schema.Decoder<A>,
  app: App,
  name: string,
  args: Record<string, unknown>,
): Promise<A> {
  const result = await callTool(app, name, args);
  expect(result).toMatchObject({ isError: false });
  return Schema.decodeUnknownSync(schema)(result.structuredContent);
}

export async function toolError(app: App, name: string, args: Record<string, unknown>) {
  const result = await callTool(app, name, args);
  expect(result.isError).toBe(true);
  return result.content[0]?.text;
}

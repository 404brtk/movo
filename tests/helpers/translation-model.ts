import type { LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";

export function translationModel(
  respond: (options: LanguageModelV4CallOptions) => string | Promise<string>,
) {
  return new MockLanguageModelV4({
    doGenerate: async (options) => ({
      content: [{ type: "text", text: await respond(options) }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 60, noCache: 60, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 10, text: 10, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}

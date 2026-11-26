import type { LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { Schema } from "effect";

const ModelPrompt = Schema.fromJsonString(
  Schema.Struct({
    passages: Schema.Array(Schema.Tuple([Schema.Number, Schema.String, Schema.Number])),
  }),
);

export function requestedPassages({ prompt }: LanguageModelV4CallOptions) {
  const content = prompt.findLast((message) => message.role === "user")?.content;
  const text = content?.find((part) => part.type === "text");
  if (!text) throw new Error("The model did not receive translation passages.");
  return Schema.decodeUnknownSync(ModelPrompt)(text.text).passages;
}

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

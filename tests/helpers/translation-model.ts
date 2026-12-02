import type { LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { Schema } from "effect";

const ModelPrompt = Schema.fromJsonString(
  Schema.Struct({
    passages: Schema.Array(Schema.Tuple([Schema.Number, Schema.String])),
  }),
);

export const userText = (options: LanguageModelV4CallOptions) => {
  const content = options.prompt.findLast((message) => message.role === "user")?.content;
  const part = content?.find((entry) => entry.type === "text");
  return part?.type === "text" ? part.text : "";
};

export const systemText = (options: LanguageModelV4CallOptions) =>
  options.prompt
    .flatMap((message) => (message.role === "system" ? [message.content] : []))
    .join("");

export const isTermRequest = (options: LanguageModelV4CallOptions) =>
  systemText(options).includes("List the proper names");

export const isOverviewRequest = (options: LanguageModelV4CallOptions) =>
  userText(options).startsWith('{"summary"');

export function requestedPassages(options: LanguageModelV4CallOptions) {
  const text = userText(options);
  if (!text) throw new Error("The model did not receive translation passages.");
  return Schema.decodeUnknownSync(ModelPrompt)(text).passages;
}

export function translationModel(
  respond: (options: LanguageModelV4CallOptions) => string | Promise<string>,
  {
    finishReason = "stop",
    reasoningTokens,
    ...delays
  }: {
    initialDelayInMs?: number;
    chunkDelayInMs?: number;
    finishReason?: "stop" | "length";
    reasoningTokens?: number;
  } = {},
) {
  return new MockLanguageModelV4({
    doStream: async (options) => {
      const text = await respond(options);
      const middle = Math.ceil(text.length / 2);
      return {
        stream: simulateReadableStream({
          ...delays,
          chunks: [
            { type: "text-start", id: "t" },
            { type: "text-delta", id: "t", delta: text.slice(0, middle) },
            { type: "text-delta", id: "t", delta: text.slice(middle) },
            { type: "text-end", id: "t" },
            {
              type: "finish",
              finishReason: { unified: finishReason, raw: undefined },
              usage: {
                inputTokens: {
                  total: 60,
                  noCache: 60,
                  cacheRead: undefined,
                  cacheWrite: undefined,
                },
                outputTokens: {
                  total: 10 + (reasoningTokens ?? 0),
                  text: 10,
                  reasoning: reasoningTokens,
                },
              },
            },
          ],
        }),
      };
    },
  });
}

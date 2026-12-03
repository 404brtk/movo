import type { ModelMessage } from "ai";
import { expect, it } from "vitest";
import { answerMoments, displayParts } from "../../../../src/server/ask/ask.ts";

const first = "0a6c1f0e-4c1b-4b8a-9d3e-2f1a5b6c7d80";
const second = "1b7d2a1f-5d2c-4c9b-8e4f-3a2b6c7d8e91";

const question = (text: string) => ({
  role: "user" as const,
  state: "done" as const,
  passage: null,
  transcriptMoments: null,
  messages: [{ role: "user", content: text } satisfies ModelMessage],
});

const answer = (reads: { id: string; mediaId: string; starts: number[] }[], text: string) => ({
  role: "assistant" as const,
  state: "done" as const,
  passage: null,
  transcriptMoments: null,
  messages: [
    ...reads.flatMap(({ id, mediaId, starts }): ModelMessage[] => [
      {
        role: "assistant",
        content: [
          { type: "tool-call", toolCallId: id, toolName: "read_transcript", input: { mediaId } },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: id,
            toolName: "read_transcript",
            output: {
              type: "json",
              value: { passages: starts.map((startMs) => ({ startMs, text: "Words" })) },
            },
          },
        ],
      },
    ]),
    { role: "assistant", content: text } satisfies ModelMessage,
  ],
});

it("links each answer to the recording its own turn read and leaves times read in several turns unlinked", () => {
  const answers = answerMoments(
    [
      question("Where?"),
      answer([{ id: "a", mediaId: first, starts: [0, 4000] }], "Here [0]."),
      question("And there?"),
      answer([{ id: "b", mediaId: second, starts: [0] }], "There [0], earlier [4000]."),
      question("Which start?"),
      answer([], "The start [0] or [4000]."),
    ],
    null,
  );
  expect(answers.map((entry) => entry.moments)).toEqual([
    [],
    [{ startMs: 0, mediaId: first }],
    [],
    [
      { startMs: 0, mediaId: second },
      { startMs: 4000, mediaId: first },
    ],
    [],
    [{ startMs: 4000, mediaId: first }],
  ]);
  expect(answers.flatMap((entry) => entry.recordings)).toEqual([first, second, first, first]);
});

it("leaves a moment unlinked when one turn read it in two recordings", () => {
  const reads = [
    { id: "a", mediaId: first, starts: [0, 4000] },
    { id: "b", mediaId: second, starts: [0] },
  ];
  const [, done] = answerMoments([question("Where?"), answer(reads, "At [0] and [4000].")], null);
  expect(done?.moments).toEqual([{ startMs: 4000, mediaId: first }]);
  const [, writing] = answerMoments(
    [question("Where?"), { ...answer(reads, ""), state: "answering" as const }],
    null,
  );
  expect(writing?.moments).toEqual([{ startMs: 4000, mediaId: first }]);
});

it("links the moments of a whole transcript only for the chat's own recording", () => {
  const whole = {
    ...answer([], "Anna opens [0] and closes [9000], not [123]."),
    transcriptMoments: [0, 9000],
  };
  const [, done] = answerMoments([question("Who speaks?"), whole], first);
  expect(done?.moments).toEqual([
    { startMs: 0, mediaId: first },
    { startMs: 9000, mediaId: first },
  ]);
  const later = answerMoments(
    [question("Who speaks?"), whole, question("When?"), answer([], "At the end [9000].")],
    first,
  ).at(-1);
  expect(later?.moments).toEqual([{ startMs: 9000, mediaId: first }]);
  expect(answerMoments([question("Who speaks?"), whole], null)[1]?.moments).toEqual([]);
});

const renamed = (toolCallId: string, output: object): ModelMessage[] => [
  {
    role: "assistant",
    content: [{ type: "tool-call", toolCallId, toolName: "rename_speaker", input: { speaker: 2 } }],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId,
        toolName: "rename_speaker",
        output: { type: "json", value: { transcription: null, ...output } },
      },
    ],
  },
];

it("keeps a speaker's previous name apart from a result that never reported one", () => {
  const parts = displayParts([
    ...renamed("named", { previousName: "Anna", transcription: { resultRevision: 4 } }),
    ...renamed("unnamed", { previousName: null }),
    ...renamed("unknown", {}),
  ]);
  expect(parts.map((part) => (part.type === "tool" ? part.previousName : part))).toEqual([
    "Anna",
    null,
    undefined,
  ]);
  expect(parts[0]).toMatchObject({ resultRevision: 4 });
  expect(parts[1]).not.toHaveProperty("resultRevision");
  expect(parts[2]).not.toHaveProperty("previousName");
});

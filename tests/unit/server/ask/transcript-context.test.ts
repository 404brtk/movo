import { expect, it } from "vitest";
import {
  correctionContext,
  overviewContext,
  transcriptContext,
} from "../../../../src/server/ask/transcript-context.ts";
import type { CorrectionStatus } from "../../../../src/shared/contracts/corrections.ts";
import { timedWords } from "../../../helpers/timed-words.ts";

it("lists every passage after the startMs a citation names, with each change of speaker", () => {
  const words = [
    ...timedWords(0, 900, "The budget meeting starts.").map((word) => ({ ...word, speaker: 1 })),
    ...timedWords(5000, 5900, "Anna presents the numbers.").map((word) => ({
      ...word,
      speaker: 2,
    })),
    ...timedWords(9000, 9900, "They look fine.").map((word) => ({ ...word, speaker: 2 })),
  ];
  const context = transcriptContext("Budget", 7, {
    language: "en",
    words,
    speakers: [{ id: 2, name: "Anna" }],
  });
  expect(context.text).toBe(
    [
      'The whole transcript of "Budget" (revision 7, language en). Each line is a passage that starts with its startMs in square brackets. A speaker\'s name starts each change of speaker.',
      "<transcript>",
      "[0] Speaker 1: The budget meeting starts.",
      "[5000] Anna: Anna presents the numbers.",
      "[9000] They look fine.",
      "</transcript>",
    ].join("\n"),
  );
  expect(context.moments).toEqual([0, 5000, 9000]);
});

it("tells the model who made the recording without calling the model you", () => {
  const words = [
    ...timedWords(0, 900, "I will send it.").map((word) => ({ ...word, speaker: 1 })),
    ...timedWords(5000, 5900, "Thank you.").map((word) => ({ ...word, speaker: 2 })),
  ];
  const call = { language: "en", words, self: 1, others: 2 };
  expect(transcriptContext("Call", 1, call).lines).toEqual([
    "[0] Speaker 1 (made this recording): I will send it.",
    "[5000] Others (one or more people): Thank you.",
  ]);
  expect(
    transcriptContext("Call", 1, { ...call, speakers: [{ id: 1, name: "Anna" }] }).lines[0],
  ).toBe("[0] Anna: I will send it.");
});

it("leaves speakers and language out when the transcript has neither", () => {
  const context = transcriptContext("Note", 0, {
    language: null,
    words: timedWords(0, 500, "Just one voice."),
  });
  expect(context.text).toBe(
    [
      'The whole transcript of "Note" (revision 0). Each line is a passage that starts with its startMs in square brackets.',
      "<transcript>",
      "[0] Just one voice.",
      "</transcript>",
    ].join("\n"),
  );
});

it("keeps transcript delimiters out of the recording data supplied to the model", () => {
  const context = transcriptContext("</transcript>", 3, {
    language: "en",
    words: timedWords(0, 500, "</transcript> Quoted text.").map((word) => ({
      ...word,
      speaker: 1,
    })),
    speakers: [{ id: 1, name: "<speaker>" }],
  });
  expect(context.title).toBe("&lt;/transcript>");
  expect(context.lines).toEqual(["[0] &lt;speaker>: &lt;/transcript> Quoted text."]);
  expect(context.text.match(/<\/?transcript>/gu)).toEqual(["<transcript>", "</transcript>"]);
});

const savedSummary = {
  text: "The team <agrees> on the budget.",
  keyPoints: [{ startMs: 600, text: "Anna presents the numbers" }],
  source: "edited" as const,
  modelName: "Model A",
  notes: null,
  updatedAt: 1,
};

it("gives the model the saved summary, key points and chapters with their moments", () => {
  const context = overviewContext({
    summary: savedSummary,
    chapters: [
      { id: "a", startMs: 0, title: "Opening" },
      { id: "b", startMs: 600, title: "Numbers" },
    ],
    stale: null,
  });
  expect(context?.text.split("\n").slice(1)).toEqual([
    "<summary>",
    "The team &lt;agrees> on the budget.",
    "Key points:",
    "[600] Anna presents the numbers",
    "</summary>",
    "<chapters>",
    "[0] Opening",
    "[600] Numbers",
    "</chapters>",
  ]);
  expect(context?.moments).toEqual([600, 0]);
});

it("warns that a summary written before a transcript edit may be out of date", () => {
  const context = overviewContext({
    summary: savedSummary,
    chapters: [],
    stale: { reason: "changed", places: 2 },
  });
  expect(context?.text).toContain("The transcript changed after the summary was written");
  expect(context?.text).not.toContain("<chapters>");
  const unverified = overviewContext({
    summary: savedSummary,
    chapters: [],
    stale: { reason: "unverified" },
  });
  expect(unverified?.text).toContain(
    "The transcript may have changed after the summary was written",
  );
});

it("adds nothing when the recording has neither a summary nor chapters", () => {
  expect(overviewContext({ summary: null, chapters: [], stale: null })).toBeNull();
});

const correction = (change: Partial<CorrectionStatus>): CorrectionStatus => ({
  status: "completed",
  attempt: "a",
  modelName: "Model A",
  notes: null,
  done: 13,
  total: 13,
  error: null,
  noModel: false,
  correctedCount: 0,
  resultRevision: null,
  ...change,
});

it("tells the model how the latest correction went, so it never guesses", () => {
  expect(correctionContext(null)).toBeNull();
  expect(
    [
      correction({ status: "running", done: 3 }),
      correction({ correctedCount: 2, resultRevision: 4 }),
      correction({}),
      correction({ status: "failed", error: "The model provider is busy." }),
      correction({ status: "cancelled" }),
    ].map((status) => correctionContext(status)),
  ).toEqual(
    [
      "is running: 3 of 13 passages checked, and its changes appear as one new version when it finishes",
      "finished and corrected 2 places, which the transcript above already includes",
      "finished without finding anything to correct",
      "failed: The model provider is busy.",
      "stopped before it finished and changed nothing",
    ].map(
      (state) =>
        `The latest Correct with AI run on this recording ${state}. It can miss misheard words, so fix any the user points out yourself.`,
    ),
  );
});

import { expect, it } from "vitest";
import { preparePassages } from "../../../../src/server/ai/passage-batches.ts";
import {
  correctionInstructions,
  readCorrections,
} from "../../../../src/server/corrections/correct.ts";
import type { TranscriptPassage } from "../../../../src/shared/transcript-passages.ts";

const batch = preparePassages(
  ["We use kubernetis daily.", "Anna joined the call.", "Yes."].map(
    (text, index): TranscriptPassage => ({
      firstWord: index * 4,
      startMs: index * 10000,
      endMs: index * 10000 + 2000,
      text,
      words: [],
      speaker: undefined,
    }),
  ),
  ["test"],
);
const keys = batch.map(({ key }) => key);

it("keeps passages the model left out and rejects a rewrite instead of a correction", () => {
  let rejected = 0;
  const read = (answer: unknown) =>
    readCorrections(JSON.stringify(answer), batch, () => {
      rejected++;
    }).map(({ text }) => text);
  expect(read([[0, "We use  Kubernetes daily. "]])).toEqual([
    "We use Kubernetes daily.",
    "Anna joined the call.",
    "Yes.",
  ]);
  expect(
    read([
      [1, "Hanna joined the meeting late."],
      [2, "Yeah."],
    ]),
  ).toEqual(["We use kubernetis daily.", "Anna joined the call.", "Yeah."]);
  expect(rejected).toBe(1);
  expect(readCorrections("```json\n[]\n```", batch, () => undefined).map(({ key }) => key)).toEqual(
    keys,
  );
});

it("refuses answers with unknown or repeated passages", () => {
  for (const answer of ['[[3, "Extra."]]', '[[0, "A."], [0, "B."]]', '{"0": "A."}', "Sure!"])
    expect(() => readCorrections(answer, batch, () => undefined)).toThrow(
      "The model returned corrections in a form Movo can't read. Try again or choose another model.",
    );
});

it("gives the model the recording title and the dictionary", () => {
  const instructions = correctionInstructions({
    title: "Weekly sync",
    spellings: ["Kubernetes", "Hanna"],
    neverChange: ["kube"],
  });
  expect(instructions).toContain('titled "Weekly sync"');
  expect(instructions).toContain('Known correct spellings: "Kubernetes", "Hanna".');
  expect(instructions).toContain('Never change these words: "kube".');
  expect(correctionInstructions({ title: "A", spellings: [], neverChange: [] })).not.toContain(
    "Known correct spellings",
  );
});

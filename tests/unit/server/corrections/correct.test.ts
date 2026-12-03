import { expect, it } from "vitest";
import { preparePassages } from "../../../../src/server/ai/passage-batches.ts";
import {
  collectTerms,
  correctionInstructions,
  readCorrections,
  readTerms,
  termInstructions,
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

it("keeps the names a batch lists once, on its first passage, and refuses anything else", () => {
  const listed = readTerms('[" Kojec RUN ", "Anna", "Anna"]', batch);
  expect(listed.map(({ key }) => key)).toEqual(keys);
  expect(listed.map(({ text }) => text)).toEqual(['["Kojec RUN","Anna"]', "[]", "[]"]);
  expect(collectTerms([...listed.map(({ text }) => text), '["Anna","Kubernetes"]'])).toEqual([
    "Kojec RUN",
    "Anna",
    "Kubernetes",
  ]);
  for (const answer of ['[[0, "Anna"]]', '{"terms": []}', "None."])
    expect(() => readTerms(answer, batch)).toThrow(
      "The model listed the recording's names in a form Movo can't read.",
    );
});

it("gives both steps the recording title and the user's notes, and corrections its names and the dictionary", () => {
  const notes = "macOS keyboard shortcuts; “kommand” is Command";
  const instructions = correctionInstructions({
    title: "Weekly sync",
    notes,
    terms: ["Kojec RUN"],
    spellings: ["Kubernetes", "Hanna"],
    neverChange: ["kube"],
  });
  expect(instructions).toContain('titled "Weekly sync"');
  expect(instructions).toContain(`Notes from the user about this recording`);
  expect(instructions).toContain(JSON.stringify(notes));
  expect(instructions).toContain('Known correct spellings: "Kubernetes", "Hanna".');
  expect(instructions).toContain('Never change these words: "kube".');
  expect(instructions).toContain('as it spells them: "Kojec RUN".');
  expect(termInstructions("Weekly sync", notes)).toContain(JSON.stringify(notes));
  const bare = correctionInstructions({
    title: "A",
    notes: null,
    terms: [],
    spellings: [],
    neverChange: [],
  });
  expect(bare).not.toContain("Known correct spellings");
  expect(bare).not.toContain("as it spells them");
  expect(bare).not.toContain("Notes from the user");
  expect(termInstructions("A", null)).not.toContain("Notes from the user");
});

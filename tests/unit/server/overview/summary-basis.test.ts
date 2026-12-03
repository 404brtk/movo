import { expect, it } from "vitest";
import type {
  Transcript,
  TranscriptWord,
} from "../../../../src/shared/contracts/transcriptions.ts";
import { changedPlaces, summaryBasis } from "../../../../src/server/overview/summary-basis.ts";
import { maxAlignedEdits } from "../../../../src/shared/sequence-diff.ts";
import { timedWords } from "../../../helpers/timed-words.ts";

const spoken = (sentences: readonly (string | [string, number])[], shiftMs = 0) =>
  sentences.flatMap((sentence, index): TranscriptWord[] => {
    const [text, speaker] = typeof sentence === "string" ? [sentence, undefined] : sentence;
    const startMs = shiftMs + index * 2000;
    return timedWords(startMs, startMs + 1500, text).map((word) =>
      speaker === undefined ? word : { ...word, speaker },
    );
  });

const transcript = (
  words: TranscriptWord[],
  speakers: Transcript["speakers"] = [],
): Transcript => ({
  language: "en",
  words,
  speakers,
});

const placesBetween = (before: Transcript, after: Transcript) =>
  changedPlaces(summaryBasis(before), after);

const sentences = ["One.", "Two.", "Three.", "Four.", "Five.", "Six."];

it("ignores word times because the summary does not depend on them", () => {
  expect(placesBetween(transcript(spoken(sentences)), transcript(spoken(sentences, 150)))).toBe(0);
});

it("counts each run of changed passages as one place", () => {
  const before = transcript(spoken(sentences));
  const distant = ["One.", "Changed.", "Three.", "Four.", "Five.", "Edited."];
  const adjacent = ["One.", "Changed.", "Edited.", "Four.", "Five.", "Six."];
  expect(placesBetween(before, transcript(spoken(distant)))).toBe(2);
  expect(placesBetween(before, transcript(spoken(adjacent)))).toBe(1);
});

it("aligns repeated passages instead of matching them by text alone", () => {
  const before = ["Yeah.", "Right.", "Yeah.", "Okay.", "Yeah."];
  const after = ["Yeah.", "Right.", "Yeah.", "Yeah.", "Okay.", "Yeah."];
  expect(placesBetween(transcript(spoken(before)), transcript(spoken(after)))).toBe(1);
});

it("counts a passage given to another speaker", () => {
  const before: [string, number][] = [
    ["Hello.", 0],
    ["Hi.", 1],
    ["Bye.", 0],
  ];
  const after: [string, number][] = [
    ["Hello.", 0],
    ["Hi.", 0],
    ["Bye.", 0],
  ];
  expect(placesBetween(transcript(spoken(before)), transcript(spoken(after)))).toBe(1);
});

it("counts a renamed speaker once however often they speak", () => {
  const turns: [string, number][] = sentences.map((text, index) => [text, index % 2]);
  const named = transcript(spoken(turns), [{ id: 0, name: "Anna" }]);
  const renamed = transcript(spoken(turns), [{ id: 0, name: "Maria" }]);
  expect(placesBetween(named, renamed)).toBe(1);
  expect(placesBetween(named, named)).toBe(0);
});

it("counts naming the only speaker, whose name the summary did not see before", () => {
  const words = spoken(sentences.map((text): [string, number] => [text, 0]));
  expect(placesBetween(transcript(words), transcript(words, [{ id: 0, name: "Anna" }]))).toBe(1);
});

const many = (prefix: string) =>
  Array.from({ length: maxAlignedEdits }, (_, index) => `${prefix} ${index}.`);

it("gives no count when the transcript changed too much to align", () => {
  expect(
    placesBetween(transcript(spoken(many("Before"))), transcript(spoken(many("After")))),
  ).toBeNull();
});

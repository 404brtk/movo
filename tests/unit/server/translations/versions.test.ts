import { expect, it } from "vitest";
import {
  matchTranslation,
  passageWords,
  translatedOriginals,
  translatedSources,
  withSpans,
} from "../../../../src/server/translations/versions.ts";
import { transcriptPassages } from "../../../../src/shared/transcript-passages.ts";
import { timedWords } from "../../../helpers/timed-words.ts";

const original = [
  ...timedWords(0, 2000, "Dzień dobry wszystkim."),
  ...timedWords(2000, 4000, "Zaczynamy spotkanie."),
  ...timedWords(8000, 10000, "Dziękuję."),
];

const said = (speaker: number, startMs: number, endMs: number, text: string) =>
  timedWords(startMs, endMs, text).map((word) => ({ ...word, speaker }));

const translate = (passages: ReturnType<typeof transcriptPassages>, texts: readonly string[]) =>
  withSpans(passages).flatMap((passage, index) =>
    passageWords(passage.span, passage.speaker, texts[index] ?? ""),
  );

it("spreads translated words over their passage without reaching the next one", () => {
  const passages = transcriptPassages(original);
  const words = translate(passages, ["Good morning everyone.", "We start the meeting.", "Thanks."]);
  expect(words.map(({ text }) => text).join(" ")).toBe(
    "Good morning everyone. We start the meeting. Thanks.",
  );
  expect(
    words.every((word, index) => index === 0 || word.startMs >= (words[index - 1]?.startMs ?? 0)),
  ).toBe(true);
  const second = passages[1]?.startMs ?? 0;
  expect(words.filter((word) => word.startMs < second).map(({ text }) => text)).toEqual([
    "Good",
    "morning",
    "everyone.",
  ]);
  expect(Math.max(...words.slice(0, 3).map(({ endMs }) => endMs))).toBeLessThan(second);
});

it("keeps the wording of unchanged passages, edits included, and counts what changed", () => {
  const passages = transcriptPassages(original);
  const words = translate(passages, ["Good morning everyone.", "We start the meeting.", "Thanks."]);
  const edited = words.map((word) => (word.text === "morning" ? { ...word, text: "day" } : word));
  const changed = transcriptPassages(
    original.map((word) => (word.text === "spotkanie." ? { ...word, text: "naradę." } : word)),
  );
  const { reused, changes } = matchTranslation(
    { sources: translatedSources(passages), words: edited },
    changed,
  );
  expect(changes).toBe(1);
  expect(reused[0]?.map(({ text }) => text)).toEqual(["Good", "day", "everyone."]);
  expect(reused[0]).toEqual(edited.slice(0, 3));
  expect(reused[1]).toBeUndefined();
  expect(reused[2]?.map(({ text }) => text)).toEqual(["Thanks."]);
});

it("moves a kept passage to its new time and matches repeated text in order", () => {
  const repeated = [
    ...timedWords(0, 1000, "Tak."),
    ...timedWords(5000, 6000, "Nie."),
    ...timedWords(10000, 11000, "Tak."),
  ];
  const passages = transcriptPassages(repeated);
  const words = translate(passages, ["Yes one.", "No.", "Yes two."]);
  const shifted = transcriptPassages([
    ...timedWords(0, 1000, "Tak."),
    ...timedWords(20000, 22000, "Tak."),
  ]);
  const { reused, changes } = matchTranslation(
    { sources: translatedSources(passages), words },
    shifted,
  );
  expect(reused.map((kept) => kept?.map(({ text }) => text).join(" "))).toEqual([
    "Yes one.",
    "Yes two.",
  ]);
  expect(reused[1]?.[0]?.startMs).toBe(20000);
  expect(changes).toBe(2);
});

it("translates everything when there is no earlier version", () => {
  const passages = transcriptPassages(original);
  expect(matchTranslation(null, passages)).toEqual({
    reused: [undefined, undefined, undefined],
    changes: 3,
  });
});

it("counts a passage given to another speaker as changed and keeps its wording", () => {
  const passages = transcriptPassages(original);
  const words = translate(passages, ["Good morning everyone.", "We start the meeting.", "Thanks."]);
  const respoken = transcriptPassages(
    original.map((word) => (word.startMs >= 8000 ? { ...word, speaker: 1 } : word)),
  );
  const { reused, changes } = matchTranslation(
    { sources: translatedSources(passages), words },
    respoken,
  );
  expect(changes).toBe(1);
  expect(reused[2]).toEqual([expect.objectContaining({ text: "Thanks.", speaker: 1 })]);
});

it("keeps passages that start at the same moment apart", () => {
  const passages = transcriptPassages([
    { startMs: 1000, endMs: 1000, text: "Tak.", speaker: 0 },
    { startMs: 1000, endMs: 1600, text: "Nie.", speaker: 1 },
  ]);
  const words = translate(passages, ["Yes.", "No."]);
  const { reused, changes } = matchTranslation(
    { sources: translatedSources(passages), words },
    passages,
  );
  expect(reused.map((kept) => kept?.map(({ text }) => text))).toEqual([["Yes."], ["No."]]);
  expect(changes).toBe(0);
});

it("keeps a passage whose translation was cleared on purpose empty", () => {
  const passages = transcriptPassages(original);
  const words = translate(passages, ["Good morning everyone.", "We start the meeting.", "Thanks."]);
  const cleared = words.filter((word) => !["We", "start", "the", "meeting."].includes(word.text));
  const { reused, changes } = matchTranslation(
    { sources: translatedSources(passages), words: cleared },
    passages,
  );
  expect(reused[1]).toEqual([]);
  expect(changes).toBe(0);
});

it("pairs each translated passage with its original whatever its time", () => {
  const passages = transcriptPassages([
    { startMs: 1000, endMs: 1000, text: "Tak.", speaker: 0 },
    { startMs: 1000, endMs: 1000, text: "Nie.", speaker: 1 },
    { startMs: 1001, endMs: 1500, text: "Może.", speaker: 0 },
  ]);
  const sources = translatedSources(passages);
  expect(sources.map(({ startMs }) => startMs)).toEqual([1000, 1001, 1002]);
  expect(translatedOriginals(sources, passages).map(({ text }) => text)).toEqual([
    "Tak.",
    "Nie.",
    "Może.",
  ]);
  const changed = transcriptPassages([
    { startMs: 1000, endMs: 1000, text: "Tak.", speaker: 0 },
    { startMs: 1000, endMs: 1000, text: "Nigdy.", speaker: 1 },
    { startMs: 1001, endMs: 1500, text: "Może.", speaker: 0 },
  ]);
  expect(translatedOriginals(sources, changed).map(({ text }) => text)).toEqual([
    "Tak.",
    null,
    "Może.",
  ]);
});

it("counts passages that only moved in time as changed and keeps their wording", () => {
  const passages = transcriptPassages(original);
  const words = translate(passages, ["Good morning everyone.", "We start the meeting.", "Thanks."]);
  const later = transcriptPassages(
    original.map((word) => ({ ...word, startMs: word.startMs + 500, endMs: word.endMs + 500 })),
  );
  const { reused, changes } = matchTranslation(
    { sources: translatedSources(passages), words },
    later,
  );
  expect(changes).toBe(3);
  expect(reused.map((kept) => kept?.map(({ text }) => text).join(" "))).toEqual([
    "Good morning everyone.",
    "We start the meeting.",
    "Thanks.",
  ]);
  expect(reused[2]?.[0]?.startMs).toBe(8500);
});

it("keeps the whole time of passages spoken at the same time and tells their words apart", () => {
  const passages = transcriptPassages([
    ...said(2, 0, 6000, "Musimy już iść."),
    ...said(1, 2000, 4000, "Tak, jasne."),
    ...said(2, 6000, 8000, "Dobrze."),
  ]);
  const texts = ["We have to go now.", "Yes, sure.", "Good."];
  const words = translate(passages, texts);
  const translated = transcriptPassages(words);
  expect(translated.map(({ startMs, endMs, text }) => [startMs, endMs, text])).toEqual([
    [0, 5999, texts[0]],
    [2000, 4000, texts[1]],
    [6000, 8000, texts[2]],
  ]);
  const cleared = words.filter((word) => word.speaker !== 1);
  const sources = translatedSources(passages);
  const kept = (value: typeof words) =>
    matchTranslation({ sources, words: value }, passages).reused.map((group) =>
      group?.map(({ text }) => text).join(" "),
    );
  expect(kept(words)).toEqual(texts);
  expect(kept(cleared)).toEqual([texts[0], "", texts[2]]);
});

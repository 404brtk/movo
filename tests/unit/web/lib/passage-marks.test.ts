import { describe, expect, it } from "vitest";
import { findWords } from "../../../../src/shared/transcript-edits.ts";
import { transcriptPassages } from "../../../../src/shared/transcript-passages.ts";
import { marksByPassage, passageHighlights } from "../../../../src/web/lib/passage-marks.ts";
import { timedWords } from "../../../helpers/timed-words.ts";

describe("passage marks", () => {
  const words = [
    ...timedWords(0, 2000, "We run kuber"),
    ...timedWords(6000, 8000, "netes daily. Kuber netes"),
  ];
  const passages = transcriptPassages(words);

  it("splits a match across every passage it spans", () => {
    expect(passages.map((passage) => passage.firstWord)).toEqual([0, 3, 5]);
    const marks = marksByPassage(passages, {
      ranges: findWords(words, "kuber netes"),
      current: 0,
    });
    expect(marks.get(0)).toEqual([{ start: 2, end: 3, current: true }]);
    expect(marks.get(3)).toEqual([{ start: 0, end: 1, current: true }]);
    expect(marks.get(5)).toEqual([{ start: 0, end: 2, current: false }]);
  });

  it("highlights a match as one span without the punctuation around it", () => {
    const [passage] = transcriptPassages(timedWords(0, 2000, "Backups, Time Machine. Done"));
    if (!passage) throw new Error("Expected a passage.");
    const highlights = passageHighlights(passage.words, [
      { start: 0, end: 1, current: false },
      { start: 1, end: 3, current: true },
    ]);
    expect(highlights).toEqual([
      { start: 0, end: 7, emphasis: "current" },
      { start: 9, end: 21, emphasis: "target" },
    ]);
    expect(highlights.map(({ start, end }) => passage.text.slice(start, end))).toEqual([
      "Backups",
      "Time Machine",
    ]);
  });

  it("highlights the symbols a replacement would change, leaving out only punctuation", () => {
    const [passage] = transcriptPassages(timedWords(0, 2000, "We use (C++), then — again"));
    if (!passage) throw new Error("Expected a passage.");
    const highlights = passageHighlights(passage.words, [
      { start: 2, end: 3, current: false },
      { start: 4, end: 5, current: false },
    ]);
    expect(highlights.map(({ start, end }) => passage.text.slice(start, end))).toEqual([
      "C++",
      "—",
    ]);
  });

  it("keeps every match strong in the passage that holds the current one", () => {
    const [passage] = transcriptPassages(timedWords(0, 2000, "Mac or Mac, a Mac"));
    if (!passage) throw new Error("Expected a passage.");
    const marks = [
      { start: 0, end: 1, current: false },
      { start: 2, end: 3, current: true },
    ];
    expect(passageHighlights(passage.words, marks)).toEqual([
      { start: 0, end: 3, emphasis: "current" },
      { start: 7, end: 10, emphasis: "target" },
    ]);
    expect(
      passageHighlights(
        passage.words,
        marks.map((mark) => ({ ...mark, current: false })),
      ),
    ).toEqual([
      { start: 0, end: 3 },
      { start: 7, end: 10 },
    ]);
  });
});

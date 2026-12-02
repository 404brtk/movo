import type { TextRange } from "../../shared/contracts/library.ts";
import { edges } from "../../shared/transcript-edits.ts";
import type { TranscriptPassage } from "../../shared/transcript-passages.ts";

export interface TranscriptMatches {
  ranges: readonly { firstWord: number; wordCount: number }[];
  current: number;
}

export interface PassageMark {
  start: number;
  end: number;
  current: boolean;
}

export interface PassageHighlight extends TextRange {
  emphasis?: "current" | "target";
}

export function marksByPassage(
  passages: readonly TranscriptPassage[],
  matches: TranscriptMatches | undefined,
) {
  const marks = new Map<number, PassageMark[]>();
  if (!matches) return marks;
  let passageIndex = 0;
  matches.ranges.forEach((range, index) => {
    const rangeEnd = range.firstWord + range.wordCount;
    while ((passages[passageIndex + 1]?.firstWord ?? Infinity) <= range.firstWord) passageIndex++;
    for (let at = passageIndex; at < passages.length; at++) {
      const passage = passages[at];
      if (!passage || passage.firstWord >= rangeEnd) break;
      const entries = marks.get(passage.firstWord) ?? [];
      entries.push({
        start: Math.max(range.firstWord - passage.firstWord, 0),
        end: Math.min(rangeEnd - passage.firstWord, passage.words.length),
        current: index === matches.current,
      });
      marks.set(passage.firstWord, entries);
    }
  });
  return marks;
}

const replacedSpan = (text: string) => {
  const { leading, core } = edges(text);
  return core
    ? { start: leading.length, end: leading.length + core.length }
    : { start: 0, end: text.length };
};

export function passageHighlights(
  words: TranscriptPassage["words"],
  marks: readonly PassageMark[],
): PassageHighlight[] {
  const offsetOf = (index: number) =>
    words.slice(0, index).reduce((offset, word) => offset + word.text.length + 1, 0);
  const holdsCurrent = marks.some((mark) => mark.current);
  return marks.flatMap(({ start, end, current }) => {
    const first = words[start];
    const last = words[end - 1];
    if (!first || !last) return [];
    return [
      {
        start: offsetOf(start) + replacedSpan(first.text).start,
        end: offsetOf(end - 1) + replacedSpan(last.text).end,
        ...(current
          ? { emphasis: "target" as const }
          : holdsCurrent
            ? { emphasis: "current" as const }
            : {}),
      },
    ];
  });
}

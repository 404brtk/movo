import type { TranscriptWord } from "../../shared/contracts/transcriptions.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";

export const maxWindowMs = 70_000;
export const maxWindowCharacters = 1400;

export interface TextWindow {
  startMs: number;
  text: string;
}

export function textWindows(words: readonly TranscriptWord[]): TextWindow[] {
  const passages = transcriptPassages(words);
  const windows: TextWindow[] = [];
  let first = 0;
  while (first < passages.length) {
    const start = passages[first];
    if (!start) break;
    let last = first;
    let characters = start.text.length;
    for (let next = passages[last + 1]; next; next = passages[last + 1]) {
      if (
        next.endMs - start.startMs > maxWindowMs ||
        characters + 1 + next.text.length > maxWindowCharacters
      )
        break;
      characters += 1 + next.text.length;
      last += 1;
    }
    windows.push({
      startMs: start.startMs,
      text: passages
        .slice(first, last + 1)
        .map((passage) => passage.text)
        .join(" "),
    });
    if (last === passages.length - 1) break;
    first = last > first ? last : last + 1;
  }
  return windows;
}

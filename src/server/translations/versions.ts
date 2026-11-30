import { createHash } from "node:crypto";
import type { TranscriptWord } from "../../shared/contracts/transcriptions.ts";
import { wordTokens } from "../../shared/transcript-edits.ts";
import type { TranscriptPassage } from "../../shared/transcript-passages.ts";
import type { TranslatedSource } from "./translations.schema.ts";

type TimedPassage = Pick<TranscriptPassage, "startMs" | "endMs" | "speaker">;

export const sourceKey = (passage: Pick<TranscriptPassage, "text">) =>
  createHash("sha256").update(passage.text).digest("base64url").slice(0, 22);

interface PassageSpan {
  startMs: number;
  endMs: number;
}

export function withSpans<P extends TimedPassage>(passages: readonly P[]) {
  const starts: number[] = [];
  for (const { startMs } of passages) starts.push(Math.max(startMs, (starts.at(-1) ?? -1) + 1));
  return passages.map((passage, index) => {
    const startMs = starts[index] ?? passage.startMs;
    const next = starts[index + 1];
    const endMs = next === undefined ? passage.endMs : Math.min(passage.endMs, next - 1);
    return { ...passage, span: { startMs, endMs: Math.max(startMs, endMs) } };
  });
}

export const translatedSources = (passages: readonly TranscriptPassage[]): TranslatedSource[] =>
  withSpans(passages).map((passage) => ({ key: sourceKey(passage), ...passage.span }));

const spokenBy = (speaker: number | undefined) => (speaker === undefined ? {} : { speaker });

export function passageWords(
  { startMs, endMs }: PassageSpan,
  speaker: number | undefined,
  text: string,
): TranscriptWord[] {
  const texts = wordTokens(text);
  const characters = texts.reduce((total, word) => total + word.length, 0) || 1;
  const at = (offset: number) => startMs + Math.round(((endMs - startMs) * offset) / characters);
  let offset = 0;
  return texts.map((word) => {
    const wordStartMs = at(offset);
    offset += word.length;
    return { startMs: wordStartMs, endMs: at(offset), text: word, ...spokenBy(speaker) };
  });
}

function wordsBySource(sources: readonly TranslatedSource[], words: readonly TranscriptWord[]) {
  const groups: TranscriptWord[][] = sources.map(() => []);
  let source = 0;
  for (const word of words) {
    while (source + 1 < sources.length && word.startMs >= (sources[source + 1]?.startMs ?? 0))
      source++;
    groups[source]?.push(word);
  }
  return groups;
}

function retimed(
  words: readonly TranscriptWord[],
  from: { startMs: number; endMs: number },
  to: { startMs: number; endMs: number },
  speaker: number | undefined,
) {
  const scale =
    from.endMs > from.startMs ? (to.endMs - to.startMs) / (from.endMs - from.startMs) : 0;
  const move = (time: number) =>
    Math.min(
      to.endMs,
      Math.max(to.startMs, to.startMs + Math.round((time - from.startMs) * scale)),
    );
  return words.map(({ startMs, endMs, text }) => ({
    startMs: move(startMs),
    endMs: Math.max(move(startMs), move(endMs)),
    text,
    ...spokenBy(speaker),
  }));
}

export function matchTranslation(
  previous: { sources: readonly TranslatedSource[]; words: readonly TranscriptWord[] } | null,
  passages: readonly TranscriptPassage[],
) {
  const reused: (TranscriptWord[] | undefined)[] = passages.map(() => undefined);
  if (!previous) return { reused, changes: passages.length };
  const groups = wordsBySource(previous.sources, previous.words);
  const positions = new Map<string, number[]>();
  previous.sources.forEach(({ key }, index) =>
    positions.set(key, [...(positions.get(key) ?? []), index]),
  );
  let lastMatched = -1;
  let matched = 0;
  let respoken = 0;
  withSpans(passages).forEach((passage, index) => {
    const found = positions.get(sourceKey(passage))?.find((position) => position > lastMatched);
    const words = found === undefined ? undefined : groups[found];
    const from = found === undefined ? undefined : previous.sources[found];
    if (found === undefined || !words || !from) return;
    lastMatched = found;
    matched++;
    if (words.length > 0 && words[0]?.speaker !== passage.speaker) respoken++;
    reused[index] = retimed(words, from, passage.span, passage.speaker);
  });
  return {
    reused,
    changes: Math.max(passages.length - matched, previous.sources.length - matched) + respoken,
  };
}

import { createHash } from "node:crypto";
import type { TranscriptWord } from "../../shared/contracts/transcriptions.ts";
import { wordTokens } from "../../shared/transcript-edits.ts";
import { currentTimedIndex, type TranscriptPassage } from "../../shared/transcript-passages.ts";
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
  const nextStarts = new Map<number | undefined, number>();
  return passages
    .toReversed()
    .map((passage, index) => {
      const startMs = starts[passages.length - 1 - index] ?? passage.startMs;
      const next = nextStarts.get(passage.speaker) ?? Number.POSITIVE_INFINITY;
      nextStarts.set(passage.speaker, startMs);
      const endMs = Math.max(startMs, Math.min(passage.endMs, next - 1));
      return { ...passage, span: { startMs, endMs } };
    })
    .toReversed();
}

const spokenBy = (speaker: number | undefined) => (speaker === undefined ? {} : { speaker });

export const translatedSources = (passages: readonly TranscriptPassage[]): TranslatedSource[] =>
  withSpans(passages).map((passage) => ({
    key: sourceKey(passage),
    ...passage.span,
    ...spokenBy(passage.speaker),
  }));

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
  const everyone = sources.map(({ startMs }, index) => ({ startMs, index }));
  const bySpeaker = new Map<number | undefined, typeof everyone>();
  for (const place of everyone) {
    const speaker = sources[place.index]?.speaker;
    const places = bySpeaker.get(speaker);
    if (places) places.push(place);
    else bySpeaker.set(speaker, [place]);
  }
  for (const word of words) {
    const places = bySpeaker.get(word.speaker) ?? everyone;
    const place = places[Math.max(0, currentTimedIndex(places, word.startMs))];
    if (place) groups[place.index]?.push(word);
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

function matchSources(
  sources: readonly Pick<TranslatedSource, "key">[],
  passages: readonly Pick<TranscriptPassage, "text">[],
) {
  const positions = new Map<string, number[]>();
  sources.forEach(({ key }, index) => positions.set(key, [...(positions.get(key) ?? []), index]));
  let lastMatched = -1;
  return passages.map((passage) => {
    const found = positions.get(sourceKey(passage))?.find((position) => position > lastMatched);
    if (found !== undefined) lastMatched = found;
    return found;
  });
}

export function translatedOriginals(
  sources: readonly TranslatedSource[],
  passages: readonly Pick<TranscriptPassage, "text">[],
) {
  const texts = new Map<number, string>();
  matchSources(sources, passages).forEach((found, index) => {
    const text = passages[index]?.text;
    if (found !== undefined && text !== undefined) texts.set(found, text);
  });
  return sources.map(({ startMs, endMs, speaker }, index) => ({
    startMs,
    endMs,
    ...spokenBy(speaker),
    text: texts.get(index) ?? null,
  }));
}

export function matchTranslation(
  previous: { sources: readonly TranslatedSource[]; words: readonly TranscriptWord[] } | null,
  passages: readonly TranscriptPassage[],
) {
  const reused: (TranscriptWord[] | undefined)[] = passages.map(() => undefined);
  if (!previous) return { reused, changes: passages.length };
  const groups = wordsBySource(previous.sources, previous.words);
  const matches = matchSources(previous.sources, passages);
  let matched = 0;
  let moved = 0;
  withSpans(passages).forEach((passage, index) => {
    const found = matches[index];
    const words = found === undefined ? undefined : groups[found];
    const from = found === undefined ? undefined : previous.sources[found];
    if (found === undefined || !words || !from) return;
    matched++;
    if (
      from.startMs !== passage.span.startMs ||
      from.endMs !== passage.span.endMs ||
      (words.length > 0 && words[0]?.speaker !== passage.speaker)
    )
      moved++;
    reused[index] = retimed(words, from, passage.span, passage.speaker);
  });
  return {
    reused,
    changes: Math.max(passages.length - matched, previous.sources.length - matched) + moved,
  };
}

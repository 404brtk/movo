import { createHash } from "node:crypto";
import type { TranscriptWord } from "../../shared/contracts/transcriptions.ts";
import { wordTokens } from "../../shared/transcript-edits.ts";
import type { TranscriptPassage } from "../../shared/transcript-passages.ts";
import type { TranslatedSource } from "./translations.schema.ts";

type TimedPassage = Pick<TranscriptPassage, "startMs" | "endMs" | "speaker">;

export const sourceKey = (passage: Pick<TranscriptPassage, "text">) =>
  createHash("sha256").update(passage.text).digest("base64url").slice(0, 22);

const spanOf = (passages: readonly TimedPassage[], index: number) => {
  const passage = passages[index];
  if (!passage) throw new Error("A translated passage has no source.");
  const next = passages[index + 1];
  const endMs = next ? Math.min(passage.endMs, next.startMs - 1) : passage.endMs;
  return { startMs: passage.startMs, endMs: Math.max(passage.startMs, endMs) };
};

export const translatedSources = (passages: readonly TranscriptPassage[]): TranslatedSource[] =>
  passages.map((passage, index) => ({ key: sourceKey(passage), ...spanOf(passages, index) }));

const spokenBy = (speaker: number | undefined) => (speaker === undefined ? {} : { speaker });

export function passageWords(
  passages: readonly TimedPassage[],
  index: number,
  text: string,
): TranscriptWord[] {
  const { startMs, endMs } = spanOf(passages, index);
  const speaker = spokenBy(passages[index]?.speaker);
  const texts = wordTokens(text);
  const characters = texts.reduce((total, word) => total + word.length, 0) || 1;
  const at = (offset: number) => startMs + Math.round(((endMs - startMs) * offset) / characters);
  let offset = 0;
  return texts.map((word) => {
    const wordStartMs = at(offset);
    offset += word.length;
    return { startMs: wordStartMs, endMs: at(offset), text: word, ...speaker };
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
  passages.forEach((passage, index) => {
    const found = positions.get(sourceKey(passage))?.find((position) => position > lastMatched);
    const words = found === undefined ? undefined : groups[found];
    const from = found === undefined ? undefined : previous.sources[found];
    if (found === undefined || !words?.length || !from) return;
    lastMatched = found;
    matched++;
    if (words[0]?.speaker !== passage.speaker) respoken++;
    reused[index] = retimed(words, from, spanOf(passages, index), passage.speaker);
  });
  return {
    reused,
    changes: Math.max(passages.length - matched, previous.sources.length - matched) + respoken,
  };
}

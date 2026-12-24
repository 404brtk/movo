import type {
  TranscriptPatch,
  TranscriptWord,
  WordReplacement,
} from "./contracts/transcriptions.ts";
import { changedRuns } from "./sequence-diff.ts";

const edgePunctuation = /^(\p{P}*)(.*?)(\p{P}*)$/su;

export const wordTokens = (text: string) => text.split(/\s+/u).filter(Boolean);

const changedWords = (before: readonly string[], after: readonly string[]) =>
  changedRuns(before, after).reduce(
    (total, run) =>
      total + Math.max(run.beforeEnd - run.beforeStart, run.afterEnd - run.afterStart),
    0,
  );

export function isCorrection(original: string, corrected: string) {
  const before = wordTokens(original);
  const after = wordTokens(corrected);
  return after.length > 0 && changedWords(before, after) <= Math.max(2, before.length / 2);
}

const sameWord = (first: TranscriptWord, second: TranscriptWord) =>
  first.startMs === second.startMs &&
  first.endMs === second.endMs &&
  first.text === second.text &&
  first.speaker === second.speaker;

const wordOrder = (first: TranscriptWord, second: TranscriptWord) =>
  first.startMs - second.startMs ||
  first.endMs - second.endMs ||
  (first.text < second.text ? -1 : first.text > second.text ? 1 : 0) ||
  (first.speaker ?? 0) - (second.speaker ?? 0);

const spokenBy = (speaker: number | undefined) => (speaker === undefined ? {} : { speaker });

export function edges(text: string) {
  const [, leading = "", core = "", trailing = ""] = edgePunctuation.exec(text) ?? [];
  return { leading, core, trailing };
}

export const matchKey = (text: string) => (edges(text).core || text).toLowerCase();

function retimedReplacement(
  words: readonly TranscriptWord[],
  firstWord: number,
  removedCount: number,
  texts: readonly string[],
  passageSpeaker?: number,
): WordReplacement {
  const removed = words.slice(firstWord, firstWord + removedCount);
  if (texts.length === removed.length)
    return {
      firstWord,
      removed,
      inserted: removed.map((word, index) => ({ ...word, text: texts[index] ?? word.text })),
    };
  const next = words[firstWord + removedCount];
  const speaker =
    removed[0]?.speaker ?? passageSpeaker ?? words[firstWord - 1]?.speaker ?? next?.speaker;
  const latestStartMs = next && next.speaker === speaker ? next.startMs : Number.POSITIVE_INFINITY;
  const startMs = Math.min(
    removed[0]?.startMs ?? words[firstWord - 1]?.endMs ?? next?.startMs ?? 0,
    latestStartMs,
  );
  const endMs = removed.reduce(
    (latest, word) => Math.max(latest, word.endMs),
    removed.length > 0 ? startMs : Math.max(startMs, next?.startMs ?? 0),
  );
  const characters = texts.reduce((total, text) => total + text.length, 0);
  const at = (offset: number) => Math.round(startMs + ((endMs - startMs) * offset) / characters);
  let offset = 0;
  return {
    firstWord,
    removed,
    inserted: texts.map((text) => {
      const wordStartMs = Math.min(at(offset), latestStartMs);
      offset += text.length;
      return { startMs: wordStartMs, endMs: at(offset), text, ...spokenBy(speaker) };
    }),
  };
}

export function editWords(
  words: readonly TranscriptWord[],
  firstWord: number,
  wordCount: number,
  text: string,
): TranscriptPatch {
  const texts = wordTokens(text);
  const current = words.slice(firstWord, firstWord + wordCount);
  return changedRuns(
    current.map((word) => word.text),
    texts,
  ).map((run) =>
    retimedReplacement(
      words,
      firstWord + run.beforeStart,
      run.beforeEnd - run.beforeStart,
      texts.slice(run.afterStart, run.afterEnd),
      (current[run.beforeStart - 1] ?? current[0])?.speaker,
    ),
  );
}

function keepEdgePunctuation(texts: readonly string[], matched: readonly TranscriptWord[]) {
  const matchedLeading = edges(matched[0]?.text ?? "").leading;
  const matchedTrailing = edges(matched.at(-1)?.text ?? "").trailing;
  const ownLeading = edges(texts[0] ?? "").leading;
  const ownTrailing = edges(texts.at(-1) ?? "").trailing;
  const leading = matchedLeading.endsWith(ownLeading)
    ? matchedLeading.slice(0, matchedLeading.length - ownLeading.length)
    : matchedLeading;
  const trailing = matchedTrailing.startsWith(ownTrailing)
    ? matchedTrailing.slice(ownTrailing.length)
    : matchedTrailing;
  return texts.map(
    (text, index) =>
      (index === 0 ? leading : "") + text + (index === texts.length - 1 ? trailing : ""),
  );
}

export function findWords(
  words: readonly TranscriptWord[],
  find: string,
  speakers?: readonly number[],
) {
  const pattern = wordTokens(find).map(matchKey);
  if (pattern.length === 0) return [];
  const keys = words.map((word) => matchKey(word.text));
  const inScope = (speaker: number | undefined) =>
    speakers === undefined || (speaker !== undefined && speakers.includes(speaker));
  const ranges: { firstWord: number; wordCount: number }[] = [];
  let index = 0;
  while (index + pattern.length <= words.length) {
    const speaker = words[index]?.speaker;
    if (
      !inScope(speaker) ||
      !pattern.every(
        (key, offset) => keys[index + offset] === key && words[index + offset]?.speaker === speaker,
      )
    ) {
      index++;
      continue;
    }
    ranges.push({ firstWord: index, wordCount: pattern.length });
    index += pattern.length;
  }
  return ranges;
}

export interface WordRange {
  firstWord: number;
  wordCount: number;
}

export function replacedTexts(
  words: readonly TranscriptWord[],
  { firstWord, wordCount }: WordRange,
  replacement: readonly string[],
) {
  const matched = words.slice(firstWord, firstWord + wordCount);
  const texts = keepEdgePunctuation(replacement, matched);
  return texts.length === matched.length && texts.every((text, at) => text === matched[at]?.text)
    ? null
    : texts;
}

export function replaceRanges(
  words: readonly TranscriptWord[],
  ranges: readonly (WordRange & { replacement: readonly string[] })[],
): TranscriptPatch {
  return ranges.flatMap((range) => {
    const texts = replacedTexts(words, range, range.replacement);
    return texts ? [retimedReplacement(words, range.firstWord, range.wordCount, texts)] : [];
  });
}

export function replaceWords(
  words: readonly TranscriptWord[],
  find: string,
  replacement: string,
  speakers?: readonly number[],
): TranscriptPatch {
  const replacementTexts = wordTokens(replacement);
  return replaceRanges(
    words,
    findWords(words, find, speakers).map((range) => ({ ...range, replacement: replacementTexts })),
  );
}

function respeak(
  words: readonly TranscriptWord[],
  firstWord: number,
  end: number,
  changes: (word: TranscriptWord) => boolean,
  speaker: number,
): TranscriptPatch {
  const patch: { firstWord: number; removed: TranscriptWord[]; inserted: TranscriptWord[] }[] = [];
  for (let index = firstWord; index < end; index++) {
    const word = words[index];
    if (!word || !changes(word)) continue;
    let run = patch.at(-1);
    if (!run || run.firstWord + run.removed.length !== index) {
      run = { firstWord: index, removed: [], inserted: [] };
      patch.push(run);
    }
    run.removed.push(word);
    run.inserted.push({ ...word, speaker });
  }
  return patch;
}

export const assignSpeaker = (
  words: readonly TranscriptWord[],
  firstWord: number,
  wordCount: number,
  speaker: number,
) =>
  respeak(
    words,
    firstWord,
    Math.min(firstWord + wordCount, words.length),
    (word) => word.speaker !== speaker,
    speaker,
  );

export const mergeSpeaker = (words: readonly TranscriptWord[], speaker: number, into: number) =>
  respeak(words, 0, words.length, (word) => word.speaker === speaker, into);

export function applyPatch(words: readonly TranscriptWord[], patch: TranscriptPatch) {
  const result: TranscriptWord[] = [];
  let copied = 0;
  const copyUntil = (end: number) => {
    for (let index = copied; index < end; index++) {
      const word = words[index];
      if (word) result.push(word);
    }
  };
  for (const { firstWord, removed, inserted } of patch) {
    if (
      firstWord < copied ||
      firstWord + removed.length > words.length ||
      removed.some((word, offset) => {
        const current = words[firstWord + offset];
        return !current || !sameWord(word, current);
      })
    )
      throw new Error("The change does not match the transcript it applies to.");
    copyUntil(firstWord);
    for (const word of inserted) result.push(word);
    copied = firstWord + removed.length;
  }
  copyUntil(words.length);
  return result;
}

export function invertPatch(patch: TranscriptPatch): TranscriptPatch {
  let shift = 0;
  return patch.map(({ firstWord, removed, inserted }) => {
    const inverse = { firstWord: firstWord + shift, removed: inserted, inserted: removed };
    shift += inserted.length - removed.length;
    return inverse;
  });
}

export function diffWords(
  before: readonly TranscriptWord[],
  after: readonly TranscriptWord[],
): TranscriptPatch {
  const patch: WordReplacement[] = [];
  let removedUntil = 0;
  let insertedUntil = 0;
  const matches = () => {
    const removed = before[removedUntil];
    const inserted = after[insertedUntil];
    return removed !== undefined && inserted !== undefined && sameWord(removed, inserted);
  };
  while (removedUntil < before.length || insertedUntil < after.length) {
    if (matches()) {
      removedUntil++;
      insertedUntil++;
      continue;
    }
    const firstWord = removedUntil;
    const firstInserted = insertedUntil;
    while ((removedUntil < before.length || insertedUntil < after.length) && !matches()) {
      const removed = before[removedUntil];
      const inserted = after[insertedUntil];
      if (removed && (!inserted || wordOrder(removed, inserted) < 0)) removedUntil++;
      else insertedUntil++;
    }
    patch.push({
      firstWord,
      removed: before.slice(firstWord, removedUntil),
      inserted: after.slice(firstInserted, insertedUntil),
    });
  }
  return patch;
}

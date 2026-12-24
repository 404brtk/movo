import type { TranscriptWord } from "./contracts/transcriptions.ts";

export const maxPassageCharacters = 84;
export const maxPassageMs = 7000;
export const passageBreakSilenceMs = 3000;
const closingMarks = String.raw`["'”’)\]]*$`;
const sentenceEnding = new RegExp(`[.!?…]${closingMarks}`, "u");
const clauseEnding = new RegExp(`[,;:]${closingMarks}`, "u");
const openingMarks = /^["'“‘([]+/u;
const abbreviations = new Set([
  "mr.",
  "mrs.",
  "ms.",
  "dr.",
  "prof.",
  "rev.",
  "hon.",
  "gen.",
  "gov.",
  "sen.",
  "rep.",
  "capt.",
  "lt.",
  "col.",
  "sgt.",
  "st.",
  "mt.",
  "vs.",
  "etc.",
  "e.g.",
  "i.e.",
  "cf.",
  "approx.",
  "fig.",
]);

export interface TranscriptPassage {
  startMs: number;
  endMs: number;
  text: string;
  firstWord: number;
  speaker: number | undefined;
  words: readonly TranscriptWord[];
}

function earliestStartsFrom(words: readonly TranscriptWord[]) {
  let earliestMs = Number.POSITIVE_INFINITY;
  return words
    .map((_, index) => {
      earliestMs = Math.min(earliestMs, words[words.length - 1 - index]?.startMs ?? earliestMs);
      return earliestMs;
    })
    .toReversed();
}

function passage(
  words: readonly TranscriptWord[],
  firstWord: number,
  earliestStarts: readonly number[],
): TranscriptPassage {
  const [first] = words;
  if (!first) throw new Error("A passage needs at least one word.");
  let endMs = first.endMs;
  const text = words
    .map((word) => {
      endMs = Math.max(endMs, word.endMs);
      return word.text;
    })
    .join(" ");
  return {
    startMs: earliestStarts[firstWord] ?? first.startMs,
    endMs,
    text,
    firstWord,
    speaker: first.speaker,
    words,
  };
}

function endsSentence(text: string) {
  return (
    sentenceEnding.test(text) && !abbreviations.has(text.replace(openingMarks, "").toLowerCase())
  );
}

function fits({ text, startMs, endMs }: TranscriptPassage) {
  return text.length <= maxPassageCharacters && endMs - startMs <= maxPassageMs;
}

function middleCut(
  { words, text, firstWord }: TranscriptPassage,
  earliestStarts: readonly number[],
) {
  let leftLength = -1;
  const places = words.slice(0, -1).map((word, index) => {
    leftLength += word.text.length + 1;
    return {
      index: index + 1,
      inOrder: words[index + 1]?.startMs === earliestStarts[firstWord + index + 1],
      imbalance: Math.abs(2 * leftLength - text.length),
      clause:
        clauseEnding.test(word.text) &&
        4 * leftLength >= text.length &&
        4 * leftLength <= 3 * text.length,
    };
  });
  const cuts = places.filter((place) => place.inOrder);
  if (cuts.length === 0) return undefined;
  const clauseCuts = cuts.filter((cut) => cut.clause);
  return (clauseCuts.length > 0 ? clauseCuts : cuts).reduce((best, cut) =>
    cut.imbalance < best.imbalance ? cut : best,
  ).index;
}

function appendFittingPassages(
  passages: TranscriptPassage[],
  words: readonly TranscriptWord[],
  firstWord: number,
  earliestStarts: readonly number[],
) {
  const whole = passage(words, firstWord, earliestStarts);
  const cut = fits(whole) ? undefined : middleCut(whole, earliestStarts);
  if (cut === undefined) {
    passages.push(whole);
    return;
  }
  appendFittingPassages(passages, words.slice(0, cut), firstWord, earliestStarts);
  appendFittingPassages(passages, words.slice(cut), firstWord + cut, earliestStarts);
}

export function transcriptPassages(words: readonly TranscriptWord[]) {
  const passages: TranscriptPassage[] = [];
  const earliestStarts = earliestStartsFrom(words);
  let firstWord = 0;
  let latestEndMs = 0;
  words.forEach((word, index) => {
    latestEndMs = Math.max(latestEndMs, word.endMs);
    const next = words[index + 1];
    if (
      next &&
      next.speaker === word.speaker &&
      !endsSentence(word.text) &&
      next.startMs - latestEndMs < passageBreakSilenceMs
    )
      return;
    appendFittingPassages(passages, words.slice(firstWord, index + 1), firstWord, earliestStarts);
    firstWord = index + 1;
  });
  return passages;
}

export function currentTimedIndex(
  items: readonly { readonly startMs: number }[],
  positionMs: number,
) {
  let started = 0;
  let notStarted = items.length;
  while (started < notStarted) {
    const middle = Math.floor((started + notStarted) / 2);
    const item = items[middle];
    if (item && item.startMs <= positionMs) started = middle + 1;
    else notStarted = middle;
  }
  return started - 1;
}

export function spokenPassages(
  passages: readonly Pick<TranscriptPassage, "startMs" | "endMs">[],
  positionMs: number,
) {
  const started = passages.slice(0, currentTimedIndex(passages, positionMs) + 1);
  const spoken = started.flatMap(({ endMs }, index) => (endMs > positionMs ? [index] : []));
  if (spoken.length > 0 || started.length === 0) return spoken;
  const latestEndMs = started.reduce((latest, { endMs }) => Math.max(latest, endMs), 0);
  return [started.findLastIndex(({ endMs }) => endMs === latestEndMs)];
}

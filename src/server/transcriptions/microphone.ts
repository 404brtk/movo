import type { Transcript, TranscriptWord } from "../../shared/contracts/transcriptions.ts";
import { matchKey } from "../../shared/transcript-edits.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";

const echoMs = 500;
const minEchoedWords = 3;
const pauseMs = 300;
const self = 1;
const others = 2;
export const firstComputerSpeaker = others;

export function withoutEcho(microphone: Transcript, computer: Transcript): Transcript {
  const played = new Map<string, TranscriptWord[]>();
  for (const word of computer.words) {
    const same = played.get(matchKey(word.text));
    if (same) same.push(word);
    else played.set(matchKey(word.text), [word]);
  }
  const echoes = ({ text, startMs }: TranscriptWord) =>
    played.get(matchKey(text))?.some((word) => Math.abs(word.startMs - startMs) <= echoMs) ?? false;
  return {
    ...microphone,
    words: transcriptPassages(microphone.words)
      .filter(({ words }) => {
        const echoed = words.filter(echoes).length;
        return echoed < minEchoedWords || echoed <= words.length / 2;
      })
      .flatMap(({ words }) => words),
  };
}

function utterances(words: readonly TranscriptWord[]) {
  return transcriptPassages(words).flatMap((passage) => {
    const parts: TranscriptWord[][] = [];
    let latestEndMs = 0;
    for (const word of passage.words) {
      const part = parts.at(-1);
      if (part && word.startMs - latestEndMs < pauseMs) part.push(word);
      else parts.push([word]);
      latestEndMs = Math.max(latestEndMs, word.endMs);
    }
    return parts.map((part) => ({ startMs: part[0]?.startMs ?? 0, words: part }));
  });
}

const spokenBy = (words: readonly TranscriptWord[], speaker: number) =>
  words.map((word) => ({ ...word, speaker }));

export function joinMicrophone(computer: Transcript, microphone: Transcript): Transcript {
  if (microphone.words.length === 0) return computer;
  if (computer.words.length === 0) return microphone;
  const identified = computer.words.some((word) => word.speaker !== undefined);
  return {
    language: computer.language ?? microphone.language,
    words: [
      ...utterances(identified ? computer.words : spokenBy(computer.words, others)),
      ...utterances(spokenBy(microphone.words, self)),
    ]
      .toSorted((first, second) => first.startMs - second.startMs)
      .flatMap(({ words }) => words),
    self,
    ...(identified ? {} : { others }),
  };
}

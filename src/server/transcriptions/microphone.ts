import type { Transcript, TranscriptWord } from "../../shared/contracts/transcriptions.ts";
import { soundFrameMs } from "./prepared-audio.ts";

const quietestSpeech = 1e-6;
const microphoneShare = 0.5;
const passagePauseMs = 300;

export interface SoundLevels {
  mix: Float32Array;
  microphone: Float32Array;
}

function spokenIntoMicrophone(levels: SoundLevels, words: readonly TranscriptWord[]) {
  let frames = 0;
  let mix = 0;
  let microphone = 0;
  for (const { startMs, endMs } of words) {
    if (startMs === endMs) continue;
    const end = Math.ceil(endMs / soundFrameMs);
    for (let frame = Math.floor(startMs / soundFrameMs); frame < end; frame++) {
      frames++;
      mix += levels.mix[frame] ?? 0;
      microphone += levels.microphone[frame] ?? 0;
    }
  }
  return mix <= frames * quietestSpeech ? undefined : microphone >= mix * microphoneShare;
}

function markMicrophoneSpeaker(transcript: Transcript, levels: SoundLevels): Transcript {
  const balances = new Map<number, number>();
  for (const word of transcript.words) {
    const intoMicrophone = spokenIntoMicrophone(levels, [word]);
    if (word.speaker === undefined || intoMicrophone === undefined) continue;
    balances.set(word.speaker, (balances.get(word.speaker) ?? 0) + (intoMicrophone ? 1 : -1));
  }
  const [self, ...sharingMicrophone] = [...balances.keys()].filter(
    (speaker) => (balances.get(speaker) ?? 0) > 0,
  );
  return self === undefined || sharingMicrophone.length > 0 ? transcript : { ...transcript, self };
}

function passagesBetweenPauses(words: readonly TranscriptWord[]) {
  const passages: TranscriptWord[][] = [];
  let latestEndMs = 0;
  for (const word of words) {
    const passage = passages.at(-1);
    if (passage && word.startMs - latestEndMs < passagePauseMs) passage.push(word);
    else passages.push([word]);
    latestEndMs = Math.max(latestEndMs, word.endMs);
  }
  return passages;
}

function labelMicrophonePassages(transcript: Transcript, levels: SoundLevels): Transcript {
  const passages = passagesBetweenPauses(transcript.words).map((words) => ({
    words,
    intoMicrophone: spokenIntoMicrophone(levels, words),
  }));
  const sides = new Set(passages.flatMap(({ intoMicrophone }) => intoMicrophone ?? []));
  if (sides.size < 2) return transcript;
  const [startsWithSelf] = sides;
  const self = startsWithSelf ? 1 : 2;
  const others = startsWithSelf ? 2 : 1;
  let speaker = 1;
  return {
    ...transcript,
    words: passages.flatMap(({ words, intoMicrophone }) => {
      if (intoMicrophone !== undefined) speaker = intoMicrophone ? self : others;
      return words.map((word) => ({ ...word, speaker }));
    }),
    self,
    others,
  };
}

export const labelMicrophone = (transcript: Transcript, levels: SoundLevels) =>
  transcript.words.some((word) => word.speaker !== undefined)
    ? markMicrophoneSpeaker(transcript, levels)
    : labelMicrophonePassages(transcript, levels);

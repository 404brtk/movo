import type { InterfaceLanguage } from "./contracts/languages.ts";
import type { Transcript, TranscriptWord } from "./contracts/transcriptions.ts";

const speakerTitles: Record<InterfaceLanguage, string> = { en: "Speaker", pl: "Mówca" };

export const unnamedSpeaker = (id: number, language: InterfaceLanguage = "en") =>
  `${speakerTitles[language]} ${id}`;

export function transcriptSpeakers(
  {
    words,
    speakers = [],
  }: Pick<Transcript, "speakers"> & { words: readonly Pick<TranscriptWord, "speaker">[] },
  language?: InterfaceLanguage,
) {
  const ids = [
    ...new Set(words.flatMap((word) => (word.speaker === undefined ? [] : [word.speaker]))),
  ];
  const names = new Map(speakers.map((speaker) => [speaker.id, speaker.name]));
  return {
    ids,
    labeled: ids.length > 1 || ids.some((id) => names.has(id)),
    label: (id: number) => names.get(id) ?? unnamedSpeaker(id, language),
    nameOf: (id: number) => names.get(id) ?? null,
    known: (id: number) => ids.includes(id) || names.has(id),
    nextId: Math.max(0, ...ids, ...names.keys()) + 1,
  };
}

export type TranscriptSpeakers = ReturnType<typeof transcriptSpeakers>;

import type { InterfaceLanguage } from "./contracts/languages.ts";
import type { Transcript, TranscriptWord } from "./contracts/transcriptions.ts";

export type SpeakerLabelStyle = InterfaceLanguage | "model";

const unnamedLabels: Record<
  SpeakerLabelStyle,
  { speaker: (id: number) => string; self: (id: number) => string; others: string }
> = {
  en: { speaker: (id) => `Speaker ${id}`, self: () => "You", others: "Others" },
  pl: { speaker: (id) => `Mówca ${id}`, self: () => "Ty", others: "Rozmówcy" },
  model: {
    speaker: (id) => `Speaker ${id}`,
    self: (id) => `Speaker ${id} (made this recording)`,
    others: "Others (one or more people)",
  },
};

export const unnamedSpeaker = (id: number, language: InterfaceLanguage) =>
  unnamedLabels[language].speaker(id);

export function transcriptSpeakers(
  {
    words,
    speakers = [],
    self,
    others,
  }: Pick<Transcript, "speakers" | "self" | "others"> & {
    words: readonly Pick<TranscriptWord, "speaker">[];
  },
  style: SpeakerLabelStyle = "en",
) {
  const ids = [
    ...new Set(words.flatMap((word) => (word.speaker === undefined ? [] : [word.speaker]))),
  ];
  const names = new Map(speakers.map((speaker) => [speaker.id, speaker.name]));
  const identified = new Set([...names.keys(), self, others].filter((id) => id !== undefined));
  const labels = unnamedLabels[style];
  const unnamedLabel = (id: number) =>
    id === self ? labels.self(id) : id === others ? labels.others : labels.speaker(id);
  return {
    ids,
    labeled: ids.length > 1 || ids.some((id) => identified.has(id)),
    label: (id: number) => names.get(id) ?? unnamedLabel(id),
    unnamedLabel,
    nameOf: (id: number) => names.get(id) ?? null,
    known: (id: number) => ids.includes(id) || identified.has(id),
    nextId: Math.max(0, ...ids, ...identified) + 1,
  };
}

export type TranscriptSpeakers = ReturnType<typeof transcriptSpeakers>;

import type { Transcript, TranscriptSpeaker } from "./contracts/transcriptions.ts";

export function passageSpeakers(
  passages: readonly { readonly speaker?: number | undefined }[],
  speakers: readonly TranscriptSpeaker[] = [],
) {
  const ids = [
    ...new Set(passages.flatMap(({ speaker }) => (speaker === undefined ? [] : [speaker]))),
  ];
  const names = new Map(speakers.map((speaker) => [speaker.id, speaker.name]));
  return {
    ids,
    labeled: ids.length > 1 || ids.some((id) => names.has(id)),
    label: (id: number) => names.get(id) ?? `Speaker ${id}`,
    nameOf: (id: number) => names.get(id) ?? null,
    known: (id: number) => ids.includes(id) || names.has(id),
    nextId: Math.max(0, ...ids, ...names.keys()) + 1,
  };
}

export const transcriptSpeakers = ({ words, speakers }: Transcript) =>
  passageSpeakers(words, speakers);

export type TranscriptSpeakers = ReturnType<typeof transcriptSpeakers>;

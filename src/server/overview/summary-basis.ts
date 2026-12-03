import type { Transcript, TranscriptSpeaker } from "../../shared/contracts/transcriptions.ts";
import { alignedRuns } from "../../shared/sequence-diff.ts";
import { transcriptSpeakers, type TranscriptSpeakers } from "../../shared/transcript-speakers.ts";

export interface SummaryBasis {
  texts: string[];
  speakers: (number | null)[];
  names: TranscriptSpeaker[];
}

export const summaryBasis = ({ words, speakers = [] }: Transcript): SummaryBasis => ({
  texts: words.map(({ text }) => text),
  speakers: words.map(({ speaker }) => speaker ?? null),
  names: [...speakers],
});

const spokenWords = (basis: SummaryBasis) =>
  basis.texts.map((text, index) => JSON.stringify([basis.speakers[index] ?? null, text]));

const labels = (basis: SummaryBasis) =>
  transcriptSpeakers({
    words: basis.speakers.map((speaker) => (speaker === null ? {} : { speaker })),
    speakers: basis.names,
  });

export function changedPlaces(basis: SummaryBasis, transcript: Transcript) {
  const current = summaryBasis(transcript);
  const words = alignedRuns(spokenWords(basis), spokenWords(current));
  if (!words) return null;
  const before = labels(basis);
  const after = labels(current);
  const sameSpeakers =
    before.ids.length === after.ids.length && after.ids.every((id) => before.ids.includes(id));
  const shownLabel = (speakers: TranscriptSpeakers, id: number) =>
    sameSpeakers && !speakers.labeled ? null : speakers.label(id);
  const relabeled = after.ids.filter(
    (id) => before.ids.includes(id) && shownLabel(before, id) !== shownLabel(after, id),
  );
  return words.length + relabeled.length;
}

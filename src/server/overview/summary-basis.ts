import type { Transcript } from "../../shared/contracts/transcriptions.ts";
import { alignedRuns } from "../../shared/sequence-diff.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";
import { transcriptSpeakers } from "../../shared/transcript-speakers.ts";
import { textKey } from "../text-key.ts";

export interface SummaryBasis {
  passages: string[];
  speakers: Record<string, string | null>;
}

export function summaryBasis(transcript: Transcript): SummaryBasis {
  const speakers = transcriptSpeakers(transcript);
  return {
    passages: transcriptPassages(transcript.words).map(({ speaker, text }) =>
      textKey(`${speaker ?? ""}\n${text}`),
    ),
    speakers: Object.fromEntries(speakers.ids.map((id) => [id, speakers.nameOf(id)])),
  };
}

export function changedPlaces(basis: SummaryBasis, transcript: Transcript) {
  const current = summaryBasis(transcript);
  const passages = alignedRuns(basis.passages, current.passages);
  if (!passages) return null;
  const renamed = Object.entries(current.speakers).filter(
    ([id, name]) => id in basis.speakers && basis.speakers[id] !== name,
  );
  return passages.length + renamed.length;
}

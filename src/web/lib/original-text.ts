import type { TranslationView } from "../../shared/contracts/translations.ts";
import type { TranscriptPassage } from "../../shared/transcript-passages.ts";

export function originalText(
  originals: TranslationView["originals"],
  { startMs, endMs, speaker }: Pick<TranscriptPassage, "startMs" | "endMs" | "speaker">,
) {
  return originals
    .filter(
      (original) =>
        (original.speaker === undefined || original.speaker === speaker) &&
        original.startMs <= endMs &&
        original.endMs >= startMs,
    )
    .flatMap((original) => (original.text === null ? [] : [original.text]))
    .join(" ");
}

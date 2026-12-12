import { transcriptSpeakers as getSpeakers } from "../../shared/transcript-speakers.ts";
import i18n from "../i18n.ts";
import type { ModelStatus } from "../../shared/contracts/models.ts";

export const speakerLabelsTitle = (model: Pick<ModelStatus, "maxSpeakers">) =>
  i18n.t("transcript:upToSpeakers", { max: model.maxSpeakers });

export function transcriptSpeakers(transcript: Parameters<typeof getSpeakers>[0]) {
  const speakers = getSpeakers(transcript);
  return {
    ...speakers,
    label: (speaker: number) =>
      speakers.nameOf(speaker) ?? i18n.t("transcript:speaker", { speaker }),
  };
}

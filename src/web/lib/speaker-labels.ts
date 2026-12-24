import { unnamedSpeaker } from "../../shared/transcript-speakers.ts";
import i18n, { interfaceLanguage } from "../i18n.ts";
import type { ModelStatus } from "../../shared/contracts/models.ts";

export const speakerLabelsTitle = (model: Pick<ModelStatus, "maxSpeakers">) =>
  i18n.t("transcript:upToSpeakers", { max: model.maxSpeakers });

export const speakerLabel = (speaker: number) => unnamedSpeaker(speaker, interfaceLanguage());

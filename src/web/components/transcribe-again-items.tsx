import { useTranslation } from "react-i18next";
import { useState } from "react";
import { SpeechToTextIcon } from "@hugeicons/core-free-icons";
import { useQuery } from "@tanstack/react-query";
import { Schema } from "effect";
import {
  SpeakerModelId,
  TranscriptionModelId,
  type ModelStatus,
} from "../../shared/contracts/models.ts";
import type { TranscriptionRetry } from "../../shared/contracts/transcriptions.ts";
import { modelsOptions } from "../lib/api.ts";
import { speakerLabelsTitle } from "../lib/speaker-labels.ts";
import { MenuIcon } from "./menu-icon.tsx";
import { Spinner } from "./spinner.tsx";
import {
  DropdownMenuDetail,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu.tsx";

const noLabels = "none";

function ModelRadioItem({
  model,
  title,
  detail,
}: {
  model: ModelStatus;
  title: string;
  detail?: string;
}) {
  const { t } = useTranslation("recording");
  const ready = model.state === "ready";
  const hint = ready ? detail : t("notInstalled");
  return (
    <DropdownMenuRadioItem value={model.id} disabled={!ready}>
      {title}
      {hint ? <DropdownMenuDetail>{hint}</DropdownMenuDetail> : null}
    </DropdownMenuRadioItem>
  );
}

export function TranscribeAgainItems({
  confirms,
  onTranscribe,
}: {
  confirms: boolean;
  onTranscribe: (choice: TranscriptionRetry) => void;
}) {
  const { t } = useTranslation("recording");
  const models = useQuery(modelsOptions);
  const [changes, setChanges] = useState<TranscriptionRetry>({});
  const choice = models.data && {
    modelId: models.data.transcriptionModelId,
    speakerModelId: models.data.speakerModelId,
    ...changes,
  };
  const modelsFor = (role: ModelStatus["role"]) =>
    models.data?.models.filter((model) => model.role === role) ?? [];
  const isReady = (id: ModelStatus["id"] | null | undefined) =>
    models.data?.models.some((model) => model.id === id && model.state === "ready") ?? false;
  const canTranscribe =
    choice !== undefined &&
    isReady(choice.modelId) &&
    (choice.speakerModelId === null || isReady(choice.speakerModelId));
  return (
    <>
      {choice ? (
        <>
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("transcriptionModel")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={choice.modelId}
              onValueChange={(value: unknown) => {
                if (Schema.is(TranscriptionModelId)(value))
                  setChanges({ ...changes, modelId: value });
              }}
            >
              {modelsFor("transcription").map((model) => (
                <ModelRadioItem key={model.id} model={model} title={model.name} />
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuGroup className="mt-1.5">
            <DropdownMenuLabel>{t("speakerLabels")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={choice.speakerModelId ?? noLabels}
              onValueChange={(value: unknown) =>
                setChanges({
                  ...changes,
                  speakerModelId: Schema.is(SpeakerModelId)(value) ? value : null,
                })
              }
            >
              <DropdownMenuRadioItem value={noLabels}>{t("noLabels")}</DropdownMenuRadioItem>
              {modelsFor("speakers").map((model) => (
                <ModelRadioItem
                  key={model.id}
                  model={model}
                  title={speakerLabelsTitle(model)}
                  detail={model.name}
                />
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </>
      ) : (
        <DropdownMenuItem disabled>
          {models.isPending ? <Spinner /> : null}
          {models.isPending ? t("checkingModels") : t("checkingModelsError")}
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={!canTranscribe} onClick={() => onTranscribe(choice ?? {})}>
        <MenuIcon icon={SpeechToTextIcon} />
        {confirms ? `${t("transcribe")}…` : t("transcribe")}
      </DropdownMenuItem>
    </>
  );
}

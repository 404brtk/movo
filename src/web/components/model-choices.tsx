import { useTranslation } from "react-i18next";
import { useId, type ComponentProps, type ReactNode } from "react";
import { CpuIcon, UserMultipleIcon } from "@hugeicons/core-free-icons";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";
import {
  SpeakerLabels,
  SpeakerModelId,
  TranscriptionModelChoice,
  TranscriptionModelId,
  type ModelCatalog,
  type ModelStatus,
} from "../../shared/contracts/models.ts";
import { chooseSpeakerLabels, chooseTranscriptionModel, modelsOptions } from "../lib/api.ts";
import { formatBytes } from "../lib/format.ts";
import { speakerLabelsTitle } from "../lib/speaker-labels.ts";
import { cn } from "../lib/utils.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { ModelActions, ModelDetails, useModelInstallation } from "./model-installation.tsx";
import { Collapsible } from "./ui/collapsible.tsx";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group.tsx";

const off = "off";

function useCatalogChoice<Choice extends Partial<ModelCatalog>>(
  name: string,
  isChoice: (value: unknown) => value is Choice,
  save: (choice: Choice) => Promise<Choice>,
) {
  const queryClient = useQueryClient();
  const mutationKey = [name];
  const { mutate, error } = useMutation({
    mutationKey,
    scope: { id: name },
    mutationFn: save,
    onSuccess: (saved) =>
      queryClient.setQueryData(
        modelsOptions.queryKey,
        (current) => current && { ...current, ...saved },
      ),
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey }) === 1)
        void queryClient.invalidateQueries({ queryKey: modelsOptions.queryKey });
    },
  });
  const pending = useMutationState({
    filters: { mutationKey, status: "pending" },
    select: (mutation) => mutation.state.variables,
  })
    .filter(isChoice)
    .at(-1);
  return { choose: mutate, error, pending };
}

function Option({
  value,
  title,
  description,
  disabled,
  children,
}: {
  value: string;
  title: string;
  description: ReactNode;
  disabled: boolean;
  children?: ReactNode;
}) {
  const radioId = useId();
  const titleId = useId();
  const descriptionId = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex min-w-[200px] flex-1 items-start gap-3">
        <RadioGroupItem
          id={radioId}
          value={value}
          disabled={disabled}
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          className="mt-px"
        />
        <label
          htmlFor={radioId}
          className={cn("min-w-0", disabled ? "cursor-default" : "cursor-pointer")}
        >
          <span id={titleId} className="block text-[13.5px]/5 font-medium">
            {title}
          </span>
          <span
            id={descriptionId}
            className="mt-px block text-xs/[18px] text-pretty text-muted-foreground tabular-nums"
          >
            {description}
          </span>
        </label>
      </div>
      {children}
    </div>
  );
}

function ModelOption({
  model,
  title,
  description,
  blocksTranscription,
}: {
  model: ModelStatus;
  title: string;
  description: ReactNode;
  blocksTranscription: boolean;
}) {
  const { t } = useTranslation("settings");

  const installation = useModelInstallation(model);
  return (
    <Collapsible>
      <Option
        value={model.id}
        title={title}
        disabled={model.state !== "ready"}
        description={description}
      >
        <ModelActions
          model={model}
          title={title}
          installation={installation}
          downloadLabel={t("download")}
          subject={model.name}
        />
      </Option>
      <ModelDetails
        model={model}
        title={title}
        installation={installation}
        note={
          installation.busy
            ? t("downloadingNote")
            : blocksTranscription && model.state === "missing"
              ? t("chosenMissing")
              : null
        }
        className="pl-[30px]"
      />
    </Collapsible>
  );
}

function ChoiceRow({
  icon,
  title,
  optional = false,
  description,
  value,
  onChoose,
  error,
  children,
}: {
  icon: ComponentProps<typeof AccentIcon>["icon"];
  title: string;
  optional?: boolean;
  description: string;
  value: string;
  onChoose: (value: unknown) => void;
  error: Error | null;
  children: ReactNode;
}) {
  const { t } = useTranslation("settings");

  const headingId = useId();
  return (
    <li aria-labelledby={headingId} className="flex gap-3.5 py-3">
      <span className="w-[30px] shrink-0 pt-px">
        <AccentIcon icon={icon} size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <h3 id={headingId} className="text-[13.5px]/[normal] font-medium">
            {title}
          </h3>
          {optional ? (
            <span className="text-[12.5px]/[normal] text-muted-foreground">{t("optional")}</span>
          ) : null}
        </div>
        <p className="mt-px text-xs/[18px] text-pretty text-muted-foreground">{description}</p>
        <RadioGroup
          aria-labelledby={headingId}
          value={value}
          onValueChange={onChoose}
          className="mt-3 gap-3.5"
        >
          {children}
        </RadioGroup>
        {error ? (
          <p role="alert" className="mt-2.5 text-xs/[18px] wrap-anywhere text-destructive">
            {error.message}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function TranscriptionModelRow({ catalog }: { catalog: ModelCatalog }) {
  const { t } = useTranslation("settings");

  const { choose, error, pending } = useCatalogChoice(
    "transcription-model",
    Schema.is(TranscriptionModelChoice),
    chooseTranscriptionModel,
  );
  const models = catalog.models.filter((model) => model.role === "transcription");
  const anyReady = models.some((model) => model.state === "ready");
  const { transcriptionModelId } = pending ?? catalog;
  return (
    <ChoiceRow
      icon={CpuIcon}
      title={t("transcriptionModel")}
      description={anyReady ? t("transcriptionModelPurpose") : t("installNote")}
      value={transcriptionModelId}
      onChoose={(value) => {
        if (Schema.is(TranscriptionModelId)(value)) choose({ transcriptionModelId: value });
      }}
      error={error}
    >
      {models.map((model) => (
        <ModelOption
          key={model.id}
          model={model}
          title={model.name}
          description={`${t(model.id)} · ${formatBytes(model.bytes)}`}
          blocksTranscription={anyReady && model.id === transcriptionModelId}
        />
      ))}
    </ChoiceRow>
  );
}

export function SpeakerLabelsRow({ catalog }: { catalog: ModelCatalog }) {
  const { t } = useTranslation("settings");

  const { choose, error, pending } = useCatalogChoice(
    "speaker-labels",
    Schema.is(SpeakerLabels),
    chooseSpeakerLabels,
  );
  const { speakerModelId } = pending ?? catalog;
  return (
    <ChoiceRow
      icon={UserMultipleIcon}
      title={t("speakerLabels")}
      optional
      description={t("speakerLabelsPurpose")}
      value={speakerModelId ?? off}
      onChoose={(value) =>
        choose({ speakerModelId: Schema.is(SpeakerModelId)(value) ? value : null })
      }
      error={error}
    >
      <Option value={off} title={t("off")} description={t("labelsOff")} disabled={false} />
      {catalog.models
        .filter((model) => model.role === "speakers")
        .map((model) => (
          <ModelOption
            key={model.id}
            model={model}
            title={speakerLabelsTitle(model)}
            description={
              <>
                <span className="font-medium text-foreground/80">{model.name}</span> · {t(model.id)}{" "}
                · {formatBytes(model.bytes)}
              </>
            }
            blocksTranscription={model.id === speakerModelId}
          />
        ))}
    </ChoiceRow>
  );
}

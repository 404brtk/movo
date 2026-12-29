import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CpuIcon, Download04Icon, Link01Icon, UserMultipleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  activeInstallationPhases,
  type ManagedCopy,
  type MediaToolsStatus,
  type YtdlpStatus,
  type ToolAvailability,
  type ToolDownload,
  type ToolInstallation,
} from "../../shared/contracts/media-tools.ts";
import {
  activeModelPhases,
  type ModelCatalog,
  type ModelStatus,
  type SpeakerModelId,
} from "../../shared/contracts/models.ts";
import {
  chooseSpeakerLabels,
  installMediaTools,
  installModel,
  installYtdlp,
  mediaToolsOptions,
  modelsOptions,
  ytdlpOptions,
} from "../lib/api.ts";
import { jobError } from "../lib/errors.ts";
import { formatBytes } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { PageHeader } from "./page-header.tsx";
import { Spinner } from "./spinner.tsx";
import { StatusIndicator } from "./status-indicator.tsx";
import { Button } from "./ui/button.tsx";
import { Checkbox } from "./ui/checkbox.tsx";

const onboardingSpeakerModel: SpeakerModelId = "nemotron-3-diarization-q8";

type Part = {
  state: "ready" | "installing" | "available" | "unavailable";
  problem?: string | undefined;
  bytes: number;
  install: () => Promise<unknown>;
};

type Tile = {
  id: "transcribe" | "links" | "speakers";
  icon: IconSvgElement;
  required: boolean;
  parts: Part[];
};

function toolPart(
  status: {
    download: ToolDownload | null;
    managed: ManagedCopy;
    installation: ToolInstallation;
  },
  tools: ToolAvailability[],
  install: () => Promise<unknown>,
): Part {
  const ready = tools.every((tool) => tool.state === "ready");
  const problem = tools
    .flatMap((tool) =>
      tool.state === "broken" && tool.source === "configured" ? [tool.message] : [],
    )
    .at(0);
  return {
    state: ready
      ? "ready"
      : activeInstallationPhases.includes(status.installation.phase)
        ? "installing"
        : status.managed.action
          ? "available"
          : "unavailable",
    problem,
    bytes: status.download?.bytes ?? 0,
    install,
  };
}

function modelPart(model: ModelStatus): Part {
  return {
    state:
      model.state === "ready"
        ? "ready"
        : activeModelPhases.includes(model.installation.phase)
          ? "installing"
          : model.state === "missing"
            ? "available"
            : "unavailable",
    bytes: model.bytes,
    install: () => installModel(model.id),
  };
}

function speakerParts(catalog: ModelCatalog): Part[] {
  const model = catalog.models.find(
    (entry) => entry.id === (catalog.speakerModelId ?? onboardingSpeakerModel),
  );
  if (!model) return [];
  if (model.state !== "ready" || catalog.speakerModelId !== null) return [modelPart(model)];
  return [
    {
      state: "available",
      bytes: 0,
      install: () => chooseSpeakerLabels({ speakerModelId: onboardingSpeakerModel }),
    },
  ];
}

function setupTiles(media: MediaToolsStatus, ytdlp: YtdlpStatus, catalog: ModelCatalog): Tile[] {
  const transcription = catalog.models.find((model) => model.id === catalog.transcriptionModelId);
  return [
    {
      id: "transcribe",
      icon: CpuIcon,
      required: true,
      parts: [
        toolPart(media, [media.ffmpeg, media.ffprobe], installMediaTools),
        ...(transcription ? [modelPart(transcription)] : []),
      ],
    },
    {
      id: "links",
      icon: Link01Icon,
      required: false,
      parts: [toolPart(ytdlp, [ytdlp.ytdlp], installYtdlp)],
    },
    {
      id: "speakers",
      icon: UserMultipleIcon,
      required: catalog.speakerModelId !== null,
      parts: speakerParts(catalog),
    },
  ];
}

const tileClassName =
  "group flex min-h-[148px] flex-col rounded-[14px] border border-input bg-linear-to-b from-background to-subtle bg-origin-border p-3.5 pb-3 text-start shadow-button transition-press data-checked:border-primary/18 data-checked:from-tint data-checked:to-highlight data-checked:shadow-button-tinted";
const pressableTileClassName =
  "cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring hover:border-border-strong hover:from-subtle hover:to-muted data-checked:hover:border-primary/28 data-checked:hover:from-tint data-checked:hover:to-highlight motion-safe:active:scale-[0.98]";

function TileCard({
  tile,
  checked,
  onToggle,
  order,
  disabled,
}: {
  tile: Tile;
  checked: boolean;
  onToggle: () => void;
  order: number;
  disabled: boolean;
}) {
  const { t } = useTranslation(["common", "settings"]);

  const ready = tile.parts.every((part) => part.state === "ready");
  const unavailable = tile.parts.some((part) => part.state === "unavailable");
  const problem = tile.parts.find((part) => part.problem)?.problem;
  const installing = tile.parts.some((part) => part.state === "installing");
  const missingBytes = tile.parts
    .filter((part) => part.state === "available")
    .reduce((sum, part) => sum + part.bytes, 0);
  const selectable = !ready && !tile.required && !unavailable && !installing;
  const pressable = selectable && !disabled;
  const Element = selectable ? "label" : "div";
  return (
    <Element
      data-checked={checked || ready || installing ? "" : undefined}
      className={cn(
        tileClassName,
        pressable && pressableTileClassName,
        "motion-safe:slide-in-from-bottom-1.5 duration-250 ease-snappy fade-in-0 fill-mode-backwards motion-safe:animate-in",
      )}
      style={{ animationDelay: `${60 + order * 45}ms` }}
    >
      <span className="flex flex-wrap items-center justify-between gap-1">
        <AccentIcon icon={tile.icon} size={20} />
        {ready ? (
          <StatusIndicator tone="success">{t("settings:ready")}</StatusIndicator>
        ) : tile.required ? (
          <StatusIndicator tone="required">{t("onboarding.required")}</StatusIndicator>
        ) : selectable ? (
          <Checkbox checked={checked} disabled={disabled} onCheckedChange={onToggle} />
        ) : null}
      </span>
      <span className="mt-3 text-[13.5px]/[normal] font-medium">
        {t(`onboarding.${tile.id}Title`)}
      </span>
      <span className="mt-px text-xs/[18px] text-pretty text-muted-foreground group-data-checked:text-foreground/75">
        {t(`onboarding.${tile.id}Text`)}
      </span>
      <span className="mt-auto pt-2.5 text-xs/[18px] text-pretty wrap-anywhere text-muted-foreground tabular-nums group-data-checked:text-foreground/75">
        {unavailable
          ? problem
            ? jobError(problem)
            : t("settings:noAutomaticDownload").trim()
          : installing
            ? t("settings:downloading")
            : missingBytes > 0
              ? formatBytes(missingBytes)
              : null}
      </span>
    </Element>
  );
}

export function OnboardingSetup({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const { t } = useTranslation(["common", "settings"]);

  const queryClient = useQueryClient();
  const media = useQuery(mediaToolsOptions);
  const ytdlp = useQuery(ytdlpOptions);
  const models = useQuery(modelsOptions);
  const [chosen, setChosen] = useState<ReadonlySet<Tile["id"]>>(() => new Set(["links"]));
  const tiles =
    media.data && ytdlp.data && models.data
      ? setupTiles(media.data, ytdlp.data, models.data)
      : null;
  const picked = (tiles ?? [])
    .filter((tile) => tile.required || chosen.has(tile.id))
    .flatMap((tile) => tile.parts)
    .filter((part) => part.state === "available");
  const totalBytes = picked.reduce((sum, part) => sum + part.bytes, 0);
  const start = useMutation({
    mutationFn: async (parts: Part[]) => {
      const results = await Promise.allSettled(parts.map((part) => part.install()));
      const failed = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      if (failed) throw failed.reason;
    },
    onSettled: () => {
      for (const options of [mediaToolsOptions, ytdlpOptions, modelsOptions])
        void queryClient.invalidateQueries({ queryKey: options.queryKey });
    },
    onSuccess: onNext,
  });
  const statuses = [media, ytdlp, models];
  const reloading = statuses.some((status) => status.isFetching);
  const loadError = media.error ?? ytdlp.error ?? models.error;
  const failure = start.error?.message ?? loadError?.message;
  return (
    <>
      <PageHeader
        title={t("onboarding.setupTitle")}
        description={t("onboarding.setupDescription")}
      />
      {tiles ? (
        <div className="mt-6 grid gap-2.5 sm:grid-cols-3">
          {tiles.map((tile, order) => (
            <TileCard
              key={tile.id}
              tile={tile}
              order={order}
              checked={tile.required || chosen.has(tile.id)}
              disabled={start.isPending}
              onToggle={() =>
                setChosen((current) => {
                  const next = new Set(current);
                  if (!next.delete(tile.id)) next.add(tile.id);
                  return next;
                })
              }
            />
          ))}
        </div>
      ) : loadError ? null : (
        <div className="mt-6 grid gap-2.5 sm:grid-cols-3" aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-[148px] rounded-[14px] bg-subtle" />
          ))}
        </div>
      )}
      {failure ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p role="alert" className="text-xs/[18px] wrap-anywhere text-destructive">
            {failure}
          </p>
          {start.error ? null : (
            <Button
              variant="outline"
              size="sm"
              aria-busy={reloading}
              disabled={reloading}
              onClick={() => {
                for (const status of statuses) if (status.isError) void status.refetch();
              }}
            >
              {reloading ? <Spinner /> : null}
              {t("settings:tryAgain")}
            </Button>
          )}
        </div>
      ) : null}
      <div className="mt-6 flex animate-in items-center gap-2 delay-200 duration-300 ease-snappy fade-in-0 fill-mode-backwards">
        <span className="flex-1 text-xs text-muted-foreground tabular-nums">
          {totalBytes > 0 ? t("onboarding.total", { size: formatBytes(totalBytes) }) : null}
        </span>
        <Button variant="ghost" size="lg" disabled={start.isPending} onClick={onBack}>
          {t("onboarding.back")}
        </Button>
        <Button
          size="lg"
          aria-busy={start.isPending}
          disabled={start.isPending || !tiles}
          onClick={() => (picked.length > 0 ? start.mutate(picked) : onNext())}
        >
          {start.isPending ? (
            <Spinner />
          ) : picked.length > 0 ? (
            <HugeiconsIcon icon={Download04Icon} data-icon="inline-start" aria-hidden="true" />
          ) : null}
          {picked.length > 0 ? t("onboarding.download") : t("onboarding.continue")}
        </Button>
      </div>
    </>
  );
}

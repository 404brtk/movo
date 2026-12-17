import { useTranslation } from "react-i18next";
import { type ReactNode, useId, useState } from "react";
import { ComputerIcon, DashboardSquare01Icon, Mic01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { mediaToolsOptions } from "../lib/api.ts";
import {
  type CaptureApplication,
  captureSourcesOptions,
  captureStatusOptions,
  captureSupportOptions,
  useCaptureStatus,
  useStartCapture,
  useStartingCapture,
} from "../lib/desktop-capture.ts";
import { MediaToolsSetup } from "./media-tools-setup.tsx";
import { Spinner } from "./spinner.tsx";
import { TagsField } from "./tags-field.tsx";
import { Button } from "./ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog.tsx";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group.tsx";
import { Switch } from "./ui/switch.tsx";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip.tsx";

const system = "system";
const maxSourceChars = 120;

const fileSafe = (name: string) =>
  name
    .replace(/[\p{Cc}/\\]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const sourceName = (name: string) => {
  let kept = "";
  for (const { segment } of graphemes.segment(fileSafe(name))) {
    if (kept.length + segment.length > maxSourceChars) break;
    kept += segment;
  }
  return kept.trim();
};

function SourceIcon({ application }: { application: CaptureApplication | null }) {
  if (application?.icon) return <img src={application.icon} alt={""} className="size-5 shrink-0" />;
  return (
    <HugeiconsIcon
      icon={application ? DashboardSquare01Icon : ComputerIcon}
      aria-hidden="true"
      className="size-5 shrink-0 text-muted-foreground"
    />
  );
}

function SourceRow({
  value,
  label,
  description,
  icon,
}: {
  value: string;
  label: string;
  description?: string;
  icon: ReactNode;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className="flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-subtle has-data-checked:bg-tint"
    >
      <RadioGroupItem id={id} value={value} />
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{label}</span>
        {description ? (
          <span className="block truncate text-xs text-muted-foreground">{description}</span>
        ) : null}
      </span>
    </label>
  );
}

function CaptureDialog({
  systemPausesPlayback,
  onClose,
}: {
  systemPausesPlayback: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation("library");
  const [chosen, setChosen] = useState<CaptureApplication | null>(null);
  const [transcribe, setTranscribe] = useState(false);
  const [tagIds, setTagIds] = useState<readonly string[]>([]);
  const tools = useQuery(mediaToolsOptions);
  const toolsMissing =
    tools.isSuccess &&
    (tools.data.ffmpeg.state !== "ready" || tools.data.ffprobe.state !== "ready");
  const sources = useQuery(captureSourcesOptions);
  const start = useStartCapture();
  const applications = [
    ...(sources.data ?? []),
    ...(chosen && !sources.data?.some(({ id }) => id === chosen.id) ? [chosen] : []),
  ];
  const begin = () => {
    const source = (chosen && sourceName(chosen.name)) || t("capture.system");
    const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date());
    start.mutate(
      {
        application: chosen,
        title: fileSafe(t("capture.fileTitle", { source, date })),
        transcribe,
        tagIds,
      },
      { onSuccess: onClose },
    );
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("capture.title")}</DialogTitle>
        <p className="text-[13px] text-muted-foreground">{t("capture.description")}</p>
      </DialogHeader>
      <div className="px-5 pt-3.5">
        <RadioGroup
          aria-label={t("capture.source")}
          value={chosen?.id ?? system}
          disabled={start.isPending}
          onValueChange={(value) => setChosen(applications.find(({ id }) => id === value) ?? null)}
          className="-mx-3 max-h-72 w-auto gap-0.5 overflow-y-auto"
        >
          <SourceRow
            value={system}
            label={t("capture.system")}
            description={
              systemPausesPlayback
                ? t("capture.systemDescriptionPaused")
                : t("capture.systemDescription")
            }
            icon={<SourceIcon application={null} />}
          />
          <p className="px-3 pt-2.5 pb-1 text-xs text-muted-foreground">
            {t("capture.playingNow")}
          </p>
          {applications.map((application) => (
            <SourceRow
              key={application.id}
              value={application.id}
              label={application.name}
              icon={<SourceIcon application={application} />}
            />
          ))}
          {applications.length === 0 || sources.isError ? (
            <p
              role={sources.isError ? "alert" : undefined}
              className="flex min-h-10 items-center gap-2 px-3 text-xs text-muted-foreground"
            >
              {sources.isPending ? <Spinner /> : null}
              {sources.isPending
                ? t("capture.loadingSources")
                : sources.isError
                  ? t("capture.sourcesFailed")
                  : t("capture.noApps")}
            </p>
          ) : null}
        </RadioGroup>
        <div className="mt-4 grid grid-cols-1 items-center gap-x-4 gap-y-1.5 sm:grid-cols-[auto_1fr] sm:gap-y-3">
          <span className="text-[12.5px] font-medium text-muted-foreground">{t("transcript")}</span>
          <div className="flex items-center gap-2.5 text-[13px]">
            <Switch
              id="capture-transcribe"
              checked={transcribe}
              disabled={start.isPending}
              onCheckedChange={setTranscribe}
            />
            <label htmlFor="capture-transcribe">{t("capture.transcribe")}</label>
          </div>
          <span className="text-[12.5px] font-medium text-muted-foreground">{t("tags")}</span>
          <TagsField
            id="capture-tags"
            value={tagIds}
            disabled={start.isPending}
            onChange={setTagIds}
          />
        </div>
        {toolsMissing ? (
          <MediaToolsSetup
            className="mt-4 rounded-xl p-4 shadow-[inset_0_0_0_1px_var(--color-border)]"
            onClose={onClose}
          />
        ) : null}
        {start.error ? (
          <p role="alert" className="mt-3 text-[13px]/5 wrap-anywhere text-destructive">
            {start.error.message}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="ghost" />} disabled={start.isPending}>
          {t("cancel")}
        </DialogClose>
        <Button
          aria-busy={start.isPending}
          disabled={start.isPending || tools.isPending || toolsMissing}
          onClick={begin}
        >
          {start.isPending ? (
            <Spinner />
          ) : (
            <HugeiconsIcon icon={Mic01Icon} data-icon="inline-start" aria-hidden="true" />
          )}
          {t("capture.start")}
        </Button>
      </DialogFooter>
    </>
  );
}

export function CaptureAudio() {
  const { t } = useTranslation("library");
  const [open, setOpen] = useState(false);
  const support = useQuery(captureSupportOptions);
  const status = useCaptureStatus();
  const label = (
    <>
      <HugeiconsIcon icon={Mic01Icon} data-icon="inline-start" aria-hidden="true" />
      {t("capture.button")}
    </>
  );
  const statusFailed = useQuery(captureStatusOptions).isError;
  const starting = useStartingCapture();
  const unavailableReason = support.data?.unavailable;
  const unavailable = unavailableReason
    ? t(`capture.unavailable.${unavailableReason}`)
    : support.isError
      ? t("capture.supportFailed")
      : statusFailed
        ? t("capture.statusFailed", { ns: "common" })
        : null;
  if (unavailable) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            render={<Button variant="outline" disabled focusableWhenDisabled />}
            aria-description={unavailable}
          >
            {label}
          </TooltipTrigger>
          <TooltipContent side="bottom">{unavailable}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || !starting) setOpen(next);
      }}
    >
      <DialogTrigger
        render={<Button variant="outline" />}
        disabled={!support.isSuccess || status?.state !== "idle"}
      >
        {label}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[520px]">
        {support.data ? (
          <CaptureDialog
            systemPausesPlayback={support.data.systemPausesPlayback}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

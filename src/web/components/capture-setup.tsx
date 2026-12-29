import { useTranslation } from "react-i18next";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  AudioWave01Icon,
  ComputerIcon,
  DashboardSquare01Icon,
  Mic01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { mediaToolsOptions, tagsOptions } from "../lib/api.ts";
import {
  type CaptureApplication,
  type CaptureChoices,
  type CaptureSource,
  captureSourcesOptions,
  rememberChoices,
  rememberedChoices,
  useStartCapture,
} from "../lib/desktop-capture.ts";
import { cn } from "../lib/utils.ts";
import { MicrophoneField, useMicrophoneChoice } from "./capture-microphone.tsx";
import { MediaToolsSetup } from "./media-tools-setup.tsx";
import { Spinner } from "./spinner.tsx";
import { TagsField } from "./tags-field.tsx";
import { Button } from "./ui/button.tsx";
import { DialogFooter, DialogHeader } from "./ui/dialog.tsx";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group.tsx";
import { Switch } from "./ui/switch.tsx";

type ApplicationSource = { kind: "application" } & CaptureApplication;
type Source = Exclude<CaptureSource, { kind: "application" }> | ApplicationSource;

const system: Source = { kind: "system" };
const microphoneOnly: Source = { kind: "microphone" };
const sourceKey = (source: CaptureSource) =>
  source.kind === "application" ? `application:${source.id}` : source.kind;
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

const sourceIcons = {
  system: ComputerIcon,
  microphone: Mic01Icon,
  application: DashboardSquare01Icon,
};

function SourceIcon({ source }: { source: Source }) {
  if (source.kind === "application" && source.icon)
    return <img src={source.icon} alt={""} className="size-5 shrink-0" />;
  return (
    <HugeiconsIcon
      icon={sourceIcons[source.kind]}
      aria-hidden="true"
      className="size-5 shrink-0 text-muted-foreground"
    />
  );
}

function SourceRow({
  source,
  label,
  description,
}: {
  source: Source;
  label: string;
  description?: string;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className="flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-subtle has-data-checked:bg-tint"
    >
      <RadioGroupItem id={id} value={sourceKey(source)} />
      <SourceIcon source={source} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{label}</span>
        {description ? (
          <span className="block truncate text-xs text-muted-foreground">{description}</span>
        ) : null}
      </span>
    </label>
  );
}

export function useBeginCapture() {
  const { t, i18n } = useTranslation("library");
  const start = useStartCapture();
  const begin = (choices: CaptureChoices, onStarted?: () => void) => {
    const { source, microphone, transcribe, tagIds } = choices;
    const name =
      (source.kind === "application" && sourceName(source.name)) ||
      t(source.kind === "microphone" ? "capture.microphone" : "capture.system");
    const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date());
    start.mutate(
      {
        source,
        microphone:
          source.kind === "microphone" || microphone.on
            ? { id: microphone.device?.id ?? null }
            : null,
        title: fileSafe(t("capture.fileTitle", { source: name, date })),
        transcribe,
        tagIds,
      },
      {
        onSuccess: () => {
          rememberChoices(choices);
          onStarted?.();
        },
      },
    );
  };
  return { start, begin };
}

export function CaptureSetup({
  capture: { start, begin },
  systemPausesPlayback,
  title,
  cancel,
  onStarted,
  onClose,
  inWindow = false,
  focusSource = false,
  tagsFailed = false,
}: {
  capture: ReturnType<typeof useBeginCapture>;
  systemPausesPlayback: boolean;
  title: ReactNode;
  cancel: ReactNode;
  onStarted?: () => void;
  onClose: () => void;
  inWindow?: boolean;
  focusSource?: boolean;
  tagsFailed?: boolean;
}) {
  const { t } = useTranslation("library");
  const [remembered] = useState(rememberedChoices);
  const [picked, setPicked] = useState<Source | undefined>(
    remembered.source.kind === "application" ? undefined : remembered.source,
  );
  const [transcribe, setTranscribe] = useState(remembered.transcribe);
  const [tagIds, setTagIds] = useState<readonly string[]>(remembered.tagIds);
  const tools = useQuery(mediaToolsOptions);
  const toolsMissing =
    tools.isSuccess &&
    (transcribe
      ? tools.data.ffmpeg.state !== "ready" || tools.data.ffprobe.state !== "ready"
      : !tools.data.usableSeparately);
  const sources = useQuery(captureSourcesOptions);
  const tags = useQuery(tagsOptions);
  const existingTagIds = tagIds.filter((id) => tags.data?.some((tag) => tag.id === id));
  const sourceList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusSource || !sources.isFetchedAfterMount) return undefined;
    const frame = requestAnimationFrame(() =>
      sourceList.current?.querySelector<HTMLElement>('[role="radio"][data-checked]')?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [focusSource, sources.isFetchedAfterMount]);
  const playing = (sources.data ?? []).map((application): ApplicationSource => ({
    kind: "application",
    ...application,
  }));
  const findPlaying = (source: CaptureSource | undefined) =>
    source && playing.find((each) => sourceKey(each) === sourceKey(source));
  if (picked === undefined && sources.isSuccess && sources.isFetchedAfterMount)
    setPicked(findPlaying(remembered.source) ?? system);
  const chosen = findPlaying(picked) ?? picked ?? system;
  const applications =
    chosen.kind === "application" && !findPlaying(chosen) ? [...playing, chosen] : playing;
  const microphone = useMicrophoneChoice({
    remembered: remembered.microphone,
    only: chosen.kind === "microphone",
    starting: start.isPending,
  });
  const waitingForSource = picked === undefined && !sources.isFetchedAfterMount;
  const ready =
    !waitingForSource &&
    microphone.ready &&
    tags.isSuccess &&
    !start.isPending &&
    !tools.isPending &&
    !toolsMissing;
  const startCapture = () => {
    if (!ready) return;
    const source: CaptureSource =
      chosen.kind === "application"
        ? { kind: chosen.kind, id: chosen.id, name: chosen.name }
        : chosen;
    begin({ source, microphone: microphone.choice, transcribe, tagIds: existingTagIds }, onStarted);
  };
  const pickSource = (key: string) => {
    const next = [system, microphoneOnly, ...applications].find((each) => sourceKey(each) === key);
    setPicked(next);
    if (next?.kind === "microphone") microphone.preview();
  };

  return (
    <>
      <DialogHeader>
        {title}
        <p className="text-[13px] text-muted-foreground">{t("capture.description")}</p>
      </DialogHeader>
      <div className="px-5 pt-3.5">
        <RadioGroup
          ref={sourceList}
          aria-label={t("capture.source")}
          value={sourceKey(chosen)}
          disabled={start.isPending}
          onValueChange={pickSource}
          onKeyDownCapture={(event) => {
            if (!inWindow || event.key !== "Enter") return;
            event.preventDefault();
            startCapture();
          }}
          className="-mx-3 max-h-72 w-auto grid-cols-1 gap-0.5 overflow-y-auto"
        >
          <SourceRow
            source={system}
            label={t("capture.system")}
            description={
              systemPausesPlayback || microphone.choice.on
                ? t("capture.systemDescriptionPaused")
                : t("capture.systemDescription")
            }
          />
          <SourceRow
            source={microphoneOnly}
            label={t("capture.microphoneOnly")}
            description={t("capture.microphoneOnlyDescription")}
          />
          <p className="px-3 pt-2.5 pb-1 text-xs text-muted-foreground">
            {t("capture.playingNow")}
          </p>
          {applications.map((application) => (
            <SourceRow key={application.id} source={application} label={application.name} />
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
        <div
          className={cn(
            "mt-4 grid items-center gap-x-4",
            inWindow
              ? "grid-cols-[auto_1fr] gap-y-3"
              : "grid-cols-1 gap-y-1.5 sm:grid-cols-[auto_1fr] sm:gap-y-3",
          )}
        >
          <MicrophoneField
            microphone={microphone}
            only={chosen.kind === "microphone"}
            disabled={start.isPending}
          />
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
        {toolsMissing ? <MediaToolsSetup mode="panel" className="mt-5" onClose={onClose} /> : null}
        {start.error ? (
          <p role="alert" className="mt-3 text-[13px]/5 wrap-anywhere text-destructive">
            {start.error.message}
          </p>
        ) : tags.isError ? (
          <div className="mt-3 flex items-center gap-3">
            <p role="alert" className="min-w-0 flex-1 text-[13px]/5 text-destructive">
              {tagsFailed ? t("capture.tagsFailed") : t("capture.tagsLoadFailed")}
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={tags.isFetching}
              onClick={() => void tags.refetch()}
            >
              {t("tryAgain")}
            </Button>
          </div>
        ) : null}
      </div>
      <DialogFooter className={cn(inWindow && "flex-row items-center justify-end")}>
        {cancel}
        <Button aria-busy={start.isPending} disabled={!ready} onClick={startCapture}>
          {start.isPending ? (
            <Spinner />
          ) : (
            <HugeiconsIcon icon={AudioWave01Icon} data-icon="inline-start" aria-hidden="true" />
          )}
          {t("capture.start")}
        </Button>
      </DialogFooter>
    </>
  );
}

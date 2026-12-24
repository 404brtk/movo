import { useTranslation } from "react-i18next";
import { type ReactNode, useCallback } from "react";
import { MicOff01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  type CaptureStatus,
  captureStatusOptions,
  type RecordingStatus,
  useCaptureStatus,
  useDiscardCapture,
  useMuteMicrophone,
  useRetryCapture,
  useSavedCaptures,
  useStopCapture,
} from "../lib/desktop-capture.ts";
import { requestError } from "../lib/errors.ts";
import { isMac } from "../lib/platform.ts";
import { toastManager } from "../lib/toasts.ts";
import { cn } from "../lib/utils.ts";
import { activityButton, activityStatus, failedActivityButton } from "./activity-slot.ts";
import { MuteMicrophone, RecordingDot, useRecording } from "./capture-recording.tsx";
import { LevelMeter } from "./level-meter.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover.tsx";

function useSavedToast() {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  return useCallback(
    (item: { id: string; title: string }) =>
      toastManager.add({
        title: t("capture.saved", { title: item.title }),
        actionProps: {
          children: t("capture.open"),
          onClick: () => void navigate({ to: "/media/$mediaId", params: { mediaId: item.id } }),
        },
      }),
    [t, navigate],
  );
}

function CaptureActions({
  save,
  saveLabel,
  heading,
  failure,
}: {
  save: ReturnType<typeof useStopCapture> | null;
  saveLabel: string;
  heading?: ReactNode;
  failure?: string;
}) {
  const { t } = useTranslation("common");
  const discard = useDiscardCapture();
  const busy = save?.isPending === true || discard.isPending;
  const error = save?.error?.message ?? discard.error?.message ?? failure;
  const alert = error ? (
    <p
      role="alert"
      className={cn("text-[13px]/5 wrap-anywhere text-destructive", heading && "mt-1")}
    >
      {error}
    </p>
  ) : null;
  return (
    <>
      {heading ? (
        <div className="min-w-0">
          {heading}
          {alert}
        </div>
      ) : (
        alert
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => discard.mutate()}>
          {t("capture.discard")}
        </Button>
        {save ? (
          <Button aria-busy={save.isPending} disabled={busy} onClick={() => save.mutate()}>
            {save.isPending ? <Spinner /> : null}
            {saveLabel}
          </Button>
        ) : null}
      </div>
    </>
  );
}

function Recording({ status }: { status: RecordingStatus }) {
  const { t } = useTranslation("common");
  const recording = useRecording(status);
  const { source, elapsed, silent, disconnected } = recording;
  const muted = status.microphone?.muted === true;
  const mute = useMuteMicrophone();
  const stop = useStopCapture();
  const problem = disconnected
    ? t("capture.microphoneDisconnected")
    : silent
      ? t("capture.silent")
      : null;
  return (
    <Popover>
      <PopoverTrigger className={cn(activityButton, "text-foreground")}>
        <RecordingDot warns={problem !== null} />
        <span>
          <span className="max-lg:sr-only">{t("capture.capturing")} · </span>
          {elapsed}
          {problem ? <span className="text-warning max-lg:sr-only"> · {problem}</span> : null}
        </span>
        {muted || disconnected ? (
          <HugeiconsIcon
            icon={MicOff01Icon}
            aria-hidden="true"
            className={cn(disconnected && "text-warning")}
          />
        ) : null}
        {muted ? <span className="sr-only">{t("capture.microphoneMuted")}</span> : null}
      </PopoverTrigger>
      <output className="sr-only">{problem}</output>
      <PopoverContent align="end" className="w-80">
        <div className="min-w-0">
          <p className="text-[11.5px] font-medium text-muted-foreground">{t("capture.title")}</p>
          <p className="truncate font-medium">{source}</p>
          <p className="text-xs text-muted-foreground tabular-nums">{elapsed}</p>
        </div>
        <RecordingLevels status={status} recording={recording} mute={mute} />
        <RecordingHints status={status} recording={recording} />
        {mute.error ? (
          <p role="alert" className="text-[13px]/5 wrap-anywhere text-destructive">
            {mute.error.message}
          </p>
        ) : null}
        <CaptureActions save={stop} saveLabel={t("capture.stop")} />
      </PopoverContent>
    </Popover>
  );
}

type RecordingView = { status: RecordingStatus; recording: ReturnType<typeof useRecording> };

function RecordingLevels({
  status: { microphone },
  recording: { computerLevel, microphoneLevel },
  mute,
}: RecordingView & { mute: ReturnType<typeof useMuteMicrophone> }) {
  const { t } = useTranslation("common");
  const computer =
    computerLevel === null ? null : (
      <LevelMeter label={t("capture.computerLevel")} level={computerLevel} />
    );
  if (!microphone) return computer;
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
      {computer ? (
        <>
          <span>{t("capture.computer")}</span>
          {computer}
          <span className="col-start-1">{t("capture.microphone")}</span>
        </>
      ) : null}
      <LevelMeter
        label={t("capture.microphoneLevel")}
        level={microphoneLevel}
        className={cn(!computer && "col-span-2")}
      />
      <MuteMicrophone muted={microphone.muted} mute={mute} size="icon-sm" />
    </div>
  );
}

function RecordingHints({
  status,
  recording: { computerSilent, microphoneSilent, disconnected },
}: RecordingView) {
  const { t } = useTranslation("common");
  const computerHint =
    (status.source ? t("capture.noSound", { source: status.source }) : t("capture.noSoundSystem")) +
    (isMac ? ` ${t("capture.macPermission")}` : "");
  const hints = [
    ...(computerSilent ? [computerHint] : []),
    ...(microphoneSilent ? [t("capture.noSoundMicrophone")] : []),
    ...(disconnected ? [t("capture.microphoneDisconnectedHint")] : []),
  ];
  return hints.map((hint) => (
    <p key={hint} className="text-xs/[17px] text-muted-foreground">
      {hint}
    </p>
  ));
}

function Failed({ status }: { status: Extract<CaptureStatus, { state: "failed" }> }) {
  const { t } = useTranslation("common");
  const retry = useRetryCapture();
  return (
    <Popover>
      <PopoverTrigger className={failedActivityButton}>{t("capture.failed")}</PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <CaptureActions
          save={status.retryable ? retry : null}
          saveLabel={t("capture.retry")}
          heading={<p className="truncate font-medium">{status.title}</p>}
          failure={requestError(status.error.error, status.error.code, status.error.parameters)}
        />
      </PopoverContent>
    </Popover>
  );
}

function StatusUnknown() {
  const { t } = useTranslation("common");
  const status = useQuery(captureStatusOptions);
  return (
    <Popover>
      <PopoverTrigger className={failedActivityButton}>{t("capture.statusUnknown")}</PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <p role="alert" className="text-[13px]/5 text-destructive">
          {t("capture.statusFailed")}
        </p>
        <div className="flex justify-end">
          <Button
            aria-busy={status.isFetching}
            disabled={status.isFetching}
            onClick={() => void status.refetch()}
          >
            {status.isFetching ? <Spinner /> : null}
            {t("capture.tryAgain")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function CaptureActivity() {
  const { t } = useTranslation("common");
  useSavedCaptures(useSavedToast());
  const status = useCaptureStatus();
  const failed = useQuery(captureStatusOptions).isError;
  if (!status) return failed ? <StatusUnknown /> : null;
  switch (status.state) {
    case "idle":
      return null;
    case "recording":
      return <Recording status={status} />;
    case "failed":
      return <Failed status={status} />;
    default:
      return (
        <output className={cn(activityStatus, "text-muted-foreground")}>
          <Spinner />
          {status.state === "starting" ? t("capture.starting") : t("capture.saving")}
        </output>
      );
  }
}

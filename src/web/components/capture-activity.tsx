import { Meter } from "@base-ui/react/meter";
import { useTranslation } from "react-i18next";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  type CaptureStatus,
  captureStatusOptions,
  useCaptureLevel,
  useCaptureStatus,
  useDiscardCapture,
  useRetryCapture,
  useSavedCaptures,
  useStopCapture,
} from "../lib/desktop-capture.ts";
import { requestError } from "../lib/errors.ts";
import { formatDuration } from "../lib/format.ts";
import { isMac } from "../lib/platform.ts";
import { toastManager } from "../lib/toasts.ts";
import { cn } from "../lib/utils.ts";
import { activityButton, activityStatus, failedActivityButton } from "./activity-slot.ts";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover.tsx";

const silenceHintMs = 5000;

function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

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

export function useRecording(status: Extract<CaptureStatus, { state: "recording" }>) {
  const { t } = useTranslation("common");
  const now = useNow();
  const { level, quietSince, history } = useCaptureLevel();
  return {
    level,
    history,
    elapsed: formatDuration(Math.max(0, (now - status.startedAt) / 1000)),
    source: status.source ?? t("capture.system"),
    silent: quietSince !== null && now - quietSince >= silenceHintMs,
  };
}

function Recording({ status }: { status: Extract<CaptureStatus, { state: "recording" }> }) {
  const { t } = useTranslation("common");
  const { level, elapsed, source, silent } = useRecording(status);
  const stop = useStopCapture();
  return (
    <Popover>
      <PopoverTrigger className={cn(activityButton, "text-foreground")}>
        <span
          aria-hidden="true"
          className={cn(
            "size-2 rounded-full",
            silent ? "bg-warning" : "bg-destructive motion-safe:animate-pulse",
          )}
        />
        <span>
          {t("capture.capturing")} · {elapsed}
          {silent ? <span className="text-warning"> · {t("capture.silent")}</span> : null}
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <div className="min-w-0">
          <p className="text-[11.5px] font-medium text-muted-foreground">{t("capture.title")}</p>
          <p className="truncate font-medium">{source}</p>
          <p className="text-xs text-muted-foreground tabular-nums">{elapsed}</p>
        </div>
        <Meter.Root value={Math.min(level, 1) * 100} aria-label={t("capture.level")}>
          <Meter.Track className="block h-1.5 overflow-hidden rounded-[3px] bg-muted shadow-[inset_0_1px_1px_oklch(0.2_0.01_262/0.08)]">
            <Meter.Indicator className="block h-full rounded-[3px] bg-linear-to-b from-primary-from to-primary-to transition-[width] duration-100 ease-out motion-reduce:transition-none" />
          </Meter.Track>
        </Meter.Root>
        {silent ? (
          <p className="text-xs/[17px] text-muted-foreground">
            {status.source
              ? t("capture.noSound", { source: status.source })
              : t("capture.noSoundSystem")}
            {isMac ? ` ${t("capture.macPermission")}` : ""}
          </p>
        ) : null}
        <CaptureActions save={stop} saveLabel={t("capture.stop")} />
      </PopoverContent>
    </Popover>
  );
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

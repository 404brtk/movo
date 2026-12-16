import { Meter } from "@base-ui/react/meter";
import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  type CaptureStatus,
  useCaptureLevel,
  useCaptureStatus,
  useDiscardCapture,
  useRetryCapture,
  useStopCapture,
} from "../lib/desktop-capture.ts";
import { requestError } from "../lib/errors.ts";
import { formatDuration } from "../lib/format.ts";
import { isMac } from "../lib/platform.ts";
import { toastManager } from "../lib/toasts.ts";
import { cn } from "../lib/utils.ts";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover.tsx";

const slotClassName =
  "inline-flex items-center gap-2 rounded-sm text-xs tabular-nums focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";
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
  return (item: { id: string; title: string }) =>
    toastManager.add({
      title: t("capture.saved", { title: item.title }),
      actionProps: {
        children: t("capture.open"),
        onClick: () => void navigate({ to: "/media/$mediaId", params: { mediaId: item.id } }),
      },
    });
}

function Recording({ status }: { status: Extract<CaptureStatus, { state: "recording" }> }) {
  const { t } = useTranslation("common");
  const now = useNow();
  const { level, quietSince } = useCaptureLevel();
  const stop = useStopCapture();
  const discard = useDiscardCapture();
  const showSaved = useSavedToast();
  const elapsed = formatDuration(Math.max(0, (now - status.startedAt) / 1000));
  const source = status.source ?? t("capture.system");
  const busy = stop.isPending || discard.isPending;
  const error = stop.error ?? discard.error;
  return (
    <Popover>
      <PopoverTrigger className={cn(slotClassName, "text-foreground")}>
        <span
          aria-hidden="true"
          className="size-2 rounded-full bg-destructive motion-safe:animate-pulse"
        />
        {t("capture.capturing")} · {elapsed}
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
        {quietSince !== null && now - quietSince >= silenceHintMs ? (
          <p className="text-xs/[17px] text-muted-foreground">
            {status.source
              ? t("capture.noSound", { source: status.source })
              : t("capture.noSoundSystem")}
            {isMac ? ` ${t("capture.macPermission")}` : ""}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-[13px]/5 wrap-anywhere text-destructive">
            {error.message}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => discard.mutate()}>
            {t("capture.discard")}
          </Button>
          <Button
            aria-busy={stop.isPending}
            disabled={busy}
            onClick={() => stop.mutate(undefined, { onSuccess: showSaved })}
          >
            {stop.isPending ? <Spinner /> : null}
            {t("capture.stop")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Failed({ status }: { status: Extract<CaptureStatus, { state: "failed" }> }) {
  const { t } = useTranslation("common");
  const retry = useRetryCapture();
  const discard = useDiscardCapture();
  const showSaved = useSavedToast();
  const busy = retry.isPending || discard.isPending;
  const error = retry.error ?? discard.error;
  return (
    <Popover>
      <PopoverTrigger className={cn(slotClassName, "text-destructive hover:underline")}>
        {t("capture.failed")}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <div className="min-w-0">
          <p className="truncate font-medium">{status.title}</p>
          <p role="alert" className="mt-1 text-[13px]/5 wrap-anywhere text-destructive">
            {error?.message ??
              requestError(status.error.error, status.error.code, status.error.parameters)}
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => discard.mutate()}>
            {t("capture.discard")}
          </Button>
          {status.retryable ? (
            <Button
              aria-busy={retry.isPending}
              disabled={busy}
              onClick={() => retry.mutate(undefined, { onSuccess: showSaved })}
            >
              {retry.isPending ? <Spinner /> : null}
              {t("capture.retry")}
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function CaptureActivity() {
  const { t } = useTranslation("common");
  const status = useCaptureStatus();
  if (!status) return null;
  switch (status.state) {
    case "idle":
      return null;
    case "recording":
      return <Recording status={status} />;
    case "failed":
      return <Failed status={status} />;
    default:
      return (
        <output className={cn(slotClassName, "text-muted-foreground")}>
          <Spinner />
          {status.state === "starting" ? t("capture.starting") : t("capture.saving")}
        </output>
      );
  }
}

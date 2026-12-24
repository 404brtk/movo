import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { Cancel01Icon, StopIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { Schema } from "effect";
import { InterfaceLanguage } from "../../shared/contracts/languages.ts";
import { tagsOptions } from "../lib/api.ts";
import {
  captureSupportOptions,
  closeCapturePanel,
  fitCapturePicker,
  openCapturePicker,
  type RecordingStatus,
  readyCapturePanel,
  rememberedChoices,
  useCaptureStatus,
  useMuteMicrophone,
  useStopCapture,
} from "../lib/desktop-capture.ts";
import { cn } from "../lib/utils.ts";
import { MuteMicrophone, RecordingDot, useRecording } from "./capture-recording.tsx";
import { CaptureSetup, useBeginCapture } from "./capture-setup.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";

const close = () => void closeCapturePanel();

const pillFrame = "flex h-dvh items-center gap-3 bg-popover pr-2.5 pl-3.5 select-none";

function LevelHistory({ history, silent }: { history: readonly number[]; silent: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-tauri-drag-region=""
      className="ml-auto flex h-6 max-w-[118px] min-w-10 flex-1 items-center justify-end gap-0.5 overflow-hidden mask-l-from-60% mask-l-to-100%"
    >
      {history.map((level, index) => (
        <span
          key={index}
          data-tauri-drag-region=""
          className={cn(
            "h-full w-0.5 shrink-0 rounded-full",
            silent ? "bg-border-strong" : "bg-linear-to-b from-primary-from to-primary-to",
          )}
          style={{ scale: `1 ${Math.max(0.1, Math.min(1, Math.sqrt(level)))}` }}
        />
      ))}
    </span>
  );
}

function RecordingPill({ status }: { status: RecordingStatus }) {
  const { t } = useTranslation("common");
  const { history, elapsed, source, silent, disconnected } = useRecording(status);
  const mute = useMuteMicrophone();
  const stop = useStopCapture();
  return (
    <div data-tauri-drag-region="" className={pillFrame}>
      <RecordingDot warns={silent || disconnected} />
      <div data-tauri-drag-region="" className="min-w-0 leading-tight">
        <p
          data-tauri-drag-region=""
          className="text-[13.5px] font-semibold tracking-[-0.01em] tabular-nums"
        >
          {elapsed}
        </p>
        <p data-tauri-drag-region="" className="flex text-xs text-muted-foreground">
          {disconnected ? (
            <span className="truncate text-warning">{t("capture.microphoneDisconnected")}</span>
          ) : (
            <span className="truncate">{source}</span>
          )}
          {silent && !disconnected ? (
            <span className="shrink-0 pl-1 text-warning">· {t("capture.silent")}</span>
          ) : null}
        </p>
      </div>
      <LevelHistory history={history} silent={silent} />
      {status.microphone ? (
        <MuteMicrophone muted={status.microphone.muted} mute={mute} size="icon" />
      ) : null}
      <Button
        size="icon"
        title={t("capture.stop")}
        aria-busy={stop.isPending}
        disabled={stop.isPending}
        onClick={() => stop.mutate()}
      >
        {stop.isPending ? <Spinner /> : <HugeiconsIcon icon={StopIcon} aria-hidden="true" />}
        <span className="sr-only">{t("capture.stop")}</span>
      </Button>
    </div>
  );
}

function SavingPill() {
  const { t } = useTranslation("common");
  return (
    <output data-tauri-drag-region="" className={cn(pillFrame, "text-muted-foreground")}>
      <Spinner />
      {t("capture.saving")}
    </output>
  );
}

function Picker({
  openCount,
  tagsFailed,
  capture,
}: {
  openCount: number;
  tagsFailed: boolean;
  capture: ReturnType<typeof useBeginCapture>;
}) {
  const { t } = useTranslation("library");
  const support = useQuery(captureSupportOptions);
  const starting = capture.start.isPending;
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !starting) close();
    };
    addEventListener("keydown", closeOnEscape);
    return () => removeEventListener("keydown", closeOnEscape);
  }, [starting]);
  const fitWindow = useCallback((content: HTMLDivElement | null) => {
    if (!content) return undefined;
    const observer = new ResizeObserver(() => {
      void fitCapturePicker(content.getBoundingClientRect().height).catch(reportError);
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);
  const unavailable = support.data?.unavailable;
  return (
    <div
      ref={fitWindow}
      className="relative grid grid-cols-1 bg-popover text-[13px] text-popover-foreground"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        className="absolute top-4 right-4"
        disabled={capture.start.isPending}
        onClick={close}
      >
        <HugeiconsIcon icon={Cancel01Icon} />
        <span className="sr-only">{t("close", { ns: "common" })}</span>
      </Button>
      {support.data && !unavailable ? (
        <CaptureSetup
          key={openCount}
          focusSource={openCount > 0}
          tagsFailed={tagsFailed}
          capture={capture}
          systemPausesPlayback={support.data.systemPausesPlayback}
          title={
            <h1
              data-tauri-drag-region=""
              className="font-heading text-[15px]/[22px] font-semibold tracking-[-0.01em]"
            >
              {t("capture.title")}
            </h1>
          }
          cancel={
            <Button variant="ghost" disabled={capture.start.isPending} onClick={close}>
              {t("cancel")}
            </Button>
          }
          onClose={close}
          inWindow
        />
      ) : (
        <div data-tauri-drag-region="" className="flex h-48 items-center px-8 text-center">
          <p role="alert" className="w-full text-[13px]/5 text-muted-foreground">
            {unavailable
              ? t(`capture.unavailable.${unavailable}`)
              : support.isError
                ? t("capture.supportFailed")
                : null}
          </p>
        </div>
      )}
    </div>
  );
}

export function CapturePanel() {
  const { i18n } = useTranslation();
  const status = useCaptureStatus();
  const client = useQueryClient();
  const capture = useBeginCapture();
  const [tagsFailed, setTagsFailed] = useState(false);
  const [openCount, setOpenCount] = useState(0);
  const captureSystem = useEffectEvent(async () => {
    const { microphone, transcribe, tagIds } = rememberedChoices();
    const tags = await client.fetchQuery(tagsOptions);
    capture.begin({
      source: { kind: "system" },
      microphone,
      transcribe,
      tagIds: tagIds.filter((id) => tags.some((tag) => tag.id === id)),
    });
  });
  const startingSystem = useRef(false);
  const openPicker = useEffectEvent((system: boolean) => {
    if (startingSystem.current || capture.start.isPending) return;
    capture.start.reset();
    setTagsFailed(false);
    const showFreshPicker = () => setOpenCount((count) => count + 1);
    if (!system) {
      showFreshPicker();
      return;
    }
    startingSystem.current = true;
    void captureSystem()
      .catch(() => {
        setTagsFailed(true);
        void openCapturePicker().catch(reportError);
      })
      .finally(() => {
        startingSystem.current = false;
        showFreshPicker();
      });
  });
  useEffect(() => {
    if (capture.start.isError) void openCapturePicker();
  }, [capture.start.isError]);
  useEffect(() => {
    const listener = listen("desktop-language", ({ payload }) => {
      void i18n
        .changeLanguage(Schema.decodeUnknownSync(InterfaceLanguage)(payload))
        .catch(reportError);
    });
    void listener.catch(reportError);
    return () => {
      void listener.then((unlisten) => unlisten()).catch(reportError);
    };
  }, [i18n]);
  useEffect(() => {
    const listener = listen("capture-shortcut", ({ payload }) =>
      openPicker(Schema.decodeUnknownSync(Schema.Boolean)(payload)),
    );
    void listener.then(readyCapturePanel).catch(reportError);
    return () => {
      void listener.then((unlisten) => unlisten()).catch(reportError);
    };
  }, []);
  if (status?.state === "recording") return <RecordingPill status={status} />;
  if (status?.state === "saving") return <SavingPill />;
  return <Picker openCount={openCount} tagsFailed={tagsFailed} capture={capture} />;
}

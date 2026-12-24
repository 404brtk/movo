import { useTranslation } from "react-i18next";
import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  captureMicrophonesOptions,
  type MicrophoneChoice,
  useMicrophonePreview,
} from "../lib/desktop-capture.ts";
import { cn } from "../lib/utils.ts";
import { LevelMeter } from "./level-meter.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select.tsx";
import { Switch } from "./ui/switch.tsx";

export function useMicrophoneChoice({
  remembered,
  only,
  starting,
}: {
  remembered: MicrophoneChoice;
  only: boolean;
  starting: boolean;
}) {
  const [{ on, device: picked }, setChoice] = useState(remembered);
  const [previewing, setPreviewing] = useState(false);
  const list = useQuery(captureMicrophonesOptions);
  const devices = list.data ?? [];
  const connected = devices.find(({ id }) => id === picked?.id);
  const device = connected ?? picked;
  const used = on || only;
  const missing = list.data !== undefined && (picked ? !connected : devices.length === 0);
  if (previewing && (!used || missing || starting)) setPreviewing(false);
  const preview = useMicrophonePreview(previewing, picked?.id ?? null);
  useEffect(() => {
    const stopWhenHidden = () => {
      if (document.hidden) setPreviewing(false);
    };
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => document.removeEventListener("visibilitychange", stopWhenHidden);
  }, []);
  return {
    choice: { on, device },
    devices,
    missing,
    used,
    listFailed: list.isError,
    ready: !used || (!missing && !list.isPending),
    level: previewing && !preview.error ? preview.level : null,
    previewError: preview.error,
    preview: () => setPreviewing(true),
    turn: (next: boolean) => {
      setChoice({ on: next, device });
      setPreviewing(next);
    },
    pick: (id: string | null) => {
      setChoice({ on, device: [...devices, device].find((each) => each?.id === id) ?? null });
      setPreviewing(true);
    },
  };
}

export function MicrophoneField({
  microphone,
  only,
  disabled,
}: {
  microphone: ReturnType<typeof useMicrophoneChoice>;
  only: boolean;
  disabled: boolean;
}) {
  const { t } = useTranslation("library");
  const labelId = useId();
  const noteId = useId();
  const { choice, devices, missing, used } = microphone;
  const unlisted = missing ? choice.device : null;
  const problem = used
    ? (microphone.previewError?.message ??
      (unlisted
        ? t("capture.microphoneConnect")
        : missing
          ? t("capture.microphoneNone")
          : microphone.listFailed
            ? t("capture.microphonesFailed")
            : null))
    : null;
  const hint = only
    ? t("capture.microphoneOnlyPaused")
    : choice.on
      ? t("capture.microphoneHeadphones")
      : t("capture.microphoneOff");
  return (
    <>
      <span id={labelId} className="text-[12.5px] font-medium text-muted-foreground">
        {t("capture.microphone")}
      </span>
      <div className="flex min-w-0 items-center gap-2.5">
        {only ? null : (
          <Switch
            aria-labelledby={labelId}
            aria-describedby={noteId}
            checked={choice.on}
            disabled={disabled}
            onCheckedChange={microphone.turn}
          />
        )}
        <Select
          value={choice.device?.id ?? null}
          disabled={disabled || !used}
          onValueChange={microphone.pick}
        >
          <SelectTrigger
            className="min-w-0 flex-1"
            aria-labelledby={labelId}
            aria-describedby={noteId}
          >
            <SelectValue className="data-placeholder:text-foreground">
              {choice.device?.name ?? t("capture.microphoneDefault")}
            </SelectValue>
            {unlisted ? (
              <span className="shrink-0 text-xs text-muted-foreground">
                {t("capture.microphoneMissing")}
              </span>
            ) : null}
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={null}>{t("capture.microphoneDefault")}</SelectItem>
            {devices.map(({ id, name }) => (
              <SelectItem key={id} value={id} title={name}>
                {name}
              </SelectItem>
            ))}
            {unlisted ? (
              <SelectItem value={unlisted.id}>
                {unlisted.name}
                <span className="text-muted-foreground"> · {t("capture.microphoneMissing")}</span>
              </SelectItem>
            ) : null}
          </SelectContent>
        </Select>
      </div>
      <div className="col-end-[-1] -mt-1 flex items-center gap-3">
        <p
          id={noteId}
          role={problem ? "alert" : undefined}
          className={cn(
            "min-w-0 text-xs/[18px] text-pretty wrap-anywhere",
            problem ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {problem ?? hint}
        </p>
        {microphone.level === null ? null : (
          <LevelMeter
            label={t("capture.microphoneLevel")}
            level={microphone.level}
            className="ml-auto max-w-32 min-w-14 flex-1"
          />
        )}
      </div>
    </>
  );
}

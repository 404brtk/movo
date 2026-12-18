import { useTranslation } from "react-i18next";
import { useEffect, useId, useState } from "react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  type CaptureShortcut,
  captureShortcutOptions,
  usePauseCaptureShortcut,
  useSaveCaptureShortcut,
} from "../lib/desktop-capture.ts";
import { platform } from "../lib/platform.ts";
import { modifierLabel, shortcutKeys, shortcutLabels } from "../lib/shortcut-keys.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "./ui/button.tsx";
import { Shortcut } from "./ui/shortcut.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select.tsx";

function ShortcutRecorder({
  shortcut,
  save,
  describedBy,
  recording,
  onRecording,
}: {
  shortcut: CaptureShortcut;
  save: ReturnType<typeof useSaveCaptureShortcut>;
  describedBy: string;
  recording: boolean;
  onRecording: (recording: boolean) => void;
}) {
  const { t } = useTranslation("settings");
  const labels = shortcut.keys ? shortcutLabels(shortcut.keys, platform) : [];
  return (
    <div className="relative w-56 max-w-full">
      <button
        type="button"
        aria-describedby={describedBy}
        aria-label={
          shortcut.keys && !recording
            ? t("captureShortcutChange", { keys: labels.join(" ") })
            : undefined
        }
        aria-busy={save.isPending}
        disabled={save.isPending}
        className={cn(
          "flex h-9 w-full items-center rounded-[9px] border border-input bg-background pr-9 pl-2.5 text-left text-[13px] shadow-field transition-[border-color,box-shadow] outline-none hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 disabled:opacity-45",
          recording && "border-ring ring-3 ring-ring/20 hover:border-ring",
        )}
        onClick={() => onRecording(!recording)}
        onBlur={() => onRecording(false)}
        onKeyDown={(event) => {
          if (!recording || event.key === "Tab") return;
          event.preventDefault();
          if (event.key === "Escape") return onRecording(false);
          const keys = shortcutKeys(event, platform);
          if (!keys) return;
          onRecording(false);
          save.mutate({ keys, capturesSystem: shortcut.capturesSystem });
        }}
      >
        {recording ? (
          <span className="text-primary-strong">
            {t("captureShortcutPress")}
            <span
              aria-hidden="true"
              className="ml-0.5 inline-block h-[15px] w-[1.5px] translate-y-[3px] bg-primary motion-safe:animate-caret"
            />
          </span>
        ) : shortcut.keys ? (
          <Shortcut keys={shortcut.keys} size="md" />
        ) : (
          <span className="text-muted-foreground">{t("captureShortcutSet")}</span>
        )}
      </button>
      {shortcut.keys && !recording ? (
        <Button
          variant="ghost"
          size="icon-sm"
          className="absolute top-1/2 right-1.5 size-6 -translate-y-1/2"
          disabled={save.isPending}
          onClick={() => save.mutate({ keys: null, capturesSystem: shortcut.capturesSystem })}
        >
          <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
          <span className="sr-only">{t("captureShortcutClear")}</span>
        </Button>
      ) : null}
    </div>
  );
}

function CommandToCopy({ command }: { command: string }) {
  const { t } = useTranslation("settings");
  const copy = useMutation({ mutationFn: () => navigator.clipboard.writeText(command) });
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1 font-mono text-xs wrap-anywhere select-all">
        {command}
      </code>
      <Button variant="outline" size="sm" onClick={() => copy.mutate()}>
        {copy.isSuccess ? t("captureShortcutCopied") : t("captureShortcutCopy")}
      </Button>
      {copy.isError ? (
        <p role="alert" className="basis-full text-xs text-destructive">
          {t("captureShortcutCopyFailed")}
        </p>
      ) : null}
    </div>
  );
}

export function CaptureShortcutSettings() {
  const { t } = useTranslation("settings");
  const shortcutId = useId();
  const actionId = useId();
  const [recording, setRecording] = useState(false);
  const settings = useQuery(captureShortcutOptions);
  const save = useSaveCaptureShortcut();
  const { mutate: pause, error: pauseError } = usePauseCaptureShortcut();
  useEffect(() => {
    if (!recording) return undefined;
    let failed = false;
    pause(true, {
      onError: () => {
        failed = true;
        setRecording(false);
      },
    });
    return () => {
      if (!failed) pause(false);
    };
  }, [recording, pause]);
  if (settings.isError) return <p role="alert">{t("captureShortcutLoadError")}</p>;
  if (settings.isPending) return null;
  const shortcut = settings.data;
  const action = shortcut.capturesSystem ? "system" : "choose";
  const actions = {
    choose: t("shortcutAction.choose"),
    system: t("shortcutAction.system"),
  };
  const superKey = modifierLabel("Super", platform);
  const problem =
    pauseError?.message ??
    save.error?.message ??
    (shortcut.availability === "taken" && shortcut.keys ? t("captureShortcutTaken") : null);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3.5 py-3">
        <div className="min-w-52 flex-1">
          <span id={shortcutId} className="text-[13.5px] font-medium">
            {t("captureShortcut")}
          </span>
          <p
            id={`${shortcutId}-description`}
            aria-live="polite"
            className="mt-px text-xs/[18px] text-pretty text-muted-foreground"
          >
            {shortcut.availability === "unsupported"
              ? t("captureShortcutUnsupported")
              : recording
                ? t("captureShortcutPressHint", { super: superKey })
                : t("captureShortcutPurpose")}
          </p>
          {shortcut.availability === "unsupported" ? (
            <CommandToCopy command={shortcut.command} />
          ) : null}
          {problem ? (
            <p role="alert" className="mt-1 text-xs/[18px] text-destructive">
              {problem}
            </p>
          ) : null}
        </div>
        {shortcut.availability === "unsupported" ? null : (
          <ShortcutRecorder
            shortcut={shortcut}
            save={save}
            describedBy={`${shortcutId}-description`}
            recording={recording}
            onRecording={setRecording}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3.5 py-3">
        <div className="min-w-52 flex-1">
          <span id={actionId} className="text-[13.5px] font-medium">
            {t("whenShortcutPressed")}
          </span>
          <p
            id={`${actionId}-description`}
            className="mt-px text-xs/[18px] text-pretty text-muted-foreground"
          >
            {t(`shortcutActionDescription.${action}`)}
          </p>
        </div>
        <Select
          items={actions}
          disabled={save.isPending}
          value={action}
          onValueChange={(next) => {
            if (next) save.mutate({ keys: shortcut.keys, capturesSystem: next === "system" });
          }}
        >
          <SelectTrigger
            className="w-56 max-w-full"
            aria-labelledby={actionId}
            aria-describedby={`${actionId}-description`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(actions).map(([key, label]) => (
              <SelectItem key={key} value={key}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </>
  );
}

import { useTranslation } from "react-i18next";
import { useId, useState } from "react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  type CaptureShortcut,
  captureShortcutOptions,
  pauseCaptureShortcut,
  useSaveCaptureShortcut,
} from "../lib/desktop-capture.ts";
import { shortcutKeys, shortcutLabels, shortcutPlatform } from "../lib/shortcut-keys.ts";
import { Button } from "./ui/button.tsx";
import { Kbd } from "./ui/kbd.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select.tsx";

const platform = shortcutPlatform(navigator.userAgent);

function ShortcutRecorder({
  shortcut,
  save,
  describedBy,
  onRecording,
}: {
  shortcut: CaptureShortcut;
  save: ReturnType<typeof useSaveCaptureShortcut>;
  describedBy: string;
  onRecording: (recording: boolean) => void;
}) {
  const { t } = useTranslation("settings");
  const [recording, setRecording] = useState(false);
  const labels = shortcut.keys ? shortcutLabels(shortcut.keys, platform) : [];
  const record = (next: boolean) => {
    if (next === recording) return;
    setRecording(next);
    onRecording(next);
    void pauseCaptureShortcut(next).catch(reportError);
  };
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        aria-describedby={describedBy}
        aria-label={
          shortcut.keys && !recording
            ? t("captureShortcutChange", { keys: labels.join(" ") })
            : undefined
        }
        aria-busy={save.isPending}
        disabled={save.isPending}
        className="min-w-36"
        onClick={() => record(!recording)}
        onBlur={() => record(false)}
        onKeyDown={(event) => {
          if (!recording || event.key === "Tab") return;
          event.preventDefault();
          if (event.key === "Escape") return record(false);
          const keys = shortcutKeys(event);
          if (!keys) return;
          record(false);
          save.mutate({ keys, capturesSystem: shortcut.capturesSystem });
        }}
      >
        {recording ? (
          t("captureShortcutPress")
        ) : shortcut.keys ? (
          <span className="flex items-center gap-1">
            {labels.map((label) => (
              <Kbd key={label}>{label}</Kbd>
            ))}
          </span>
        ) : (
          t("captureShortcutSet")
        )}
      </Button>
      {shortcut.keys && !recording ? (
        <Button
          variant="ghost"
          size="icon-sm"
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
    <div className="mt-2 flex items-center gap-2">
      <code className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1 font-mono text-xs wrap-anywhere select-all">
        {command}
      </code>
      <Button variant="outline" size="sm" onClick={() => copy.mutate()}>
        {copy.isSuccess ? t("captureShortcutCopied") : t("captureShortcutCopy")}
      </Button>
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
  if (settings.isError) return <p role="alert">{t("captureShortcutLoadError")}</p>;
  if (settings.isPending) return null;
  const shortcut = settings.data;
  const action = shortcut.capturesSystem ? "system" : "choose";
  const actions = {
    choose: t("shortcutAction.choose"),
    system: t("shortcutAction.system"),
  };
  const superKey = shortcutLabels("Super+KeyA", platform)[0];
  const problem =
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

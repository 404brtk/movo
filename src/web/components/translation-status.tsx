import i18n from "../i18n.ts";
import { jobError } from "../lib/errors.ts";
import { useTranslation } from "react-i18next";
import { type ReactNode, useState } from "react";
import {
  Alert02Icon,
  AlertCircleIcon,
  Cancel01Icon,
  PauseCircleIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { TranslationLanguage } from "../../shared/contracts/languages.ts";
import type {
  TranslationStaleness,
  TranslationStatus,
} from "../../shared/contracts/translations.ts";
import { cancelTranslation, resumeTranslation, translationsOptions } from "../lib/api.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { useRecordingLanguage } from "./recording-language.tsx";
import { Spinner } from "./spinner.tsx";
import { StepMarker } from "./transcription-state.tsx";
import { Button } from "./ui/button.tsx";
import { Progress } from "./ui/progress.tsx";

const active = (status: TranslationStatus) =>
  status.status === "queued" || status.status === "running";

export function describeStaleness({ passages, summary, chapters }: TranslationStaleness) {
  const parts = [
    passages ? i18n.t("recording:passages", { count: passages }) : null,
    summary ? i18n.t("recording:theSummary") : null,
    chapters ? i18n.t("recording:chapterTitles", { count: chapters }) : null,
  ].filter((part) => part !== null);
  if (!parts.length) return "";
  const listed = new Intl.ListFormat(i18n.resolvedLanguage, { type: "conjunction" }).format(parts);
  const single = parts.length === 1 && (passages === 1 || summary || chapters === 1);
  return i18n.t(single ? "recording:differs" : "recording:differ", {
    listed: listed.charAt(0).toUpperCase() + listed.slice(1),
  });
}

type Marker = "working" | "ready" | "paused" | "changed" | "failed";

const markerIcons = {
  paused: PauseCircleIcon,
  changed: Alert02Icon,
  failed: AlertCircleIcon,
} as const;

function StatusMarker({ marker }: { marker: Marker }) {
  if (marker === "working") return <StepMarker state="current" />;
  if (marker === "ready") return <StepMarker state="done" />;
  return (
    <span className="mt-px grid size-[18px] shrink-0 place-items-center">
      {marker === "failed" ? (
        <AccentIcon icon={markerIcons.failed} size={18} tone="danger" />
      ) : (
        <HugeiconsIcon
          icon={markerIcons[marker]}
          size={18}
          aria-hidden="true"
          className={marker === "changed" ? "text-warning" : "text-muted-foreground"}
        />
      )}
    </span>
  );
}

export function StatusRow({
  marker,
  title,
  detail,
  progress,
  action,
  onDismiss,
}: {
  marker: Marker;
  title: string;
  detail: ReactNode;
  progress?: number | undefined;
  action?: ReactNode;
  onDismiss?: (() => void) | undefined;
}) {
  const { t } = useTranslation("recording");
  return (
    <div className="flex items-center gap-3 rounded-xl px-4 py-3 shadow-card">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <StatusMarker marker={marker} />
        <div className="min-w-0 flex-1">
          <output className="grid gap-0.5">
            <span className="text-[13.5px]/5 font-medium">{title}</span>
            <span className="text-xs/[18px] text-pretty wrap-anywhere text-muted-foreground">
              {detail}
            </span>
          </output>
          {progress === undefined ? null : (
            <div className="mt-2 flex max-w-[320px] items-center gap-2.5">
              <Progress aria-label={title} value={progress} className="flex-1" />
              <span className="w-[4ch] text-right text-xs text-muted-foreground tabular-nums">
                {progress}%
              </span>
            </div>
          )}
        </div>
      </div>
      {action || onDismiss ? (
        <div className="flex shrink-0 items-center gap-1">
          {action}
          {onDismiss ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("dismiss")}
              className="-mr-1.5 text-muted-foreground"
              onClick={onDismiss}
            >
              <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function useTranslationActions(language: TranslationLanguage) {
  const { mediaId } = useRecordingLanguage();
  const client = useQueryClient();
  const settle = (status: TranslationStatus) => {
    client.setQueryData(translationsOptions(mediaId).queryKey, (list = []) =>
      list.map((entry) => (entry.language === status.language ? status : entry)),
    );
    void client.invalidateQueries({ queryKey: translationsOptions(mediaId).queryKey, exact: true });
  };
  return {
    stop: useMutation({
      mutationFn: (attempt: string) => cancelTranslation(mediaId, language, attempt),
      onSuccess: settle,
    }),
    resume: useMutation({
      mutationFn: () => resumeTranslation(mediaId, language),
      onSuccess: settle,
    }),
  };
}

function TranslationRow({
  status,
  reading,
  justFinished,
  onDismiss,
}: {
  status: TranslationStatus;
  reading: boolean;
  justFinished: boolean;
  onDismiss: () => void;
}) {
  const { t } = useTranslation("recording");
  const { nameOf, choose } = useRecordingLanguage();
  const { stop, resume } = useTranslationActions(status.language);
  const name = nameOf(status.language);
  const failure = stop.error ?? resume.error;
  const passages = t("passageProgress", { done: status.done, count: status.total });
  const stopButton = (
    <Button
      variant="ghost"
      size="sm"
      aria-busy={stop.isPending}
      disabled={stop.isPending}
      onClick={() => stop.mutate(status.attempt)}
    >
      {stop.isPending ? <Spinner /> : null}
      {t("stop")}
    </Button>
  );
  const resumeButton = (label: string, icon?: IconSvgElement) => (
    <Button
      variant="outline"
      size="sm"
      aria-busy={resume.isPending}
      disabled={resume.isPending}
      onClick={() => resume.mutate()}
    >
      {resume.isPending ? (
        <Spinner />
      ) : icon ? (
        <HugeiconsIcon icon={icon} data-icon="inline-start" aria-hidden="true" />
      ) : null}
      {label}
    </Button>
  );
  const row = (() => {
    if (active(status)) {
      if (status.scope === "overview")
        return (
          <StatusRow
            marker="working"
            title={t("translatingSummary", { language: name })}
            detail={t("pointsToo")}
            action={stopButton}
          />
        );
      const updating = status.revision !== null;
      if (status.status === "queued" || status.total === 0)
        return (
          <StatusRow
            marker="working"
            title={
              updating
                ? t("waitingUpdate", { language: name })
                : t("waitingTranslation", { language: name })
            }
            detail={t("modelFree")}
            action={stopButton}
          />
        );
      if (status.done >= status.total)
        return (
          <StatusRow
            marker="working"
            title={
              updating ? t("updating", { language: name }) : t("translating", { language: name })
            }
            detail={t("translatingExtras")}
            action={stopButton}
          />
        );
      return (
        <StatusRow
          marker="working"
          title={
            updating ? t("updating", { language: name }) : t("translating", { language: name })
          }
          detail={updating ? t("keepReading", { passages }) : t("extrasNext", { passages })}
          progress={Math.round((status.done / status.total) * 100)}
          action={stopButton}
        />
      );
    }
    if (status.status === "failed")
      return (
        <StatusRow
          marker="failed"
          title={t("failed", { language: name })}
          detail={status.error ? jobError(status.error) : t("stoppedResponding")}
          action={resumeButton(t("retry"))}
          onDismiss={onDismiss}
        />
      );
    if (status.status === "cancelled" || status.status === "interrupted")
      return (
        <StatusRow
          marker="paused"
          title={t("translationStopped", { language: name })}
          detail={status.total > 0 ? t("saved", { passages }) : t("nothingTranslated")}
          action={resumeButton(t("continue"))}
          onDismiss={onDismiss}
        />
      );
    if (reading && status.stale)
      return (
        <StatusRow
          marker="changed"
          title={t("originalChanged")}
          detail={describeStaleness(status.stale)}
          action={resumeButton(t("updateLanguage", { language: name }), RefreshIcon)}
        />
      );
    if (!reading && justFinished && status.revision !== null)
      return (
        <StatusRow
          marker="ready"
          title={t("ready", { language: name })}
          detail={t("readyHint")}
          action={
            <Button size="sm" onClick={() => choose(status.language)}>
              {t("show")} {name}
            </Button>
          }
          onDismiss={onDismiss}
        />
      );
    return null;
  })();
  if (!row) return null;
  return (
    <div className="grid gap-1.5">
      {row}
      {failure ? (
        <p role="alert" className="px-1 text-xs wrap-anywhere text-destructive">
          {failure.message}
        </p>
      ) : null}
    </div>
  );
}

export function TranslationStatusLine() {
  const { language, translations } = useRecordingLanguage();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [seenActive, setSeenActive] = useState<ReadonlySet<string>>(() => new Set());
  const newlyActive = translations.filter(
    (status) => active(status) && !seenActive.has(status.attempt),
  );
  if (newlyActive.length > 0)
    setSeenActive(new Set([...seenActive, ...newlyActive.map(({ attempt }) => attempt)]));
  const shown = translations.filter((status) => language === null || status.language === language);
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((status) => {
        const key = `${status.attempt}:${status.status}`;
        if (dismissed.has(key)) return null;
        return (
          <TranslationRow
            key={status.language}
            status={status}
            reading={status.language === language}
            justFinished={seenActive.has(status.attempt)}
            onDismiss={() => setDismissed(new Set([...dismissed, key]))}
          />
        );
      })}
    </>
  );
}

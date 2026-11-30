import { type ReactNode, useState } from "react";
import {
  Alert02Icon,
  AlertCircleIcon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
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
import { cn } from "../lib/utils.ts";
import { useRecordingLanguage } from "./recording-language.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";
import { Progress } from "./ui/progress.tsx";

const active = (status: TranslationStatus) =>
  status.status === "queued" || status.status === "running";

const count = (value: number, one: string, many = `${one}s`) =>
  `${value.toLocaleString("en-US")} ${value === 1 ? one : many}`;

export function describeStaleness({ passages, summary, chapters }: TranslationStaleness) {
  const parts = [
    passages > 0 ? count(passages, "passage") : null,
    summary ? "the summary" : null,
    chapters > 0 ? count(chapters, "chapter title") : null,
  ].filter((part) => part !== null);
  const last = parts.pop();
  if (last === undefined) return "";
  const listed = parts.length === 0 ? last : `${parts.join(", ")} and ${last}`;
  const single = parts.length === 0 && (passages === 1 || summary || chapters === 1);
  return `${listed.charAt(0).toUpperCase()}${listed.slice(1)} ${single ? "differs" : "differ"}.`;
}

function StatusRow({
  tone,
  icon,
  busy,
  title,
  detail,
  progress,
  action,
  onDismiss,
}: {
  tone: "neutral" | "ready" | "warning" | "danger";
  icon?: IconSvgElement;
  busy?: boolean;
  title: string;
  detail: ReactNode;
  progress?: number | undefined;
  action?: ReactNode;
  onDismiss?: (() => void) | undefined;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13px]/5",
        tone === "ready"
          ? "bg-tint shadow-[inset_0_0_0_1px_oklch(0.62_0.195_257/0.14)]"
          : "bg-subtle shadow-[inset_0_0_0_1px_var(--color-border)]",
      )}
    >
      <span className="grid size-4 shrink-0 place-items-center self-start pt-0.5">
        {busy ? (
          <Spinner />
        ) : icon ? (
          <HugeiconsIcon
            icon={icon}
            aria-hidden="true"
            className={cn(
              "size-4",
              tone === "ready" && "text-primary-strong",
              tone === "warning" && "text-warning",
              tone === "danger" && "text-destructive",
              tone === "neutral" && "text-muted-foreground",
            )}
          />
        ) : null}
      </span>
      <div className="min-w-0 flex-1">
        <output className="block text-pretty wrap-anywhere">
          <span className="font-medium">{title}</span>{" "}
          <span className="text-muted-foreground">{detail}</span>
        </output>
        {progress === undefined ? null : (
          <Progress aria-label={title} value={progress} className="mt-2" />
        )}
      </div>
      {action}
      {onDismiss ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Dismiss"
          className="-mr-1.5 shrink-0"
          onClick={onDismiss}
        >
          <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
        </Button>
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
  const { nameOf, choose } = useRecordingLanguage();
  const { stop, resume } = useTranslationActions(status.language);
  const name = nameOf(status.language);
  const failure = stop.error ?? resume.error;
  const progress = status.total > 0 ? Math.round((status.done / status.total) * 100) : 0;
  const stopButton = (
    <Button
      variant="outline"
      size="sm"
      aria-busy={stop.isPending}
      disabled={stop.isPending}
      onClick={() => stop.mutate(status.attempt)}
    >
      Stop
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
            tone="neutral"
            busy
            title={`Translating the summary to ${name}…`}
            detail="Key points and chapter titles follow."
            action={stopButton}
          />
        );
      const updating = status.revision !== null;
      const queued = status.status === "queued" || status.total === 0;
      const passages = `${status.done.toLocaleString("en-US")} of ${count(status.total, "passage")}`;
      const remaining =
        status.done >= status.total && !queued
          ? "translating the summary and chapters"
          : updating
            ? "you are reading the previous version"
            : "the summary and chapters come next";
      return (
        <StatusRow
          tone="neutral"
          busy
          title={updating ? `Updating ${name}…` : `Translating to ${name}…`}
          detail={queued ? "Waiting for the model." : `${passages} · ${remaining}`}
          progress={queued ? undefined : progress}
          action={stopButton}
        />
      );
    }
    if (status.status === "failed")
      return (
        <StatusRow
          tone="danger"
          icon={AlertCircleIcon}
          title={`${name} translation failed.`}
          detail={status.error ?? "Try again."}
          action={resumeButton("Try again")}
          onDismiss={onDismiss}
        />
      );
    if (status.status === "cancelled" || status.status === "interrupted")
      return (
        <StatusRow
          tone="neutral"
          icon={PauseCircleIcon}
          title={`${name} translation stopped.`}
          detail={
            status.total > 0
              ? `${status.done.toLocaleString("en-US")} of ${count(status.total, "passage")} are saved. Continue picks up from there.`
              : "Continue picks up from there."
          }
          action={resumeButton("Continue")}
          onDismiss={onDismiss}
        />
      );
    if (reading && status.stale)
      return (
        <StatusRow
          tone="warning"
          icon={Alert02Icon}
          title="The original changed after this translation."
          detail={describeStaleness(status.stale)}
          action={resumeButton(`Update ${name}`, RefreshIcon)}
        />
      );
    if (!reading && justFinished && status.revision !== null)
      return (
        <StatusRow
          tone="ready"
          icon={CheckmarkCircle02Icon}
          title={`The ${name} version is ready.`}
          detail="Transcript, summary and chapters."
          action={
            <Button size="sm" onClick={() => choose(status.language)}>
              Show {name}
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

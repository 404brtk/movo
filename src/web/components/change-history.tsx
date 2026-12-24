import i18n from "../i18n.ts";
import { useTranslation } from "react-i18next";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Undo02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { TranscriptChange, TranscriptEdit } from "../../shared/contracts/transcriptions.ts";
import { formatDuration } from "../lib/format.ts";
import { formatDayAndTime } from "../lib/library-view.ts";
import { panelCoversContent, type PanelMotion, type SetPanelOpen } from "../lib/side-panels.ts";
import { useTranscriptChange } from "../lib/transcript-change.ts";
import { versionHistoryOptions, type TranscriptVersion } from "../lib/transcript-version.ts";
import { cn } from "../lib/utils.ts";
import { ChangePlaces, type SpeakerLabel } from "./change-places.tsx";
import { SidePanel } from "./side-panel.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";

const quoted = (text: string) => `“${text}”`;
export interface VersionResult {
  name: string;
  details: string;
}

const restoredVersion = (isResult: boolean, result: VersionResult) =>
  isResult
    ? i18n.t("transcript:restored", { name: result.name })
    : i18n.t("transcript:restoredEarlier");

function describeEdit(change: TranscriptEdit) {
  if (change.kind === "replace")
    return change.after
      ? i18n.t("transcript:replaced", {
          before: quoted(change.before),
          after: quoted(change.after),
        })
      : i18n.t("transcript:removed", { text: quoted(change.before) });
  if (change.kind === "correction") return i18n.t("transcript:corrected");
  if (change.kind === "dictionary")
    return change.replacementCount === 1
      ? i18n.t("transcript:dictionaryFixed", { text: quoted(change.after) })
      : i18n.t("transcript:fixedWords", { total: change.replacementCount });
  const at =
    change.startMs === null
      ? ""
      : i18n.t("transcript:at", { time: formatDuration(change.startMs / 1000) });
  if (change.kind === "speaker")
    return change.replacementCount > 1
      ? i18n.t("transcript:changedSpeakers")
      : i18n.t("transcript:changedSpeaker", { at });
  if (change.replacementCount > 1)
    return i18n.t("transcript:editedPlaces", { total: change.replacementCount });
  if (!change.before) return i18n.t("transcript:addedPassage", { at });
  return change.after
    ? i18n.t("transcript:editedPassage", { at })
    : i18n.t("transcript:removedPassage", { at });
}

const describeChange = (change: TranscriptChange, result: VersionResult) =>
  change.kind === "restore"
    ? restoredVersion(change.restored === null, result)
    : describeEdit(change);

function describeDetails(change: TranscriptChange) {
  const target =
    change.kind === "restore" && change.restored
      ? i18n.t("transcript:backTo", { edit: describeEdit(change.restored) })
      : "";
  const count =
    change.kind === "replace" || change.kind === "correction"
      ? i18n.t(`transcript:${change.kind}Count`, { count: change.replacementCount }) + " · "
      : "";
  const agent =
    change.kind !== "restore" && change.modelName
      ? i18n.t("transcript:byModel", { model: change.modelName })
      : { app: "", mcp: i18n.t("transcript:byAgent"), chat: i18n.t("transcript:byAsk") }[
          change.source
        ];
  return `${target}${count}${formatDayAndTime(change.createdAt)}${agent}`;
}

function HistoryVersions({
  version: target,
  revision,
  resultRevision,
  result,
  onSeek,
  speakerLabel,
  expandedRevision,
  keepFocus,
}: {
  version: TranscriptVersion;
  revision: number;
  resultRevision: number;
  result: VersionResult;
  onSeek: ((milliseconds: number) => void) | undefined;
  speakerLabel: SpeakerLabel;
  expandedRevision: number | null;
  keepFocus: () => void;
}) {
  const { t } = useTranslation("transcript");
  const history = useInfiniteQuery(versionHistoryOptions(target, revision));
  const restore = useTranscriptChange(target, (restored: number) =>
    target.restore({ revision, target: restored }),
  );
  const [restored, setRestored] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(
    () => new Set(expandedRevision === null ? [] : [expandedRevision]),
  );
  const toggle = (shown: number) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(shown)) next.add(shown);
      return next;
    });
  const reloading = history.isPlaceholderData;
  const changes = history.data?.pages.flatMap((page) => page.changes) ?? [];
  const versions = [
    ...changes.map((change) => ({
      revision: change.revision,
      description: describeChange(change, result),
      details: describeDetails(change),
      listsPlaces: true,
    })),
    ...(history.isSuccess && !history.hasNextPage
      ? [
          {
            revision: resultRevision,
            description: result.name.charAt(0).toUpperCase() + result.name.slice(1),
            details: result.details,
            listsPlaces: false,
          },
        ]
      : []),
  ];
  return (
    <>
      <output aria-live="polite" className="sr-only">
        {restored !== null ? `${restoredVersion(restored === resultRevision, result)}.` : ""}
      </output>
      {restore.isError ? (
        <p role="alert" className="mx-4 mt-3 text-xs wrap-anywhere text-destructive">
          {restore.error.message}
        </p>
      ) : null}
      {history.isPending ? (
        <output className="mx-4 mt-4 flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner />
          {t("loadingHistory")}
        </output>
      ) : null}
      {history.isError ? (
        <div role="alert" className="mx-4 mt-4 space-y-3 text-xs">
          <p>{history.error.message}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              keepFocus();
              void history.refetch();
            }}
          >
            {t("retry")}
          </Button>
        </div>
      ) : null}
      {versions.length > 0 ? (
        <ol aria-label={t("versions")} aria-busy={reloading} className="px-2 pt-3">
          {versions.map((version, index) => {
            const current = !reloading && index === 0;
            const restoring = restore.isPending && restore.variables === version.revision;
            return (
              <li
                key={version.revision}
                className="group/version relative grid grid-cols-[20px_1fr_auto] items-start gap-2.5 rounded-[10px] px-2 py-2.5 before:absolute before:top-6 before:-bottom-3 before:left-[17.5px] before:w-px before:bg-input last:before:hidden hover:bg-subtle"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "relative z-10 mt-1 ml-[5px] size-[9px] rounded-full bg-background shadow-[inset_0_0_0_1.5px_var(--color-border-strong)]",
                    current &&
                      "bg-linear-to-b from-primary-from to-primary-to shadow-[0_0_0_3px_var(--color-highlight)]",
                  )}
                />
                <div className="min-w-0">
                  <p className="text-[13px]/[19px] font-medium wrap-anywhere">
                    {version.description}
                  </p>
                  <p className="mt-px text-xs text-muted-foreground">{version.details}</p>
                  {version.listsPlaces ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="-ml-1.5 h-6 px-1.5 text-xs"
                      aria-expanded={expanded.has(version.revision)}
                      onClick={() => toggle(version.revision)}
                    >
                      {expanded.has(version.revision) ? t("hideChanges") : t("showChanges")}
                    </Button>
                  ) : null}
                  {expanded.has(version.revision) ? (
                    <ChangePlaces
                      version={target}
                      revision={version.revision}
                      onSeek={onSeek}
                      speakerLabel={speakerLabel}
                      className="mt-1"
                    />
                  ) : null}
                </div>
                {current ? (
                  <span className="rounded-md bg-tint px-[7px] py-[3px] text-[11.5px] font-medium text-primary-deep">
                    {t("current")}
                  </span>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t("restoreVersion", {
                      description: version.description,
                      details: version.details,
                    })}
                    aria-busy={restoring}
                    disabled={restore.isPending || reloading}
                    onClick={() => {
                      keepFocus();
                      restore.mutate(version.revision, {
                        onSuccess: () => setRestored(version.revision),
                      });
                    }}
                  >
                    {restoring ? (
                      <Spinner />
                    ) : (
                      <HugeiconsIcon
                        icon={Undo02Icon}
                        data-icon="inline-start"
                        aria-hidden="true"
                      />
                    )}
                    {restoring ? t("restoring") : t("restore")}
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
      ) : null}
      {history.hasNextPage ? (
        <Button
          variant="outline"
          size="sm"
          className="mx-4 mt-2 self-start"
          aria-busy={history.isFetchingNextPage}
          disabled={history.isFetchingNextPage}
          onClick={() => {
            keepFocus();
            void history.fetchNextPage();
          }}
        >
          {history.isFetchingNextPage ? <Spinner /> : null}
          {history.isFetchingNextPage ? t("loading") : t("olderChanges")}
        </Button>
      ) : null}
    </>
  );
}

export const historyTriggerId = "history-panel-trigger";

export interface RevealedChange {
  revision: number;
  request: number;
}

function HistoryContent({
  open,
  ...props
}: { open: boolean } & Omit<Parameters<typeof HistoryVersions>[0], "keepFocus">) {
  const { t } = useTranslation("transcript");
  const content = useRef<HTMLDivElement>(null);
  const focusContent = useCallback(() => content.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (open) focusContent();
  }, [open, focusContent]);
  return (
    <div
      ref={content}
      tabIndex={-1}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain rounded-b-[inherit] pb-4 text-[13px] outline-none"
    >
      <p className="px-4 pt-3 text-[12.5px]/[19px] text-pretty text-muted-foreground">
        {t("historyHint")}
      </p>
      <HistoryVersions
        key={props.version.language ?? "original"}
        keepFocus={focusContent}
        {...props}
      />
    </div>
  );
}

export function ChangeHistory({
  open,
  motion,
  switcher,
  onOpenChange,
  onSeek,
  revealed,
  ...props
}: {
  version: TranscriptVersion;
  revision: number;
  resultRevision: number;
  result: VersionResult;
  onSeek: ((milliseconds: number) => void) | undefined;
  speakerLabel: SpeakerLabel;
  revealed: RevealedChange | null;
  open: boolean;
  motion: PanelMotion;
  switcher: ReactNode;
  onOpenChange: SetPanelOpen;
}) {
  const { t } = useTranslation("transcript");
  return (
    <SidePanel
      label={t("history")}
      title={t("history")}
      switcher={switcher}
      triggerId={historyTriggerId}
      closeLabel={t("closeHistory")}
      open={open}
      motion={motion}
      onOpenChange={onOpenChange}
    >
      <HistoryContent
        key={revealed?.request}
        {...props}
        open={open}
        expandedRevision={revealed?.revision ?? null}
        onSeek={
          onSeek &&
          ((milliseconds) => {
            onSeek(milliseconds);
            if (panelCoversContent()) onOpenChange(false);
          })
        }
      />
    </SidePanel>
  );
}

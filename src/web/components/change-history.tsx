import { useState } from "react";
import { Clock01Icon, Undo02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { TranscriptChange, TranscriptEdit } from "../../shared/contracts/transcriptions.ts";
import { formatDuration } from "../lib/format.ts";
import { formatDayAndTime } from "../lib/library-view.ts";
import { useTranscriptChange } from "../lib/transcript-change.ts";
import { versionHistoryOptions, type TranscriptVersion } from "../lib/transcript-version.ts";
import { cn } from "../lib/utils.ts";
import { ChangePlaces, type SpeakerLabel } from "./change-places.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./ui/sheet.tsx";

const quoted = (text: string) => `“${text}”`;
export interface VersionResult {
  name: string;
  details: string;
}

const restoredVersion = (isResult: boolean, result: VersionResult) =>
  isResult ? `Restored the ${result.name}` : "Restored an earlier version";

function describeEdit(change: TranscriptEdit) {
  if (change.kind === "replace")
    return change.after
      ? `Replaced ${quoted(change.before)} with ${quoted(change.after)}`
      : `Removed ${quoted(change.before)}`;
  if (change.kind === "correction") return "Corrected with AI";
  if (change.kind === "dictionary")
    return change.replacementCount === 1
      ? `Dictionary fixed ${quoted(change.after)}`
      : `Dictionary fixed ${change.replacementCount} words`;
  const at = change.startMs === null ? "" : ` at ${formatDuration(change.startMs / 1000)}`;
  if (change.kind === "speaker")
    return change.replacementCount > 1
      ? "Changed the speaker in several places"
      : `Changed the speaker${at}`;
  if (change.replacementCount > 1) return `Edited ${change.replacementCount} places`;
  if (!change.before) return `Added a passage${at}`;
  return change.after ? `Edited passage${at}` : `Removed passage${at}`;
}

const describeChange = (change: TranscriptChange, result: VersionResult) =>
  change.kind === "restore"
    ? restoredVersion(change.restored === null, result)
    : describeEdit(change);

function describeDetails(change: TranscriptChange) {
  const target =
    change.kind === "restore" && change.restored
      ? `Back to: ${describeEdit(change.restored)} · `
      : "";
  const counted = { replace: "replacement", correction: "correction" } as const;
  const count =
    change.kind === "replace" || change.kind === "correction"
      ? `${change.replacementCount} ${counted[change.kind]}${change.replacementCount === 1 ? "" : "s"} · `
      : "";
  const agent =
    change.kind !== "restore" && change.modelName
      ? ` · by ${change.modelName}`
      : { app: "", mcp: " · by an AI agent", chat: " · by Ask" }[change.source];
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
}: {
  version: TranscriptVersion;
  revision: number;
  resultRevision: number;
  result: VersionResult;
  onSeek: ((milliseconds: number) => void) | undefined;
  speakerLabel: SpeakerLabel;
  expandedRevision: number | null;
}) {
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
        <p role="alert" className="mx-5 mt-3 text-xs wrap-anywhere text-destructive">
          {restore.error.message}
        </p>
      ) : null}
      {history.isPending ? (
        <output className="mx-5 mt-4 flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner />
          Loading history…
        </output>
      ) : null}
      {history.isError ? (
        <div role="alert" className="mx-5 mt-4 space-y-3 text-xs">
          <p>{history.error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void history.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}
      {versions.length > 0 ? (
        <ol aria-label="Transcript versions" aria-busy={reloading} className="px-3 pt-3">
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
                      {expanded.has(version.revision) ? "Hide changes" : "Show changes"}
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
                    Current
                  </span>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Restore: ${version.description} (${version.details})`}
                    aria-busy={restoring}
                    disabled={restore.isPending || reloading}
                    onClick={() =>
                      restore.mutate(version.revision, {
                        onSuccess: () => setRestored(version.revision),
                      })
                    }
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
                    {restoring ? "Restoring…" : "Restore"}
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
          className="mx-5 mt-2 self-start"
          aria-busy={history.isFetchingNextPage}
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? <Spinner /> : null}
          {history.isFetchingNextPage ? "Loading…" : "Show older changes"}
        </Button>
      ) : null}
    </>
  );
}

export function ChangeHistory({
  open,
  onOpenChange,
  withTrigger,
  onSeek,
  ...props
}: {
  version: TranscriptVersion;
  revision: number;
  resultRevision: number;
  result: VersionResult;
  onSeek: ((milliseconds: number) => void) | undefined;
  speakerLabel: SpeakerLabel;
  expandedRevision: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  withTrigger: boolean;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {withTrigger ? (
        <SheetTrigger
          render={<Button variant="toggle" size="sm" className="max-sm:w-7 max-sm:px-0" />}
        >
          <HugeiconsIcon icon={Clock01Icon} data-icon="inline-start" aria-hidden="true" />
          <span className="max-sm:sr-only">History</span>
        </SheetTrigger>
      ) : null}
      <SheetContent>
        <SheetHeader closeLabel="Close history">
          <SheetTitle>History</SheetTitle>
        </SheetHeader>
        <SheetDescription>
          Every edit is saved. Restoring a version keeps the others, so you can switch back anytime.
        </SheetDescription>
        <HistoryVersions
          {...props}
          onSeek={
            onSeek &&
            ((milliseconds) => {
              onSeek(milliseconds);
              onOpenChange(false);
            })
          }
        />
      </SheetContent>
    </Sheet>
  );
}

import { useId, useState } from "react";
import {
  Cancel01Icon,
  Delete02Icon,
  PinIcon,
  PinOffIcon,
  SpeechToTextIcon,
  Tag01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LibraryItem } from "../../shared/contracts/library.ts";
import { maxTaggedRecordings } from "../../shared/contracts/tags.ts";
import {
  deleteMedia,
  downloadsOptions,
  enqueueTranscription,
  mediaListKey,
  pinMedia,
  retryTranscription,
  transcriptionOptions,
} from "../lib/api.ts";
import {
  type BulkFailure,
  describeBulkDeletion,
  recordingCount,
} from "../lib/library-selection.ts";
import { canStartTranscription } from "../lib/library-view.ts";
import { forgetDeletedRecording } from "../lib/recording-mutations.ts";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import { focusRecordingRow, useLibraryManagement } from "./library-management.tsx";
import { Spinner } from "./spinner.tsx";
import { BulkTagsPanel, TagPopover } from "./tag-popovers.tsx";
import { Button } from "./ui/button.tsx";
import { Checkbox } from "./ui/checkbox.tsx";

const failureMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

async function applyInOrder(
  targets: readonly LibraryItem[],
  action: (target: LibraryItem) => Promise<unknown>,
) {
  const done: string[] = [];
  try {
    for (const target of targets) {
      await action(target);
      done.push(target.id);
    }
    return { done, failure: null };
  } catch (error) {
    return { done, failure: failureMessage(error) };
  }
}

function useBulkTranscription() {
  const queryClient = useQueryClient();
  const management = useLibraryManagement();
  return useMutation({
    mutationFn: (targets: readonly LibraryItem[]) =>
      applyInOrder(targets, (target) =>
        target.transcription === "stopped"
          ? retryTranscription(target.id)
          : enqueueTranscription(target.id),
      ),
    onSuccess: async ({ done: started }) => {
      management.deselect(started);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: mediaListKey }),
        ...started.map((id) =>
          queryClient.invalidateQueries({ queryKey: transcriptionOptions(id).queryKey }),
        ),
      ]);
    },
  });
}

function useBulkPinning() {
  const queryClient = useQueryClient();
  const management = useLibraryManagement();
  return useMutation({
    mutationFn: ({ targets, pinned }: { targets: readonly LibraryItem[]; pinned: boolean }) =>
      applyInOrder(targets, (target) => pinMedia(target.id, pinned)),
    onSuccess: async ({ done, failure }, { targets }) => {
      if (failure) {
        const retry = new Set(targets.slice(done.length).map((target) => target.id));
        management.deselect(
          management.selectedItems.filter((item) => !retry.has(item.id)).map((item) => item.id),
        );
      }
      await queryClient.invalidateQueries({ queryKey: mediaListKey });
    },
  });
}

function useBulkDeletion(onFinished: (failures: readonly BulkFailure[]) => void) {
  const queryClient = useQueryClient();
  const management = useLibraryManagement();
  return useMutation({
    mutationFn: async (targets: readonly LibraryItem[]) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: mediaListKey }),
        queryClient.cancelQueries({ queryKey: downloadsOptions.queryKey }),
      ]);
      const failures: BulkFailure[] = [];
      const cleanupErrors: string[] = [];
      for (const target of targets) {
        try {
          const deletion = await deleteMedia(target.id);
          forgetDeletedRecording(queryClient, target.id);
          queryClient.removeQueries({ queryKey: transcriptionOptions(target.id).queryKey });
          if (deletion.cleanupError) cleanupErrors.push(deletion.cleanupError);
        } catch (error) {
          failures.push({ title: target.title, message: failureMessage(error) });
        }
      }
      return { total: targets.length, failures, cleanupErrors };
    },
    onSuccess: async ({ failures, cleanupErrors }) => {
      const [cleanupError] = cleanupErrors;
      if (cleanupError) management.reportCleanup(cleanupError);
      onFinished(failures);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: mediaListKey }),
        queryClient.invalidateQueries({ queryKey: downloadsOptions.queryKey }),
      ]);
    },
  });
}

export function LibrarySelectionBar() {
  const management = useLibraryManagement();
  const [confirming, setConfirming] = useState(false);
  const transcribable = management.selectedItems.filter(canStartTranscription);
  const transcribe = useBulkTranscription();
  const pin = useBulkPinning();
  const unpinned = management.selectedItems.filter((item) => item.pinnedAt === null);
  const pinning = unpinned.length > 0;
  const pinTargets = pinning ? unpinned : management.selectedItems;
  const remove = useBulkDeletion((failures) => {
    if (failures.length > 0) return;
    setConfirming(false);
    focusRecordingRow(null);
  });
  const count = remove.isPending
    ? (remove.variables?.length ?? 0)
    : management.selectedItems.length;
  const deletionError = remove.data?.failures.length
    ? describeBulkDeletion(remove.data.total, remove.data.failures)
    : (remove.error?.message ?? null);
  const one = count === 1;
  const selectAllId = useId();
  const tagLimitId = useId();
  const overTagLimit = management.selectedItems.length > maxTaggedRecordings;
  const tagsButton = (
    <Button
      variant="outline"
      size="sm"
      className="max-sm:w-7 max-sm:px-0"
      disabled={overTagLimit}
      aria-describedby={overTagLimit ? tagLimitId : undefined}
    >
      <HugeiconsIcon icon={Tag01Icon} data-icon="inline-start" aria-hidden="true" />
      <span className="max-sm:sr-only">Tags</span>
    </Button>
  );
  const clearSelection = () => {
    management.clear();
    focusRecordingRow(null);
  };

  return (
    <div className="mt-3">
      <fieldset
        aria-label="Selected recordings"
        className="m-0 flex h-7 min-w-0 animate-in items-center gap-1.5 border-0 p-0 pl-[13px] duration-150 fade-in-0 motion-reduce:animate-none"
      >
        <Checkbox
          id={selectAllId}
          checked={management.allSelected}
          indeterminate={!management.allSelected}
          onCheckedChange={(checked) => (checked ? management.selectAll() : clearSelection())}
        />
        <label htmlFor={selectAllId} className="pl-1.5 text-[13px] font-medium whitespace-nowrap">
          Select all
        </label>
        <output
          aria-live="polite"
          className="mr-auto ml-2 text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums"
        >
          {management.selectedItems.length} of {management.total}
          <span className="max-sm:sr-only"> selected</span>
        </output>
        {overTagLimit ? (
          tagsButton
        ) : (
          <TagPopover label="Tags for the selected recordings" align="end" trigger={tagsButton}>
            <BulkTagsPanel items={management.selectedItems} />
          </TagPopover>
        )}
        {transcribable.length > 0 ? (
          <Button
            variant="outline"
            size="sm"
            className="max-sm:w-7 max-sm:px-0"
            aria-busy={transcribe.isPending}
            disabled={transcribe.isPending}
            onClick={() => transcribe.mutate(transcribable)}
          >
            {transcribe.isPending ? (
              <Spinner />
            ) : (
              <HugeiconsIcon icon={SpeechToTextIcon} data-icon="inline-start" aria-hidden="true" />
            )}
            <span className="max-sm:sr-only">
              {transcribe.isPending ? "Starting…" : `Transcribe ${transcribable.length}`}
            </span>
          </Button>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          className="max-sm:w-7 max-sm:px-0"
          aria-busy={pin.isPending}
          disabled={pin.isPending}
          onClick={() => pin.mutate({ targets: pinTargets, pinned: pinning })}
        >
          {pin.isPending ? (
            <Spinner />
          ) : (
            <HugeiconsIcon
              icon={pinning ? PinIcon : PinOffIcon}
              data-icon="inline-start"
              aria-hidden="true"
            />
          )}
          <span className="max-sm:sr-only">
            {pin.isPending
              ? pin.variables.pinned
                ? "Pinning…"
                : "Unpinning…"
              : `${pinning ? "Pin" : "Unpin"} ${pinTargets.length}`}
          </span>
        </Button>
        <Button
          variant="destructive"
          size="sm"
          className="max-sm:w-7 max-sm:px-0"
          onClick={() => {
            remove.reset();
            setConfirming(true);
          }}
        >
          <HugeiconsIcon icon={Delete02Icon} aria-hidden="true" />
          <span className="max-sm:sr-only">Delete…</span>
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="-mr-1.5"
          aria-label="Clear selection"
          onClick={clearSelection}
        >
          <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
        </Button>
      </fieldset>
      <output className="block">
        {overTagLimit ? (
          <span id={tagLimitId} className="mt-2 block pl-[13px] text-xs text-muted-foreground">
            Select up to {maxTaggedRecordings.toLocaleString("en-US")} recordings to edit tags.
          </span>
        ) : null}
      </output>
      {[transcribe.data?.failure, pin.data?.failure].map((failure, index) =>
        failure ? (
          <p key={index} role="alert" className="mt-2 text-xs text-destructive">
            {failure}
          </p>
        ) : null,
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        icon={Delete02Icon}
        title={`Delete ${recordingCount(count)}?`}
        description={
          one
            ? "This permanently deletes Movo’s saved copy, its transcript and linked download history. Your original imported file stays where it is."
            : "This permanently deletes Movo’s saved copies, their transcripts and linked download history. Your original imported files stay where they are."
        }
        keep={one ? "Keep recording" : "Keep recordings"}
        confirm="Delete permanently"
        pending="Deleting…"
        severity="permanent"
        busy={remove.isPending}
        error={deletionError}
        onConfirm={() => remove.mutate(management.selectedItems)}
      />
    </div>
  );
}

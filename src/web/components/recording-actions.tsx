import { type RefObject, useState } from "react";
import {
  AiEditingIcon,
  CheckmarkSquare02Icon,
  Copy01Icon,
  Delete02Icon,
  Download04Icon,
  Edit02Icon,
  FileExportIcon,
  FileRemoveIcon,
  FolderOpenIcon,
  PinIcon,
  PinOffIcon,
  RefreshIcon,
  SpeechToTextIcon,
  Tag01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Toast } from "@base-ui/react/toast";
import { isTauri } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Schema } from "effect";
import type { MediaDeletion, MediaItem } from "../../shared/contracts/media.ts";
import { SpeakerModelId } from "../../shared/contracts/models.ts";
import type { TranslationLanguage } from "../../shared/contracts/languages.ts";
import type { Transcript } from "../../shared/contracts/transcriptions.ts";
import { correctionActive } from "../../shared/contracts/corrections.ts";
import {
  correctionOptions,
  defaultModelOptions,
  mediaFileUrl,
  modelsOptions,
  transcriptionOptions,
} from "../lib/api.ts";
import { useStartCorrection } from "../lib/correction.ts";
import { useDesktopFileActions } from "../lib/desktop-files.ts";
import { speakerLabelsTitle } from "../lib/speaker-labels.ts";
import {
  useDeleteRecording,
  useRemoveSavedCopy,
  useSetPinned,
} from "../lib/recording-mutations.ts";
import { useCopyTranscript } from "../lib/transcript-sharing.ts";
import {
  hasEdits,
  isActiveTranscription,
  type TranscriptionActionMutation,
} from "../lib/transcription-actions.ts";
import { CleanupNotice, ConfirmDialog, ReplaceEditsDialog } from "./confirm-dialog.tsx";
import { MenuIcon } from "./menu-icon.tsx";
import { SourceMenuItems } from "./source-site.tsx";
import { Spinner } from "./spinner.tsx";
import { TranscriptExportItems } from "./transcript-actions.tsx";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "./ui/dropdown-menu.tsx";

type RecordingDialog = "retranscribe" | "remove-file" | "delete";

type LibraryActions = {
  onSelect: () => void;
  onTranscribe: (() => void) | undefined;
};

function KeyHint({ children }: { children: string }) {
  return (
    <DropdownMenuShortcut aria-hidden="true" className="pointer-coarse:hidden">
      {children}
    </DropdownMenuShortcut>
  );
}

export function useRecordingActions({
  item,
  transcribe,
  loadTranscription,
  returnFocus,
  onRename,
  onTags,
  onDeleted,
  deletionNotice,
  library,
  translation,
}: {
  translation?: { language: TranslationLanguage; transcript: Transcript } | undefined;
  item: MediaItem;
  transcribe: TranscriptionActionMutation;
  loadTranscription: boolean;
  returnFocus: RefObject<HTMLElement | null> | false;
  onRename: () => void;
  onTags: () => void;
  onDeleted: (deletion: MediaDeletion) => void;
  deletionNotice?: { acknowledge: string; onAcknowledge: () => void };
  library?: LibraryActions;
}) {
  const [dialog, setDialog] = useState<RecordingDialog | null>(null);
  const [retranscribeWith, setRetranscribeWith] = useState<SpeakerModelId | null>(null);
  const models = useQuery({ ...modelsOptions, enabled: loadTranscription });
  const speakerModels = (models.data?.models ?? []).flatMap((model) =>
    Schema.is(SpeakerModelId)(model.id) ? [{ ...model, id: model.id }] : [],
  );
  const transcription = useQuery({ ...transcriptionOptions(item.id), enabled: loadTranscription });
  const job = transcription.data;
  const originalTranscript = job?.transcript ?? null;
  const transcript = translation?.transcript ?? originalTranscript;
  const fileAvailable = item.fileRemovedAt === null;
  const edited = job ? hasEdits(job) : false;
  const hasWords = (transcript?.words.length ?? 0) > 0;
  const copy = useCopyTranscript(transcript);
  const files = useDesktopFileActions();
  const remove = useDeleteRecording(item, (deletion) => {
    setDialog(null);
    onDeleted(deletion);
  });
  const removeFile = useRemoveSavedCopy(item);
  const pin = useSetPinned(item);
  const pinned = item.pinnedAt !== null;
  const togglePin = () => {
    if (!pin.isPending) pin.mutate(!pinned);
  };
  const canReplaceTranscript =
    fileAvailable && originalTranscript !== null && !isActiveTranscription(job);
  const canCorrect =
    (originalTranscript?.words.length ?? 0) > 0 && !isActiveTranscription(job) && !translation;
  const correction = useQuery({
    ...correctionOptions(item.id, job?.revision),
    enabled: loadTranscription && canCorrect,
  });
  const defaultModel = useQuery({
    ...defaultModelOptions,
    enabled: loadTranscription && canCorrect,
  });
  const startCorrection = useStartCorrection(item.id);
  const { add: addToast } = Toast.useToastManager();
  const navigate = useNavigate();
  const correct = () =>
    startCorrection.mutate(
      undefined,
      library
        ? {
            onSuccess: () =>
              addToast({
                title: `Correcting “${item.title}” with AI`,
                description: "Open the recording to follow it.",
                actionProps: {
                  children: "Open",
                  onClick: () =>
                    void navigate({ to: "/media/$mediaId", params: { mediaId: item.id } }),
                },
              }),
            onError: (error) =>
              addToast({
                title: "Could not start Correct with AI",
                description: error.message,
                priority: "high",
              }),
          }
        : undefined,
    );
  const correcting = correction.data ? correctionActive(correction.data) : false;
  const noModel = defaultModel.isSuccess && defaultModel.data === null;
  const openDialog = (next: RecordingDialog) => () => {
    remove.reset();
    removeFile.reset();
    setDialog(next);
  };
  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };
  const focusAfterDialog = (cleanupError: string | undefined) =>
    cleanupError ? false : returnFocus;

  const items = (
    <>
      {library?.onTranscribe ? (
        <DropdownMenuItem disabled={transcribe.isPending} onClick={library.onTranscribe}>
          <MenuIcon icon={SpeechToTextIcon} />
          Transcribe
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem aria-keyshortcuts="F2" onClick={onRename}>
        <MenuIcon icon={Edit02Icon} />
        Rename recording
        <KeyHint>F2</KeyHint>
      </DropdownMenuItem>
      <DropdownMenuItem aria-keyshortcuts={library ? "T" : undefined} onClick={onTags}>
        <MenuIcon icon={Tag01Icon} />
        Tags…
        {library ? <KeyHint>T</KeyHint> : null}
      </DropdownMenuItem>
      <DropdownMenuItem
        aria-keyshortcuts={library ? "P" : undefined}
        disabled={pin.isPending}
        onClick={togglePin}
      >
        <MenuIcon icon={pinned ? PinOffIcon : PinIcon} />
        {pinned ? "Unpin recording" : "Pin recording"}
        {library ? <KeyHint>P</KeyHint> : null}
      </DropdownMenuItem>
      {transcription.isPending && loadTranscription ? (
        <DropdownMenuItem disabled>
          <Spinner />
          Checking the transcript…
        </DropdownMenuItem>
      ) : null}
      {transcript && hasWords ? (
        <>
          <DropdownMenuItem
            disabled={copy.state === "copying"}
            onClick={() => void copy.copyText()}
          >
            <MenuIcon icon={Copy01Icon} />
            Copy transcript
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <MenuIcon icon={FileExportIcon} />
              Export transcript
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56">
              <TranscriptExportItems
                mediaId={item.id}
                transcript={transcript}
                language={translation?.language ?? null}
              />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </>
      ) : null}
      {fileAvailable && isTauri() ? (
        <>
          <DropdownMenuItem onClick={() => files.reveal(item.id)}>
            <MenuIcon icon={FolderOpenIcon} />
            Show in folder
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => files.save(item.id)}>
            <MenuIcon icon={Download04Icon} />
            Save a copy
          </DropdownMenuItem>
        </>
      ) : fileAvailable ? (
        <DropdownMenuItem
          render={({ children, ...props }) => (
            <a {...props} href={mediaFileUrl(item.id)} download={item.originalName}>
              {children}
            </a>
          )}
        >
          <MenuIcon icon={Download04Icon} />
          Save a copy
        </DropdownMenuItem>
      ) : null}
      {item.sourceUrl ? <SourceMenuItems url={item.sourceUrl} /> : null}
      {canReplaceTranscript ? (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={transcribe.isPending}>
            <MenuIcon icon={RefreshIcon} />
            Transcribe again
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Speaker labels</DropdownMenuLabel>
              {models.isPending ? (
                <DropdownMenuItem disabled>
                  <Spinner />
                  Checking speaker models…
                </DropdownMenuItem>
              ) : models.isError ? (
                <DropdownMenuItem disabled>Could not check speaker models</DropdownMenuItem>
              ) : null}
              {[
                ...speakerModels.map((model) => ({
                  speakerModelId: model.id,
                  title: speakerLabelsTitle(model),
                  hint: model.state === "ready" ? model.name : "Not installed",
                  disabled: model.state !== "ready",
                })),
                { speakerModelId: null, title: "No speaker labels", hint: null, disabled: false },
              ].map(({ speakerModelId, title, hint, disabled }) => (
                <DropdownMenuItem
                  key={title}
                  disabled={disabled}
                  onClick={() => {
                    if (edited) {
                      setRetranscribeWith(speakerModelId);
                      openDialog("retranscribe")();
                    } else transcribe.mutate({ speakerModelId });
                  }}
                >
                  {edited ? `${title}…` : title}
                  {hint ? <DropdownMenuShortcut>{hint}</DropdownMenuShortcut> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      ) : null}
      {canCorrect ? (
        <DropdownMenuItem
          disabled={correcting || noModel || startCorrection.isPending}
          onClick={correct}
        >
          <MenuIcon icon={AiEditingIcon} />
          {correcting ? "Correcting with AI…" : "Correct with AI"}
          {noModel ? <DropdownMenuShortcut>Connect a model</DropdownMenuShortcut> : null}
        </DropdownMenuItem>
      ) : null}
      {library ? (
        <DropdownMenuItem onClick={library.onSelect}>
          <MenuIcon icon={CheckmarkSquare02Icon} />
          Select
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuSeparator />
      {canReplaceTranscript && (hasWords || edited) ? (
        <DropdownMenuItem onClick={openDialog("remove-file")}>
          <MenuIcon icon={FileRemoveIcon} />
          Remove saved copy…
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem
        variant="destructive"
        aria-keyshortcuts={library ? "Delete" : undefined}
        onClick={openDialog("delete")}
      >
        <HugeiconsIcon icon={Delete02Icon} aria-hidden="true" />
        Delete recording…
        {library ? <KeyHint>Del</KeyHint> : null}
      </DropdownMenuItem>
    </>
  );

  const dialogs = (
    <>
      <ReplaceEditsDialog
        open={dialog === "retranscribe"}
        onOpenChange={closeDialog}
        returnFocus={returnFocus || undefined}
        transcribe={transcribe}
        retry={{ speakerModelId: retranscribeWith }}
      />
      <ConfirmDialog
        open={dialog === "remove-file"}
        onOpenChange={closeDialog}
        returnFocus={focusAfterDialog(removeFile.data?.cleanupError)}
        icon={FileRemoveIcon}
        title={`Remove the saved copy of “${item.title}”?`}
        description="This permanently deletes Movo’s saved copy to free up space. The transcript and its exports stay available, but playback and transcribing again will not. Your original imported file stays where it is."
        keep="Keep saved copy"
        confirm="Remove saved copy"
        pending="Removing…"
        busy={removeFile.isPending}
        error={removeFile.error?.message ?? null}
        onConfirm={() => removeFile.mutate(undefined, { onSuccess: () => setDialog(null) })}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={closeDialog}
        returnFocus={focusAfterDialog(remove.data?.cleanupError)}
        icon={Delete02Icon}
        title={`Delete “${item.title}”?`}
        description="This permanently deletes Movo’s saved copy, its transcript and linked download history. Your original imported file stays where it is."
        keep="Keep recording"
        confirm="Delete permanently"
        pending="Deleting…"
        severity="permanent"
        busy={remove.isPending}
        error={remove.error?.message ?? null}
        onConfirm={() => remove.mutate()}
      />
      <CleanupNotice
        cleanupError={removeFile.data?.cleanupError}
        title="Saved copy removed"
        acknowledge="Close"
        onAcknowledge={() => removeFile.reset()}
      />
      {deletionNotice ? (
        <CleanupNotice
          cleanupError={remove.data?.cleanupError}
          title="Recording deleted"
          acknowledge={deletionNotice.acknowledge}
          onAcknowledge={deletionNotice.onAcknowledge}
        />
      ) : null}
    </>
  );

  return {
    items,
    dialogs,
    copyState: copy.state,
    busy: remove.isPending || removeFile.isPending,
    confirmDelete: openDialog("delete"),
    togglePin,
    pinError: pin.error?.message ?? null,
  };
}

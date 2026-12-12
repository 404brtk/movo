import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { BookOpen01Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Toast } from "@base-ui/react/toast";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { MediaItem } from "../../shared/contracts/media.ts";
import {
  downloadsOptions,
  mediaItemOptions,
  mediaListKey,
  transcriptionOptions,
} from "../lib/api.ts";
import type { TranscriptionActionMutation } from "../lib/transcription-actions.ts";
import { copyFailureMessage } from "../lib/transcript-sharing.ts";
import { useRecordingActions } from "./recording-actions.tsx";
import { useRecordingLanguage } from "./recording-language.tsx";
import { RenameRecordingDialog } from "./rename-recording-dialog.tsx";
import { Button } from "./ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { MenuIcon } from "./menu-icon.tsx";
import type { ChapterContext } from "./chapter-list.tsx";
import { ChapterSheetContent } from "./chapter-sheet.tsx";
import { Sheet } from "./ui/sheet.tsx";

export function RecordingMenu({
  item,
  transcribe,
  chapterContext,
  onTags,
}: {
  item: MediaItem;
  transcribe: TranscriptionActionMutation;
  chapterContext: ChapterContext;
  onTags: () => void;
}) {
  const { t } = useTranslation("recording");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const trigger = useRef<HTMLButtonElement>(null);
  const [renaming, setRenaming] = useState(false);
  const [showChapters, setShowChapters] = useState(false);
  const { add: addToast } = Toast.useToastManager();
  const leaveRecording = async () => {
    await navigate({ to: "/", replace: true });
    queryClient.removeQueries({ queryKey: mediaItemOptions(item.id).queryKey, exact: true });
    queryClient.removeQueries({ queryKey: transcriptionOptions(item.id).queryKey, exact: true });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: mediaListKey }),
      queryClient.invalidateQueries({ queryKey: downloadsOptions.queryKey }),
    ]);
  };
  const { language, view } = useRecordingLanguage();
  const actions = useRecordingActions({
    item,
    translation: language && view ? { language, transcript: view.transcript } : undefined,
    transcribe,
    loadTranscription: true,
    returnFocus: trigger,
    onRename: () => setRenaming(true),
    onTags,
    onDeleted: (deletion) => {
      if (!deletion.cleanupError) void leaveRecording();
    },
    deletionNotice: { acknowledge: t("backToLibrary"), onAcknowledge: () => void leaveRecording() },
  });
  useEffect(() => {
    if (actions.copyState === "copied") addToast({ title: t("copied") });
    if (actions.copyState === "failed")
      addToast({
        title: t("copyError"),
        description: copyFailureMessage(),
        priority: "high",
      });
  }, [actions.copyState, addToast, t]);
  useEffect(() => {
    if (actions.pinError)
      addToast({
        title: item.pinnedAt === null ? t("pinError") : t("unpinError"),
        description: actions.pinError,
        priority: "high",
      });
  }, [actions.pinError, addToast, item.pinnedAt, t]);
  useEffect(() => {
    const renameOnF2 = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        event.key !== "F2" ||
        event.defaultPrevented ||
        (target instanceof HTMLElement &&
          target.closest("input, textarea, [role=dialog], [role=alertdialog]"))
      )
        return;
      event.preventDefault();
      setRenaming(true);
    };
    window.addEventListener("keydown", renameOnF2);
    return () => window.removeEventListener("keydown", renameOnF2);
  }, []);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={trigger}
          render={<Button variant="ghost" size="icon-sm" />}
          aria-label={t("moreActions")}
          disabled={actions.busy}
        >
          <HugeiconsIcon icon={MoreHorizontalIcon} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[236px]">
          <DropdownMenuItem onClick={() => setShowChapters(true)}>
            <MenuIcon icon={BookOpen01Icon} />
            {t("chaptersMenu")}
          </DropdownMenuItem>
          {actions.items}
        </DropdownMenuContent>
      </DropdownMenu>
      <Sheet open={showChapters} onOpenChange={setShowChapters}>
        <ChapterSheetContent context={chapterContext} onPicked={() => setShowChapters(false)} />
      </Sheet>
      <RenameRecordingDialog
        item={item}
        open={renaming}
        onOpenChange={setRenaming}
        returnFocus={trigger}
      />
      {actions.dialogs}
    </>
  );
}

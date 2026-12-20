import { useTranslation } from "react-i18next";
import { useRef, useState } from "react";
import { Cancel01Icon, Upload04Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { mediaToolsOptions } from "../lib/api.ts";
import { formatBytes } from "../lib/format.ts";
import { useDesktopFiles } from "../lib/desktop-media.ts";
import { type ImportEntry, type ImportOutcome, useMediaImport } from "../lib/media-import.ts";
import { MediaDropZone } from "./media-drop-zone.tsx";
import { MediaToolsSetup } from "./media-tools-setup.tsx";
import { Spinner } from "./spinner.tsx";
import { TagsField } from "./tags-field.tsx";
import { Button } from "./ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog.tsx";
import { Switch } from "./ui/switch.tsx";

function ImportRow({
  entry,
  importing,
  removable,
  onRemove,
}: {
  entry: ImportEntry;
  importing: boolean;
  removable: boolean;
  onRemove: () => void;
}) {
  const { t } = useTranslation("library");
  return (
    <li className="flex min-h-10 items-center gap-3 border-t px-3 py-2 first:border-t-0">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium">{entry.file.name}</p>
        {entry.error ? (
          <p className="mt-0.5 text-xs/[17px] wrap-anywhere text-destructive">
            {entry.error.message}
          </p>
        ) : null}
      </div>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {formatBytes(entry.file.size)}
      </span>
      {importing ? (
        <Spinner />
      ) : removable ? (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("remove", { name: entry.file.name })}
          onClick={onRemove}
        >
          <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
        </Button>
      ) : null}
    </li>
  );
}

export function ImportMedia() {
  const { t } = useTranslation(["library", "settings"]);
  const [open, setOpen] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [transcribe, setTranscribe] = useState(false);
  const [tagIds, setTagIds] = useState<readonly string[]>([]);
  const chooseFiles = useRef<HTMLButtonElement>(null);
  const tools = useQuery(mediaToolsOptions);
  const queue = useMediaImport();
  const changeOpen = (next: boolean) => {
    if (queue.pending) return;
    setOpen(next);
    if (next) setShowTools(tools.data?.ffprobe.state !== "ready");
  };
  const desktop = useDesktopFiles(queue.pending, queue.add, () => changeOpen(true));
  const count = queue.entries.length;
  const progress =
    queue.position > 0
      ? t("importProgress", { current: queue.position, total: queue.total })
      : t("importing");
  const finish = (outcome: ImportOutcome) => {
    if (outcome === "imported") setOpen(false);
    if (outcome === "toolsMissing") setShowTools(true);
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger render={<Button />} disabled={tools.isPending} data-import-trigger="">
        <HugeiconsIcon icon={Upload04Icon} data-icon="inline-start" aria-hidden="true" />
        {t("importFiles")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[520px]" showCloseButton={!queue.pending}>
        <DialogHeader>
          <DialogTitle>{t("importFiles")}</DialogTitle>
        </DialogHeader>
        <div className="px-5 pt-3.5">
          <MediaDropZone
            ref={chooseFiles}
            disabled={queue.pending}
            onFiles={queue.add}
            onChoose={desktop.choose}
            nativeDragging={desktop.dragging}
          />
          {desktop.error ? (
            <p role="alert" className="mt-3 text-[13px]/5 text-destructive">
              {desktop.error}
            </p>
          ) : null}
          {count > 0 ? (
            <>
              <ul
                aria-label={t("files")}
                className="mt-4 max-h-60 overflow-y-auto rounded-[10px] bg-subtle shadow-[inset_0_0_0_1px_var(--color-border)]"
              >
                {queue.entries.map((entry) => (
                  <ImportRow
                    key={entry.id}
                    entry={entry}
                    importing={entry.id === queue.currentId}
                    removable={!queue.pending}
                    onRemove={() => queue.remove(entry)}
                  />
                ))}
              </ul>
              <div className="mt-4 grid grid-cols-1 items-center gap-x-4 gap-y-1.5 sm:grid-cols-[auto_1fr] sm:gap-y-3">
                <span className="text-[12.5px] font-medium text-muted-foreground">
                  {t("transcript")}
                </span>
                <div className="flex items-center gap-2.5 text-[13px]">
                  <Switch
                    id="import-transcribe"
                    checked={transcribe}
                    disabled={queue.pending}
                    onCheckedChange={setTranscribe}
                  />
                  <label htmlFor="import-transcribe">{t("transcribeAfterImport")}</label>
                </div>
                <span className="text-[12.5px] font-medium text-muted-foreground">{t("tags")}</span>
                <TagsField
                  id="import-tags"
                  value={tagIds}
                  disabled={queue.pending}
                  onChange={setTagIds}
                />
              </div>
            </>
          ) : null}
          {showTools ? (
            <MediaToolsSetup
              className="mt-4 rounded-xl p-4 shadow-[inset_0_0_0_1px_var(--color-border)]"
              readyMessage={t("settings:importReady")}
              onClose={() => {
                setShowTools(false);
                chooseFiles.current?.focus();
              }}
            />
          ) : null}
          <output className="sr-only">{queue.pending ? progress : ""}</output>
          {queue.error ? (
            <p role="alert" className="mt-3 text-[13px]/5 wrap-anywhere text-destructive">
              {queue.error.message}
            </p>
          ) : null}
        </div>
        <DialogFooter className="sm:justify-between">
          <p className="text-xs text-muted-foreground">{t("fileSizeLimit")}</p>
          <div className="flex justify-end gap-2">
            {queue.pending ? (
              <Button variant="ghost" onClick={queue.cancel}>
                {t("cancel")}
              </Button>
            ) : (
              <DialogClose render={<Button variant="ghost" />}>{t("cancel")}</DialogClose>
            )}
            <Button
              aria-busy={queue.pending}
              disabled={count === 0 || queue.pending}
              onClick={() => queue.start({ transcribe, tagIds }, finish)}
            >
              {queue.pending ? (
                <Spinner />
              ) : (
                <HugeiconsIcon icon={Upload04Icon} data-icon="inline-start" aria-hidden="true" />
              )}
              {queue.pending ? progress : count > 1 ? t("importAll", { count }) : t("import")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

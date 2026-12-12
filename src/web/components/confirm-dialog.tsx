import { jobError } from "../lib/errors.ts";
import { useTranslation } from "react-i18next";
import { type RefObject, useRef } from "react";
import { RefreshIcon } from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import type {
  TranscriptionAction,
  TranscriptionActionMutation,
} from "../lib/transcription-actions.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { Spinner } from "./spinner.tsx";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "./ui/alert-dialog.tsx";
import { Button } from "./ui/button.tsx";

export function ConfirmDialog({
  open,
  onOpenChange,
  returnFocus,
  icon,
  title,
  description,
  keep,
  confirm,
  pending,
  busy,
  error,
  severity = "soft",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus?: RefObject<HTMLElement | null> | false | undefined;
  icon: IconSvgElement;
  title: string;
  description: string;
  keep: string;
  confirm: string;
  pending: string;
  busy: boolean;
  error: string | null;
  severity?: "soft" | "permanent";
  onConfirm: () => void;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <AlertDialogContent finalFocus={returnFocus}>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <AccentIcon icon={icon} size={26} tone="danger" />
          </AlertDialogMedia>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <p role="alert" className="mt-3 text-[13px]/5 wrap-anywhere text-destructive">
            {error}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{keep}</AlertDialogCancel>
          <Button
            variant={severity === "permanent" ? "danger" : "destructive"}
            aria-busy={busy}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? <Spinner /> : null}
            {busy ? pending : confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ReplaceWithModelDialog({
  open,
  onOpenChange,
  title,
  description,
  confirm,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirm: string;
  busy: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation("common");
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <Button disabled={busy} aria-busy={busy} onClick={onConfirm}>
            {busy ? <Spinner /> : null}
            {confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ReplaceEditsDialog({
  open,
  onOpenChange,
  returnFocus,
  transcribe,
  retry = "retry",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus?: RefObject<HTMLElement | null> | undefined;
  transcribe: TranscriptionActionMutation;
  retry?: TranscriptionAction;
}) {
  const { t } = useTranslation("common");
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      returnFocus={returnFocus}
      icon={RefreshIcon}
      title={t("replaceEdits")}
      description={t("replaceDescription")}
      keep={t("keep")}
      confirm={t("retry")}
      pending={t("starting")}
      busy={transcribe.isPending}
      error={transcribe.error?.message ?? null}
      onConfirm={() => transcribe.mutate(retry, { onSuccess: () => onOpenChange(false) })}
    />
  );
}

export function CleanupNotice({
  cleanupError,
  title,
  acknowledge,
  onAcknowledge,
}: {
  cleanupError: string | undefined;
  title: string;
  acknowledge: string;
  onAcknowledge: () => void;
}) {
  const acknowledgeButton = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog
      open={Boolean(cleanupError)}
      onOpenChange={(next) => {
        if (!next) onAcknowledge();
      }}
    >
      <AlertDialogContent initialFocus={acknowledgeButton}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription aria-live="polite">
            {cleanupError ? jobError(cleanupError) : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button ref={acknowledgeButton} onClick={onAcknowledge}>
            {acknowledge}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

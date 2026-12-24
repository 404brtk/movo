import { useTranslation } from "react-i18next";
import { useState } from "react";
import { AudioWave01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import {
  captureStatusOptions,
  captureSupportOptions,
  useCaptureStatus,
  useStartingCapture,
} from "../lib/desktop-capture.ts";
import { CaptureSetup, useBeginCapture } from "./capture-setup.tsx";
import { Button } from "./ui/button.tsx";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "./ui/dialog.tsx";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip.tsx";

function CaptureDialog({
  systemPausesPlayback,
  onClose,
}: {
  systemPausesPlayback: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation("library");
  const capture = useBeginCapture();
  return (
    <CaptureSetup
      capture={capture}
      systemPausesPlayback={systemPausesPlayback}
      title={<DialogTitle>{t("capture.title")}</DialogTitle>}
      cancel={
        <DialogClose render={<Button variant="ghost" />} disabled={capture.start.isPending}>
          {t("cancel")}
        </DialogClose>
      }
      onStarted={onClose}
      onClose={onClose}
    />
  );
}

export function CaptureAudio() {
  const { t } = useTranslation("library");
  const [open, setOpen] = useState(false);
  const support = useQuery(captureSupportOptions);
  const status = useCaptureStatus();
  const label = (
    <>
      <HugeiconsIcon icon={AudioWave01Icon} data-icon="inline-start" aria-hidden="true" />
      {t("capture.button")}
    </>
  );
  const statusFailed = useQuery(captureStatusOptions).isError;
  const starting = useStartingCapture();
  const unavailableReason = support.data?.unavailable;
  const unavailable = unavailableReason
    ? t(`capture.unavailable.${unavailableReason}`)
    : support.isError
      ? t("capture.supportFailed")
      : statusFailed
        ? t("capture.statusFailed", { ns: "common" })
        : null;
  if (unavailable) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            render={<Button variant="outline" disabled focusableWhenDisabled />}
            aria-description={unavailable}
          >
            {label}
          </TooltipTrigger>
          <TooltipContent side="bottom">{unavailable}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || !starting) setOpen(next);
      }}
    >
      <DialogTrigger
        render={<Button variant="outline" />}
        disabled={!support.isSuccess || status?.state !== "idle"}
      >
        {label}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[520px]">
        {support.data ? (
          <CaptureDialog
            systemPausesPlayback={support.data.systemPausesPlayback}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

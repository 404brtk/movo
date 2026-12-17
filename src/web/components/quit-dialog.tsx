import { Logout03Icon } from "@hugeicons/core-free-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Activity } from "../../shared/contracts/activity.ts";
import { activityOptions } from "../lib/api.ts";
import { useCaptureStatus } from "../lib/desktop-capture.ts";
import { type CloseChoice, closeWindow, useCloseRequests } from "../lib/desktop-closing.ts";
import { desktopPreferencesOptions } from "../lib/desktop-preferences.ts";
import { AccentIcon } from "./accent-icon.tsx";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "./ui/alert-dialog.tsx";
import { Button } from "./ui/button.tsx";
import { Checkbox } from "./ui/checkbox.tsx";

const activityWaitMs = 250;

const delay = (milliseconds: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });

const workKinds = [
  "transcriptions",
  "downloads",
  "translations",
  "corrections",
] as const satisfies readonly (keyof Activity)[];

function RunningWork({ activity }: { activity: Activity | undefined }) {
  const { t, i18n } = useTranslation("common");
  const capture = useCaptureStatus();
  const unknown = !activity || !capture;
  const work = [
    ...(capture && capture.state !== "idle" ? [t("quit.capture")] : []),
    ...(activity
      ? workKinds
          .filter((kind) => activity[kind] > 0)
          .map((kind) => t(`quit.${kind}`, { count: activity[kind] }))
      : []),
  ];
  if (work.length === 0)
    return unknown ? <AlertDialogDescription>{t("quit.unknown")}</AlertDialogDescription> : null;
  const list = new Intl.ListFormat(i18n.resolvedLanguage, { type: "conjunction" }).format(work);
  return (
    <AlertDialogDescription>
      {t("quit.running", { work: list })}
      {unknown ? ` ${t("quit.otherUnknown")}` : ""}
    </AlertDialogDescription>
  );
}

export function QuitDialog() {
  const { t } = useTranslation("common");
  const rememberId = useId();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [remember, setRemember] = useState(false);
  const [requestedAt, setRequestedAt] = useState(0);
  const activity = useQuery({ ...activityOptions, enabled: open });
  const close = useMutation({
    mutationFn: (choice: CloseChoice) => closeWindow(choice, remember),
    onSuccess: () => {
      setOpen(false);
      if (remember)
        void queryClient.invalidateQueries({ queryKey: desktopPreferencesOptions.queryKey });
    },
  });
  useCloseRequests(async () => {
    if (open) return;
    setRequestedAt(Date.now());
    await Promise.race([queryClient.prefetchQuery(activityOptions), delay(activityWaitMs)]);
    setRemember(false);
    close.reset();
    setOpen(true);
  });
  return (
    <AlertDialog open={open} onOpenChange={(next) => !close.isPending && setOpen(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <AccentIcon icon={Logout03Icon} size={26} />
          </AlertDialogMedia>
          <AlertDialogTitle>{t("quit.title")}</AlertDialogTitle>
          <RunningWork
            activity={activity.dataUpdatedAt >= requestedAt ? activity.data : undefined}
          />
        </AlertDialogHeader>
        <div className="mt-4 flex items-center gap-2.5">
          <Checkbox
            id={rememberId}
            checked={remember}
            disabled={close.isPending}
            onCheckedChange={setRemember}
          />
          <label htmlFor={rememberId} className="text-[13px]">
            {t("quit.remember")}
          </label>
        </div>
        {close.isError ? (
          <p role="alert" className="mt-3 text-[13px]/5 text-destructive">
            {t("quit.saveError")}
          </p>
        ) : null}
        <AlertDialogFooter>
          <Button
            variant="outline"
            disabled={close.isPending}
            onClick={() => close.mutate("keepRunning")}
          >
            {t("quit.keepRunning")}
          </Button>
          <Button
            variant="destructive"
            disabled={close.isPending}
            onClick={() => close.mutate("quit")}
          >
            {t("quit.quit")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

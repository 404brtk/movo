import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Download04Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useMatchRoute } from "@tanstack/react-router";
import {
  type ActiveDownload,
  combinedPercent,
  downloadPercent,
  useActiveDownloads,
} from "../lib/active-downloads.ts";
import { mediaListKey } from "../lib/api.ts";
import { unseenRetries } from "../lib/download-view.ts";
import { formatBytes } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";
import { activityButton, activityStatus, failedActivityButton } from "./activity-slot.ts";
import { buttonVariants } from "./ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover.tsx";
import { Progress } from "./ui/progress.tsx";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip.tsx";

const seenKey = "movo.downloads.seenAt";

function readSeenAt() {
  try {
    return Number(localStorage.getItem(seenKey)) || 0;
  } catch {
    return 0;
  }
}

function storeSeenAt() {
  const now = Date.now();
  try {
    localStorage.setItem(seenKey, String(now));
  } catch {
    return now;
  }
  return now;
}

function useDownloadsSeenAt(onDownloads: boolean) {
  const [seenAt, setSeenAt] = useState(readSeenAt);
  useEffect(() => {
    if (!onDownloads) return undefined;
    storeSeenAt();
    return () => setSeenAt(storeSeenAt());
  }, [onDownloads]);
  return seenAt;
}

function ProgressRing({ percent }: { percent: number | null }) {
  return (
    <svg
      viewBox="0 0 14 14"
      aria-hidden="true"
      className={cn("size-3.5 -rotate-90", percent === null && "motion-safe:animate-spin")}
    >
      <circle cx="7" cy="7" r="5.5" fill="none" strokeWidth="2" className="stroke-highlight" />
      <circle
        cx="7"
        cy="7"
        r="5.5"
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray={100}
        strokeDashoffset={100 - (percent ?? 25)}
        className="stroke-primary transition-[stroke-dashoffset] duration-300 ease-snappy"
      />
    </svg>
  );
}

function ActiveDownloadRow({ download, onOpen }: { download: ActiveDownload; onOpen: () => void }) {
  const { t } = useTranslation(["downloads", "common", "settings"]);
  const percent = downloadPercent(download);
  return (
    <li>
      <div className="flex items-baseline gap-3">
        <p className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{download.title}</p>
        <Link
          to={download.place}
          onClick={onOpen}
          className="shrink-0 rounded-sm text-[12.5px] font-medium text-primary-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {download.place === "/settings" ? t("common:settings") : t("title")}
        </Link>
      </div>
      <Progress
        aria-label={t("settings:downloadLabel", { title: download.title })}
        value={percent}
        className="mt-2.5"
      />
      {download.detail ? (
        <p className="mt-1.5 text-xs/[18px] text-muted-foreground tabular-nums">
          {download.detail}
        </p>
      ) : null}
    </li>
  );
}

export function DownloadActivity({
  className,
  interactive = true,
}: {
  className?: string;
  interactive?: boolean;
}) {
  const { t } = useTranslation("downloads");
  const { downloads: all, jobs } = useActiveDownloads();
  const queryClient = useQueryClient();
  const matchRoute = useMatchRoute();
  const onDownloads = Boolean(matchRoute({ to: "/downloads" }));
  const onSettings = Boolean(matchRoute({ to: "/settings" }));
  const seenAt = useDownloadsSeenAt(onDownloads);
  const [open, setOpen] = useState(false);
  const completed = jobs.data
    ?.filter((job) => job.status === "completed")
    .map((job) => job.mediaId)
    .join(",");
  const toRetry = unseenRetries(jobs.data ?? [], seenAt);
  const active = all.filter(
    (download) => !interactive || !(download.place === "/downloads" ? onDownloads : onSettings),
  );
  useEffect(() => {
    if (completed) void queryClient.invalidateQueries({ queryKey: mediaListKey });
  }, [completed, queryClient]);
  if (active.length > 0) {
    const [first] = active;
    const percent = combinedPercent(active);
    const label =
      active.length > 1
        ? t("downloadingCount", { count: active.length })
        : percent !== null
          ? t("downloadingAmount", { amount: `${Math.floor(percent)}%` })
          : first && first.done > 0
            ? t("downloadingAmount", { amount: formatBytes(first.done) })
            : t("downloading");
    const content = (
      <>
        <ProgressRing percent={percent} />
        {label}
      </>
    );
    if (!interactive) return <span className={cn(activityStatus, className)}>{content}</span>;
    if (active.length === 1 && first)
      return (
        <Link to={first.place} className={cn(activityButton, className)}>
          {content}
        </Link>
      );
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className={cn(activityButton, className)}>{content}</PopoverTrigger>
        <PopoverContent
          align="end"
          aria-label={t("active")}
          className="max-h-[calc(var(--available-height)-0.5rem)] w-80 [scrollbar-width:thin] gap-4 overflow-y-auto overscroll-contain"
        >
          <ul className="flex flex-col gap-4">
            {active.map((download) => (
              <ActiveDownloadRow
                key={download.key}
                download={download}
                onOpen={() => setOpen(false)}
              />
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    );
  }
  if (!interactive || onDownloads) return null;
  if (toRetry > 0)
    return (
      <Link
        to="/downloads"
        aria-label={t("toRetry", { count: toRetry })}
        className={cn(failedActivityButton, className)}
      >
        <HugeiconsIcon icon={Download04Icon} size={16} aria-hidden="true" />
        {t("retryCount", { count: toRetry })}
      </Link>
    );
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Link
              to="/downloads"
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon-sm" }),
                "-mr-1.5",
                className,
              )}
            />
          }
          aria-label={t("title")}
        >
          <HugeiconsIcon icon={Download04Icon} aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="bottom">{t("title")}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

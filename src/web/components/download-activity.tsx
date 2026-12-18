import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Download04Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useMatchRoute } from "@tanstack/react-router";
import { downloadsOptions, mediaListKey } from "../lib/api.ts";

import { downloadProgress, isActiveDownload, unseenRetries } from "../lib/download-view.ts";
import { formatBytes } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";
import { activityButton, failedActivityButton } from "./activity-slot.ts";
import { buttonVariants } from "./ui/button.tsx";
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

export function DownloadActivity({ className }: { className?: string }) {
  const { t } = useTranslation("downloads");
  const jobs = useQuery(downloadsOptions);
  const queryClient = useQueryClient();
  const matchRoute = useMatchRoute();
  const onDownloads = Boolean(matchRoute({ to: "/downloads" }));
  const seenAt = useDownloadsSeenAt(onDownloads);
  const completed = jobs.data
    ?.filter((job) => job.status === "completed")
    .map((job) => job.mediaId)
    .join(",");
  const active = jobs.data?.filter(isActiveDownload) ?? [];
  const toRetry = unseenRetries(jobs.data ?? [], seenAt);
  const running = active.find((job) => job.status === "running");
  const progress = running ? downloadProgress(running) : null;
  const receivedBytes = running?.downloadedBytes ?? 0;
  useEffect(() => {
    if (completed) void queryClient.invalidateQueries({ queryKey: mediaListKey });
  }, [completed, queryClient]);
  if (onDownloads) return null;
  if (active.length > 0)
    return (
      <Link to="/downloads" className={cn(activityButton, className)}>
        <svg
          viewBox="0 0 14 14"
          aria-hidden="true"
          className={cn("size-3.5 -rotate-90", progress === null && "motion-safe:animate-spin")}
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
            strokeDashoffset={100 - (progress ?? 25)}
            className="stroke-primary transition-[stroke-dashoffset] duration-300 ease-snappy"
          />
        </svg>
        {t("downloading")}
        {progress === null
          ? receivedBytes > 0
            ? ` · ${formatBytes(receivedBytes)}`
            : ""
          : ` · ${Math.floor(progress)}%`}
      </Link>
    );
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

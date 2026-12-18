import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  activeInstallationPhases,
  type ToolDownload,
  type ToolInstallation,
} from "../../shared/contracts/media-tools.ts";
import { activeModelPhases } from "../../shared/contracts/models.ts";
import { downloadsOptions, mediaToolsOptions, modelsOptions, ytdlpOptions } from "./api.ts";
import { downloadProgress, downloadTitle, isActiveDownload } from "./download-view.ts";
import { formatByteProgress, formatBytes } from "./format.ts";

export type ActiveDownload = {
  key: string;
  title: string;
  place: "/downloads" | "/settings";
  done: number;
  total: number | null;
  detail: string;
};

export const downloadPercent = (download: Pick<ActiveDownload, "done" | "total">) =>
  download.total ? Math.min(100, (download.done / download.total) * 100) : null;

export function combinedPercent(downloads: readonly ActiveDownload[]) {
  if (downloads.some((download) => download.total === null)) return null;
  const total = downloads.reduce((sum, download) => sum + (download.total ?? 0), 0);
  const done = downloads.reduce((sum, download) => sum + download.done, 0);
  return total > 0 ? Math.min(100, (done / total) * 100) : null;
}

function toolDownload(
  key: string,
  title: string,
  status: { download: ToolDownload | null; installation: ToolInstallation } | undefined,
  installing: string,
): ActiveDownload[] {
  if (!status || !activeInstallationPhases.includes(status.installation.phase)) return [];
  const total = status.download?.bytes ?? null;
  const downloading = status.installation.phase === "downloading" && total !== null;
  return [
    {
      key,
      title,
      place: "/settings",
      done: downloading ? status.installation.downloadedBytes : 0,
      total: downloading ? total : null,
      detail: downloading
        ? formatByteProgress(status.installation.downloadedBytes, total)
        : installing,
    },
  ];
}

export function useActiveDownloads() {
  const { t } = useTranslation("settings");
  const jobs = useQuery(downloadsOptions);
  const media = useQuery(mediaToolsOptions);
  const ytdlp = useQuery(ytdlpOptions);
  const models = useQuery(modelsOptions);
  const jobDownloads = (jobs.data ?? []).filter(isActiveDownload).map((job): ActiveDownload => {
    const percent = downloadProgress(job);
    return {
      key: `job:${job.id}`,
      title: downloadTitle(job),
      place: "/downloads",
      done: job.downloadedBytes,
      total: percent === null ? null : job.totalBytes,
      detail:
        percent !== null && job.totalBytes !== null
          ? formatByteProgress(job.downloadedBytes, job.totalBytes)
          : job.downloadedBytes > 0
            ? formatBytes(job.downloadedBytes)
            : "",
    };
  });
  const modelDownloads = (models.data?.models ?? [])
    .filter((model) => activeModelPhases.includes(model.installation.phase))
    .map((model): ActiveDownload => {
      const { phase, downloadedBytes } = model.installation;
      return {
        key: `model:${model.id}`,
        title: model.name,
        place: "/settings",
        done: phase === "downloading" ? downloadedBytes : 0,
        total: phase === "downloading" ? model.bytes : null,
        detail:
          phase === "downloading"
            ? formatByteProgress(downloadedBytes, model.bytes)
            : t(phase === "checking" ? "checkingCache" : "verifying"),
      };
    });
  return {
    downloads: [
      ...toolDownload("media-tools", "FFmpeg", media.data, t("installingTool", { name: "FFmpeg" })),
      ...modelDownloads,
      ...toolDownload("ytdlp", "yt-dlp", ytdlp.data, t("installingTool", { name: "yt-dlp" })),
      ...jobDownloads,
    ],
    jobs,
  };
}

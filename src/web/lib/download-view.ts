import i18n from "../i18n.ts";
import { type DownloadJob, getDownloadPreset } from "../../shared/contracts/downloads.ts";
import type { StatusTone } from "./status-tone.ts";
import { formatByteProgress, formatBytes } from "./format.ts";

export const isActiveDownload = (job: DownloadJob) =>
  job.status === "queued" || job.status === "running";

export const unseenRetries = (jobs: readonly DownloadJob[], seenAt: number) =>
  jobs.filter(
    (job) => (job.status === "failed" || job.status === "interrupted") && job.updatedAt > seenAt,
  ).length;

export const downloadTitle = (job: DownloadJob) =>
  job.title ?? job.url.replace(/^https?:\/\/(www\.)?/u, "");

export function describePreset(job: DownloadJob) {
  const preset = getDownloadPreset(job.preset);
  const quality =
    preset.maxHeight === null
      ? i18n.t("downloads:bestAvailable")
      : i18n.t("downloads:upTo", { height: preset.maxHeight });
  return `${i18n.t(`downloads:${preset.kind}`)} · ${quality}`;
}

export function downloadProgress(job: DownloadJob) {
  if (job.status !== "running" || job.phase !== "downloading" || job.totalBytes === null)
    return null;
  return Math.min(100, (job.downloadedBytes / job.totalBytes) * 100);
}

function receivedBytes(job: DownloadJob) {
  if (job.totalBytes !== null)
    return ` · ${formatByteProgress(job.downloadedBytes, job.totalBytes)}`;
  return job.downloadedBytes > 0 ? ` · ${formatBytes(job.downloadedBytes)}` : "";
}

interface DownloadState {
  tone: StatusTone;
  label: string;
}

const settledTones = {
  queued: "idle",
  completed: "success",
  failed: "danger",
  cancelled: "idle",
  interrupted: "warning",
} satisfies Record<Exclude<DownloadJob["status"], "running">, StatusTone>;

export function describeDownload(job: DownloadJob): DownloadState {
  if (job.status !== "running")
    return { tone: settledTones[job.status], label: i18n.t(`downloads:status.${job.status}`) };
  return {
    tone: "active",
    label:
      job.phase === "downloading"
        ? `${i18n.t("downloads:downloading")}${receivedBytes(job)}`
        : i18n.t(`downloads:phase.${job.phase}`),
  };
}

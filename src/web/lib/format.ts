import i18n from "../i18n.ts";
import type { TranscriptionDevice } from "../../shared/contracts/transcriptions.ts";

export { formatDuration } from "../../shared/duration.ts";

const byteUnits = ["B", "KiB", "MiB", "GiB"] as const;
const byteExponent = (bytes: number) =>
  bytes < 1024 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), byteUnits.length - 1);
const formatScaled = (bytes: number, exponent: number) =>
  new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1, useGrouping: false }).format(
    bytes / 1024 ** exponent,
  );

export function formatBytes(bytes: number) {
  const exponent = byteExponent(bytes);
  return `${formatScaled(bytes, exponent)} ${byteUnits[exponent]}`;
}

export function formatByteProgress(bytes: number, totalBytes: number) {
  const exponent = byteExponent(totalBytes);
  return i18n.t("byteProgress", {
    done: formatScaled(bytes, exponent),
    total: formatScaled(totalBytes, exponent),
    unit: byteUnits[exponent],
  });
}

export const formatSourceHost = (url: string) =>
  URL.parse(url)?.hostname.replace(/^www\./u, "") ?? null;

export const formatToolVersion = (version: string) =>
  /^n?(\d+(?:\.\d+)+)/u.exec(version)?.[1] ?? i18n.t("devBuild");

const backendNames: Record<string, string> = {
  cpu: "CPU",
  cuda: "CUDA",
  metal: "Metal",
  rocm: "ROCm",
  vulkan: "Vulkan",
};

export const formatDevice = (device: TranscriptionDevice) =>
  `${device.name} (${backendNames[device.backend] ?? device.backend})`;

export function formatDay(timestamp: number, now = Date.now()) {
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  if (timestamp >= startOfToday) return i18n.t("today");
  const yesterday = new Date(startOfToday);
  if (timestamp >= yesterday.setDate(yesterday.getDate() - 1)) return i18n.t("yesterday");
  return new Intl.DateTimeFormat(i18n.resolvedLanguage === "en" ? "en-GB" : i18n.language, {
    day: "numeric",
    month: "short",
  }).format(timestamp);
}

import i18n from "../i18n.ts";
import type { LibraryItem, LibraryQuery, LibrarySort } from "../../shared/contracts/library.ts";
import { formatBytes, formatDuration } from "./format.ts";

const dayInMs = 86_400_000;
const startOfDay = (timestamp: number) => new Date(timestamp).setHours(0, 0, 0, 0);
const sameYear = (first: number, second: number) =>
  new Date(first).getFullYear() === new Date(second).getFullYear();

function startOfLastSevenDays(now: number) {
  const day = new Date(startOfDay(now));
  day.setDate(day.getDate() - 6);
  return day.getTime();
}

function daysSince(timestamp: number, now: number) {
  return Math.round((startOfDay(now) - startOfDay(timestamp)) / dayInMs);
}

export function formatImportDay(timestamp: number, now = Date.now()) {
  const daysAgo = daysSince(timestamp, now);
  if (daysAgo <= 0) return i18n.t("today");
  if (daysAgo === 1) return i18n.t("yesterday");
  const date = new Date(timestamp);
  const month = new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: "short" }).format(date);
  const day = `${date.getDate()} ${month}`;
  return sameYear(timestamp, now) ? day : `${day} ${date.getFullYear()}`;
}

export function formatDayAndTime(timestamp: number, separator = ", ", now = Date.now()) {
  const day = formatImportDay(timestamp, now);
  const relative = daysSince(timestamp, now) <= 1;
  const clock = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `${relative ? day.toLocaleLowerCase(i18n.resolvedLanguage) : day}${separator}${clock.format(timestamp)}`;
}

function periodId(timestamp: number, now: number) {
  if (timestamp >= startOfLastSevenDays(now)) return "recent";
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth()}`;
}

export function importPeriod(timestamp: number, now = Date.now()) {
  if (periodId(timestamp, now) === "recent") return i18n.t("library:recent");
  const currentYear = sameYear(timestamp, now);
  const month = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    month: "long",
    year: currentYear ? undefined : "numeric",
  }).format(timestamp);
  return currentYear && new Date(timestamp).getMonth() === new Date(now).getMonth()
    ? i18n.t("library:earlier", { month })
    : month;
}

export function groupByImportPeriod<Item extends { importedAt: number }>(
  items: readonly Item[],
  now = Date.now(),
) {
  const groups: { id: string; label: string; items: Item[] }[] = [];
  for (const item of items) {
    const id = periodId(item.importedAt, now);
    const current = groups.at(-1);
    if (current?.id === id) current.items.push(item);
    else groups.push({ id, label: importPeriod(item.importedAt, now), items: [item] });
  }
  return groups;
}

export function groupLibraryItems(
  items: readonly LibraryItem[],
  sort: LibrarySort,
  now = Date.now(),
): { id: string; label: string | null; items: readonly LibraryItem[] }[] {
  const pinned = items.filter((item) => item.pinnedAt !== null);
  const others = items.filter((item) => item.pinnedAt === null);
  const datedGroups = sort === "newest" || sort === "oldest";
  const otherGroups = datedGroups
    ? groupByImportPeriod(others, now)
    : others.length > 0
      ? [{ id: "other", label: pinned.length > 0 ? i18n.t("library:other") : null, items: others }]
      : [];
  return pinned.length > 0
    ? [{ id: "pinned", label: i18n.t("library:pinned"), items: pinned }, ...otherGroups]
    : otherGroups;
}

export const canStartTranscription = (item: LibraryItem) =>
  (item.transcription === "none" || item.transcription === "stopped") &&
  item.fileRemovedAt === null;

export function describeMedia(item: LibraryItem, { detailed }: { detailed: boolean }) {
  return [
    formatDuration(item.durationSeconds),
    detailed
      ? item.fileRemovedAt === null
        ? formatBytes(item.byteSize)
        : i18n.t("library:removed")
      : null,
    formatImportDay(item.importedAt),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function describeNoMatches({ q, kind, transcript, tags }: LibraryQuery) {
  const type = i18n.t(`library:noMatchType.${kind ?? "all"}.${transcript ?? "all"}`);
  const query = q?.trim();
  if (!query)
    return {
      title: i18n.t("library:noFilterMatch", { type }),
      description: i18n.t("library:hints.clear"),
    };
  const hint = kind ?? (transcript ? "transcript" : tags ? "tags" : "query");
  return {
    title: i18n.t("library:noQueryMatch", { type, query }),
    description: i18n.t(`library:hints.${hint}`),
  };
}

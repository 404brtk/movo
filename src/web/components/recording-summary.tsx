import { EditorShortcuts } from "./editor-shortcuts.tsx";
import { jobError } from "../lib/errors.ts";
import i18n from "../i18n.ts";
import { useTranslation } from "react-i18next";
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  Add01Icon,
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  Cancel01Icon,
  Copy01Icon,
  Delete02Icon,
  Edit02Icon,
  MoreHorizontalIcon,
  Plug01Icon,
  RefreshIcon,
  TextAlignLeftIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Toast } from "@base-ui/react/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { formatMoment, parseMoment, summaryGist, timedLines } from "../../shared/chapters.ts";
import {
  maxKeyPoints,
  type OverviewScope,
  type RecordingOverview,
  type RecordingSummary as Summary,
} from "../../shared/contracts/overview.ts";
import { translationActive, type TranslatedSummary } from "../../shared/contracts/translations.ts";
import {
  defaultModelOptions,
  deleteSummary,
  editSummary,
  editTranslatedSummary,
  overviewOptions,
  resumeTranslation,
  retryTranslatedSummary,
  stopOverview,
  translationOptions,
  translationsOptions,
  writeOverview,
} from "../lib/api.ts";
import { formatDay } from "../lib/format.ts";
import { focusOnMount } from "../lib/match-stepper.ts";
import { useOverviewChange, useSummaryExpanded } from "../lib/overview.ts";
import { copyFailureMessage } from "../lib/transcript-sharing.ts";
import { cn } from "../lib/utils.ts";
import { ConfirmDialog, ReplaceWithModelDialog } from "./confirm-dialog.tsx";
import { translatedBy } from "./language-menu.tsx";
import { MenuIcon } from "./menu-icon.tsx";
import { useRecordingLanguage } from "./recording-language.tsx";
import { Spinner } from "./spinner.tsx";
import { Button, buttonVariants } from "./ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { Input } from "./ui/input.tsx";
import { Skeleton } from "./ui/skeleton.tsx";

const leadClassName = "text-lg/7 tracking-[-0.012em] text-muted-foreground sm:text-xl/[31px]";
const revealOnHover =
  "transition-opacity duration-150 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/summary:opacity-100 [@media(hover:hover)]:group-focus-within/summary:opacity-100 [@media(hover:hover)]:group-has-data-popup-open/summary:opacity-100";

export interface SummaryContext {
  mediaId: string;
  durationMs: number;
  language: string | null;
  positionMs: number | undefined;
  onSeek: ((milliseconds: number) => void) | undefined;
}

function staleNotice(stale: NonNullable<RecordingOverview["stale"]>) {
  if (stale.reason === "transcribed-again") return i18n.t("recording:transcribedAgain");
  if (stale.reason === "unverified") return i18n.t("recording:possiblyChanged");
  return stale.places === null
    ? i18n.t("recording:changed")
    : i18n.t("recording:changedPlaces", { count: stale.places });
}

const summaryText = (summary: Pick<Summary, "text" | "keyPoints">) =>
  [
    summary.text,
    ...(summary.keyPoints.length > 0
      ? ["", i18n.t("recording:keyPoints"), timedLines(summary.keyPoints)]
      : []),
  ].join("\n");

function SummaryLabel({ labelId, children }: { labelId: string; children?: ReactNode }) {
  const { t } = useTranslation("recording");
  return (
    <div className="mb-1.5 flex h-6 items-center gap-2 text-xs font-medium text-muted-foreground">
      <h2 id={labelId}>{t("summary")}</h2>
      <span className="flex-1" />
      {children}
    </div>
  );
}

function Lead({ text, language }: { text: string; language: string | null }) {
  const { gist, rest } = summaryGist(text, language);
  return (
    <p className={cn(leadClassName, "text-pretty wrap-anywhere whitespace-pre-line")}>
      <strong className="font-[550] text-foreground">{gist}</strong>
      {rest ? ` ${rest}` : null}
    </p>
  );
}

function Prompt({
  title,
  children,
  alert = false,
}: {
  title: string;
  children: ReactNode;
  alert?: boolean;
}) {
  return (
    <p
      role={alert ? "alert" : undefined}
      className={cn(leadClassName, "max-w-[36rem] text-pretty")}
    >
      {alert ? (
        <HugeiconsIcon
          icon={AlertCircleIcon}
          aria-hidden="true"
          className="mr-2 inline size-[18px] align-[-3px] text-destructive"
        />
      ) : null}
      <strong className="font-[550] text-foreground">{title}</strong> {children}
    </p>
  );
}

function useSummaryHeights() {
  const [heights, setHeights] = useState<{ preview: number; full: number; clipped: boolean }>();
  const measure = useCallback((element: HTMLDivElement | null) => {
    const lead = element?.firstElementChild;
    if (!element || !(lead instanceof HTMLParagraphElement)) return undefined;
    const update = () => {
      const leadHeight = lead.offsetHeight;
      const previewLimit = 3 * Number.parseFloat(getComputedStyle(lead).lineHeight);
      const preview = Math.min(leadHeight, previewLimit);
      const full = element.offsetHeight;
      const clipped = leadHeight > preview;
      setHeights((previous) =>
        previous?.preview === preview && previous.full === full && previous.clipped === clipped
          ? previous
          : { preview, full, clipped },
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(lead);
    update();
    return () => observer.disconnect();
  }, []);
  return [heights, measure] as const;
}

function KeyPoints({
  summary,
  onSeek,
}: {
  summary: Pick<Summary, "keyPoints">;
  onSeek: ((milliseconds: number) => void) | undefined;
}) {
  const { t } = useTranslation("recording");
  if (summary.keyPoints.length === 0) return null;
  return (
    <div className="pt-5 pb-1">
      <h3 className="mb-1 text-xs font-medium text-muted-foreground">{t("keyPoints")}</h3>
      <ul>
        {summary.keyPoints.map((point) => {
          const time = formatMoment(point.startMs);
          const content = (
            <>
              <span className="text-xs/5 text-muted-foreground tabular-nums">{time}</span>
              <span className="text-base/6 text-pretty wrap-anywhere">{point.text}</span>
            </>
          );
          const rowClassName =
            "-mx-3.5 grid w-[calc(100%+1.75rem)] grid-cols-[52px_1fr] items-baseline rounded-[10px] px-3.5 py-[7px] text-left";
          return (
            <li key={point.startMs}>
              {onSeek ? (
                <button
                  type="button"
                  aria-label={t("jumpToPoint", { time, text: point.text })}
                  className={cn(
                    rowClassName,
                    "cursor-pointer transition-colors duration-150 hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  )}
                  onClick={() => onSeek(point.startMs)}
                >
                  {content}
                </button>
              ) : (
                <div className={rowClassName}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SummaryBody({
  summary,
  language,
  onSeek,
  footer,
}: {
  summary: Pick<Summary, "text" | "keyPoints">;
  language: string | null;
  onSeek: ((milliseconds: number) => void) | undefined;
  footer?: ReactNode;
}) {
  const { t } = useTranslation("recording");
  const [expanded, setExpanded] = useSummaryExpanded();
  const [animate, setAnimate] = useState(false);
  const [heights, measure] = useSummaryHeights();
  const pointsPanel = useRef<HTMLDivElement>(null);
  const points = summary.keyPoints.length;
  const expandable = heights?.clipped || points > 0 || expanded;
  const panelId = useId();
  return (
    <>
      <div
        id={panelId}
        className={cn(
          "relative -mx-5 overflow-hidden",
          animate &&
            (expanded
              ? "motion-safe:[transition:height_220ms_var(--ease-snappy)]"
              : "motion-safe:[transition:height_180ms_var(--ease-snappy)]"),
        )}
        style={heights && { height: expanded ? heights.full : heights.preview }}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget) setAnimate(false);
        }}
      >
        <div ref={measure} className="px-5">
          <Lead text={summary.text} language={language} />
          <div ref={pointsPanel} inert={!expanded}>
            <KeyPoints summary={summary} onSeek={onSeek} />
          </div>
        </div>
        {heights?.clipped ? (
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-x-5 bottom-0 h-10 bg-linear-to-b from-transparent to-background",
              expanded && "opacity-0",
              animate && "motion-safe:[transition:opacity_120ms_var(--ease-snappy)]",
            )}
          />
        ) : null}
      </div>
      {expandable || footer ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2">
          {expandable ? (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={expanded}
              aria-controls={panelId}
              className="-ml-2.5 aria-expanded:bg-transparent aria-expanded:text-muted-foreground aria-expanded:hover:bg-muted aria-expanded:hover:text-foreground"
              onClick={(event) => {
                setAnimate(event.detail > 0 && heights?.preview !== heights?.full);
                setExpanded(!expanded);
                if (!expanded && event.detail === 0)
                  requestAnimationFrame(() =>
                    pointsPanel.current?.querySelector("button")?.focus(),
                  );
              }}
            >
              {expanded ? t("showLess") : t("readMore")}
              {!expanded && points > 0 ? (
                <span className="font-normal opacity-85">
                  · {t("keyPointCount", { count: points })}
                </span>
              ) : null}
              <HugeiconsIcon
                icon={expanded ? ArrowUp01Icon : ArrowDown01Icon}
                aria-hidden="true"
                className="size-3.5"
              />
            </Button>
          ) : null}
          {footer}
        </div>
      ) : null}
    </>
  );
}

function writingMessage(
  writing: NonNullable<RecordingOverview["writing"]>,
  translation: { original: string; follows: string } | null,
) {
  const parts =
    writing.part !== null && writing.parts !== null
      ? i18n.t("recording:part", { part: writing.part, total: writing.parts })
      : null;
  if (!translation)
    return parts ? i18n.t("recording:reading", { parts }) : i18n.t("recording:writing");
  const reading = parts
    ? i18n.t("recording:readingOriginal", { original: translation.original, parts })
    : i18n.t("recording:writingOriginal", { original: translation.original });
  return i18n.t("recording:translationFollows", { reading, language: translation.follows });
}

function WritingState({ message }: { message: string }) {
  return (
    <>
      <output className="flex items-center gap-2 text-[13px]/5 text-muted-foreground">
        <Spinner />
        {message}
      </output>
      <div aria-hidden="true" className="mt-2 grid gap-[17px] py-2">
        {["w-[92%]", "w-full", "w-[58%]"].map((width) => (
          <Skeleton
            key={width}
            className={cn("h-3.5 rounded-full motion-reduce:animate-none", width)}
          />
        ))}
      </div>
    </>
  );
}

function TranslatedSummaryEditor({
  summary,
  onClose,
}: {
  summary: TranslatedSummary;
  onClose: () => void;
}) {
  const { t } = useTranslation("recording");
  const { mediaId, language, nameOf } = useRecordingLanguage();
  const client = useQueryClient();
  const [text, setText] = useState(summary.text);
  const [points, setPoints] = useState(() => summary.keyPoints.map((point) => point.text));
  const save = useMutation({
    mutationFn: () => {
      if (!language) throw new Error(t("chooseTranslation"));
      return editTranslatedSummary(mediaId, language, {
        text: text.trim(),
        keyPoints: points.map((point) => point.trim().replace(/\s+/gu, " ")),
      });
    },
    onSuccess: (view) => {
      client.setQueryData(translationOptions(mediaId, view.language).queryKey, view);
      onClose();
    },
  });
  const hintId = useId();
  const incomplete = !text.trim() || points.some((point) => !point.trim());
  const submit = () => {
    if (!incomplete && !save.isPending) save.mutate();
  };
  const handleKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
    }
  };
  const name = nameOf(language);
  return (
    <form
      aria-label={t("editTranslatedSummary", { language: name })}
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <textarea
        aria-label={t("summary")}
        aria-describedby={hintId}
        ref={focusOnMount}
        value={text}
        onKeyDown={handleKey}
        className="-mx-3.5 field-sizing-content min-h-[93px] resize-none rounded-xl bg-background px-3.5 py-1.5 text-xl/[31px] tracking-[-0.012em] text-foreground shadow-editor outline-none focus-visible:ring-3 focus-visible:ring-ring/20"
        onChange={(event) => setText(event.target.value)}
      />
      <p id={hintId} className="text-xs text-pretty text-muted-foreground">
        {t("translatedSummaryHint", { language: name, original: nameOf(null) })}
      </p>
      {points.length > 0 ? (
        <fieldset className="mt-3 grid gap-1.5">
          <legend className="mb-1.5 text-xs font-medium text-muted-foreground">
            {t("keyPoints")}
          </legend>
          {summary.keyPoints.map((point, index) => (
            <div key={point.startMs} className="flex items-center gap-1.5">
              <span className="w-12 shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatMoment(point.startMs)}
              </span>
              <Input
                onKeyDown={handleKey}
                aria-label={t("keyPoint", { index: index + 1 })}
                value={points[index] ?? ""}
                maxLength={600}
                onChange={(event) =>
                  setPoints(points.map((entry, at) => (at === index ? event.target.value : entry)))
                }
              />
            </div>
          ))}
        </fieldset>
      ) : null}
      {save.isError ? (
        <p role="alert" className="text-[13px]/5 text-destructive">
          {save.error.message}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Button
          type="submit"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          size="sm"
          disabled={save.isPending || incomplete}
          aria-busy={save.isPending}
        >
          {save.isPending ? <Spinner /> : null}
          {t("save")}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {t("cancel")}
        </Button>
        <span className="ml-auto text-xs text-muted-foreground">
          <EditorShortcuts />
        </span>
      </div>
    </form>
  );
}

function useTranslatedSummary() {
  const { t } = useTranslation("recording");
  const { mediaId, language, view, statusOf } = useRecordingLanguage();
  const client = useQueryClient();
  const status = language ? statusOf(language) : undefined;
  const settle = async () => {
    await client.invalidateQueries({ queryKey: translationsOptions(mediaId).queryKey });
  };
  const retry = useMutation({
    mutationFn: () => {
      if (!language) throw new Error(t("chooseTranslation"));
      return retryTranslatedSummary(mediaId, language);
    },
    onSuccess: settle,
  });
  const update = useMutation({
    mutationFn: () => {
      if (!language) throw new Error(t("chooseTranslation"));
      return resumeTranslation(mediaId, language);
    },
    onSuccess: settle,
  });
  const busy = status !== undefined && translationActive(status);
  const translating = busy && (status.scope === "overview" || status.done >= status.total);
  return { language, view, status, retry, update, translating, busy };
}

type DraftPoint = { key: number; startMs: number; time: string; text: string };

function SummaryEditor({
  context,
  summary,
  onClose,
}: {
  context: SummaryContext;
  summary: Summary | null;
  onClose: () => void;
}) {
  const { t } = useTranslation("recording");
  const save = useOverviewChange(context.mediaId, (edit: Parameters<typeof editSummary>[1]) =>
    editSummary(context.mediaId, edit),
  );
  const nextKey = useRef(summary?.keyPoints.length ?? 0);
  const [text, setText] = useState(summary?.text ?? "");
  const [points, setPoints] = useState<DraftPoint[]>(
    () =>
      summary?.keyPoints.map((point, key) => ({
        key,
        startMs: point.startMs,
        time: formatMoment(point.startMs),
        text: point.text,
      })) ?? [],
  );
  const [invalid, setInvalid] = useState<ReadonlySet<number>>(new Set());
  const hintId = useId();
  const errorId = useId();
  const parsedTime = (point: DraftPoint) => {
    const startMs = parseMoment(point.time, point.startMs);
    return startMs !== null && startMs < context.durationMs ? startMs : null;
  };
  const submit = () => {
    const kept = points.filter((point) => point.text.trim());
    const wrong = new Set(
      kept.filter((point) => parsedTime(point) === null).map((point) => point.key),
    );
    setInvalid(wrong);
    if (wrong.size > 0 || !text.trim()) return;
    save.mutate(
      {
        text: text.trim(),
        keyPoints: kept.map((point) => ({
          startMs: parsedTime(point) ?? 0,
          text: point.text.trim().replace(/\s+/gu, " "),
        })),
      },
      { onSuccess: onClose },
    );
  };
  const handleKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
    }
  };
  const update = (key: number, change: Partial<DraftPoint>) =>
    setPoints(points.map((point) => (point.key === key ? { ...point, ...change } : point)));
  const error =
    invalid.size > 0
      ? t("invalidPointTime")
      : !text.trim()
        ? t("missingSummary")
        : (save.error?.message ?? null);
  return (
    <form
      aria-label={t("editSummary")}
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <textarea
        aria-label={t("summary")}
        aria-describedby={hintId}
        ref={focusOnMount}
        value={text}
        onKeyDown={handleKey}
        className="-mx-3.5 field-sizing-content min-h-[93px] resize-none rounded-xl bg-background px-3.5 py-1.5 text-xl/[31px] tracking-[-0.012em] text-foreground shadow-editor outline-none focus-visible:ring-3 focus-visible:ring-ring/20"
        onChange={(event) => setText(event.target.value)}
      />
      <p id={hintId} className="text-xs text-muted-foreground">
        {t("gistHint")}
      </p>
      <fieldset className="mt-3 grid gap-1.5">
        <legend className="mb-1.5 text-xs font-medium text-muted-foreground">
          {t("keyPoints")}
        </legend>
        {points.map((point, index) => (
          <div key={point.key} className="flex items-center gap-1.5">
            <Input
              onKeyDown={handleKey}
              aria-label={t("pointTime", { index: index + 1 })}
              aria-invalid={invalid.has(point.key) || undefined}
              aria-describedby={invalid.has(point.key) ? errorId : undefined}
              inputMode="numeric"
              value={point.time}
              className="w-16 shrink-0 tabular-nums"
              onChange={(event) => update(point.key, { time: event.target.value })}
            />
            <Input
              onKeyDown={handleKey}
              aria-label={t("keyPoint", { index: index + 1 })}
              value={point.text}
              maxLength={300}
              onChange={(event) => update(point.key, { text: event.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("removePoint", { index: index + 1 })}
              onClick={() => setPoints(points.filter((entry) => entry.key !== point.key))}
            >
              <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
            </Button>
          </div>
        ))}
        {points.length < maxKeyPoints ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2.5 w-fit"
            onClick={() => {
              const startMs = Math.round(context.positionMs ?? 0);
              setPoints([
                ...points,
                { key: nextKey.current++, startMs, time: formatMoment(startMs), text: "" },
              ]);
            }}
          >
            <HugeiconsIcon icon={Add01Icon} data-icon="inline-start" aria-hidden="true" />
            {t("addPointAt")} {formatMoment(context.positionMs ?? 0)}
          </Button>
        ) : null}
      </fieldset>
      {error && (invalid.size > 0 || save.isError) ? (
        <p id={errorId} role="alert" className="text-[13px]/5 text-destructive">
          {error}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Button
          type="submit"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          size="sm"
          disabled={save.isPending}
          aria-busy={save.isPending}
        >
          {save.isPending ? <Spinner /> : null}
          {t("save")}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {t("cancel")}
        </Button>
        <span className="ml-auto text-xs text-muted-foreground">
          <EditorShortcuts />
        </span>
      </div>
    </form>
  );
}

export function RecordingSummary({ context }: { context: SummaryContext }) {
  const { t } = useTranslation("recording");
  const { mediaId } = context;
  const { nameOf } = useRecordingLanguage();
  const translated = useTranslatedSummary();
  const translationName = translated.language ? nameOf(translated.language) : null;
  const { add: addToast } = Toast.useToastManager();
  const labelId = useId();
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const overview = useQuery(overviewOptions(mediaId));
  const defaultModel = useQuery(defaultModelOptions);
  const write = useOverviewChange(mediaId, (scope: OverviewScope) => writeOverview(mediaId, scope));
  const stop = useOverviewChange(mediaId, () => stopOverview(mediaId));
  const remove = useOverviewChange(mediaId, () => deleteSummary(mediaId));
  const [editing, setEditing] = useState(false);
  const wasEditing = useRef(false);
  useLayoutEffect(() => {
    if (wasEditing.current && !editing) menuTrigger.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const [dialog, setDialog] = useState<"write" | "delete" | null>(null);
  const data = overview.data;
  if (!data) return null;
  const { summary, chapters, stale } = data;
  const failure = data.failure?.scope === "chapters" ? null : data.failure;
  const writing = data.writing && data.writing.scope !== "chapters" ? data.writing : null;
  const modelName = defaultModel.data?.modelName ?? null;
  const noModel = defaultModel.isSuccess && defaultModel.data === null;
  const startScope: OverviewScope = chapters.length > 0 ? "summary" : "all";
  const writeError = write.error ?? stop.error;
  const copy = () => {
    const copied = translated.language ? translated.view?.summary : summary;
    if (!copied) return;
    navigator.clipboard.writeText(summaryText(copied)).then(
      () => addToast({ title: t("summaryCopied") }),
      () =>
        addToast({
          title: t("copySummaryError"),
          description: copyFailureMessage(),
          priority: "high",
        }),
    );
  };
  const writeAgain = () => {
    if (summary?.source === "edited") setDialog("write");
    else write.mutate("summary");
  };
  const section = (content: ReactNode, label?: ReactNode) => (
    <section aria-labelledby={labelId} className="group/summary pt-2 pb-3">
      <SummaryLabel labelId={labelId}>{label}</SummaryLabel>
      {content}
    </section>
  );
  const closeEditor = () => setEditing(false);
  if (editing)
    return section(
      translated.language && translated.view?.summary ? (
        <TranslatedSummaryEditor summary={translated.view.summary} onClose={closeEditor} />
      ) : (
        <SummaryEditor context={context} summary={summary} onClose={closeEditor} />
      ),
    );
  if (writing)
    return section(
      <WritingState
        message={writingMessage(
          writing,
          translationName ? { original: nameOf(null), follows: translationName } : null,
        )}
      />,
      <Button
        variant="ghost"
        size="sm"
        className="-mr-2.5"
        disabled={stop.isPending}
        onClick={() => stop.mutate(undefined)}
      >
        {t("stop")}
      </Button>,
    );
  const failureLine = failure ? (
    <div role="alert" className={cn("grid grid-cols-[16px_1fr] gap-x-2.5", summary && "mt-4")}>
      <HugeiconsIcon
        icon={AlertCircleIcon}
        aria-hidden="true"
        className="mt-0.5 size-4 text-destructive"
      />
      <p className="text-[15px]/6 text-pretty text-muted-foreground">
        <strong className="font-semibold text-foreground">{t("writingError")}</strong>{" "}
        {jobError(failure.message)}
      </p>
      <Button
        variant="outline"
        size="sm"
        className="col-start-2 mt-3 w-fit"
        disabled={write.isPending || noModel}
        onClick={() =>
          summary ? writeAgain() : write.mutate(failure.scope === "all" ? startScope : "summary")
        }
      >
        <HugeiconsIcon icon={RefreshIcon} data-icon="inline-start" aria-hidden="true" />
        {t("retry")}
      </Button>
    </div>
  ) : null;
  const inlineError = writeError ? (
    <p role="alert" className="mt-3 text-[13px]/5 text-destructive">
      {writeError.message}
    </p>
  ) : null;
  if (summary && translationName && translated.translating)
    return section(
      <WritingState message={t("translatingSummary", { language: translationName })} />,
    );
  if (!summary) {
    const jump = context.onSeek ? t("canJump") : "";
    const saved = translationName
      ? t("savedSummary", { original: nameOf(null), language: translationName })
      : "";
    const kept = chapters.length > 0 ? t("keepChapters", { count: chapters.length }) : "";
    const actionClassName = "mt-3";
    const content = noModel ? (
      <>
        <Prompt title={t("noSummary")}>{t("connectHint")}</Prompt>
        <Link
          to="/settings"
          hash="ask"
          className={buttonVariants({ variant: "outline", size: "sm", className: actionClassName })}
        >
          <HugeiconsIcon icon={Plug01Icon} data-icon="inline-start" aria-hidden="true" />
          {t("connectModel")}
        </Link>
      </>
    ) : failure ? (
      <>
        <Prompt title={t("writingError")} alert>
          {jobError(failure.message)}
        </Prompt>
        <Button
          variant="outline"
          size="sm"
          className={actionClassName}
          disabled={write.isPending}
          aria-busy={write.isPending}
          onClick={() => write.mutate(failure.scope === "all" ? startScope : "summary")}
        >
          {write.isPending ? (
            <Spinner />
          ) : (
            <HugeiconsIcon icon={RefreshIcon} data-icon="inline-start" aria-hidden="true" />
          )}
          {t("retry")}
        </Button>
      </>
    ) : (
      <>
        <Prompt title={t("noSummary")}>
          {chapters.length > 0
            ? t("summaryHint", { jump, kept, saved })
            : t("summaryChaptersHint", { jump, saved })}
        </Prompt>
        <Button
          variant="outline"
          size="sm"
          className={actionClassName}
          aria-busy={write.isPending}
          disabled={write.isPending || defaultModel.isPending}
          onClick={() => write.mutate(startScope)}
        >
          {write.isPending ? (
            <Spinner />
          ) : (
            <HugeiconsIcon icon={TextAlignLeftIcon} data-icon="inline-start" aria-hidden="true" />
          )}
          {chapters.length > 0 ? t("writeSummary") : t("writeSummaryChapters")}
        </Button>
      </>
    );
    return section(
      <div className="pb-1">
        {content}
        {inlineError}
      </div>,
      noModel || !modelName ? null : (
        <Link
          to="/settings"
          hash="ask"
          aria-label={t("changeModel", { model: modelName })}
          className={buttonVariants({
            variant: "ghost",
            size: "sm",
            className: "-mr-2 h-6 rounded-md px-2 text-xs font-normal",
          })}
        >
          {modelName}
        </Link>
      ),
    );
  }
  const shownSummary = translationName ? (translated.view?.summary ?? null) : summary;
  const meta = translationName
    ? translated.status
      ? translatedBy(translated.status)
      : ""
    : summary.source === "edited"
      ? t("editedByYou", { date: formatDay(summary.updatedAt) })
      : `${summary.modelName ?? t("model")} · ${formatDay(summary.updatedAt)}`;
  const summaryError = translationName ? (translated.status?.summaryError ?? null) : null;
  if (translationName && (summaryError || !shownSummary))
    return section(
      <div className="pb-1">
        {summaryError ? (
          <>
            <Prompt title={t("summaryTranslationError", { language: translationName })} alert>
              {t("originalSaved", { original: nameOf(null) })} {jobError(summaryError)}
            </Prompt>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              aria-busy={translated.retry.isPending}
              disabled={translated.retry.isPending}
              onClick={() => translated.retry.mutate()}
            >
              {translated.retry.isPending ? (
                <Spinner />
              ) : (
                <HugeiconsIcon icon={RefreshIcon} data-icon="inline-start" aria-hidden="true" />
              )}
              {t("retry")}
            </Button>
            <p className="mt-2 text-xs text-pretty text-muted-foreground">{t("retryHint")}</p>
          </>
        ) : (
          <>
            <Prompt title={t("noTranslation", { language: translationName })}>
              {t("updateSummary", { original: nameOf(null), language: translationName })}
            </Prompt>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              aria-busy={translated.update.isPending}
              disabled={translated.update.isPending}
              onClick={() => translated.update.mutate()}
            >
              {translated.update.isPending ? (
                <Spinner />
              ) : (
                <HugeiconsIcon icon={RefreshIcon} data-icon="inline-start" aria-hidden="true" />
              )}
              {t("updateLanguage", { language: translationName })}
            </Button>
          </>
        )}
        {(translated.retry.error ?? translated.update.error) ? (
          <p role="alert" className="mt-3 text-[13px]/5 text-destructive">
            {(translated.retry.error ?? translated.update.error)?.message}
          </p>
        ) : null}
      </div>,
      meta ? <span className="font-normal">{meta}</span> : null,
    );
  const translationStale = translationName ? translated.status?.stale?.summary : false;
  return (
    <>
      {section(
        <>
          <SummaryBody
            summary={shownSummary ?? summary}
            language={translated.language ?? context.language}
            onSeek={context.onSeek}
            footer={
              translationStale ? (
                <div className="ml-auto flex items-center gap-3">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
                    {t("originalEdited", { original: nameOf(null) })}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-busy={translated.update.isPending}
                    disabled={translated.update.isPending}
                    onClick={() => translated.update.mutate()}
                  >
                    <HugeiconsIcon icon={RefreshIcon} data-icon="inline-start" aria-hidden="true" />
                    {t("updateLanguage", { language: translationName })}
                  </Button>
                </div>
              ) : stale && !translationName ? (
                <div className="ml-auto flex items-center gap-3">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
                    {staleNotice(stale)}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={write.isPending || noModel}
                    onClick={writeAgain}
                  >
                    <HugeiconsIcon icon={RefreshIcon} data-icon="inline-start" aria-hidden="true" />
                    {t("update")}
                  </Button>
                </div>
              ) : null
            }
          />
          {failureLine}
          {inlineError}
        </>,
        <div className={cn("flex items-center gap-2", revealOnHover)}>
          <span className="font-normal">{meta}</span>
          <DropdownMenu>
            <DropdownMenuTrigger
              ref={menuTrigger}
              render={<Button variant="ghost" size="icon-sm" className="-mr-1.5" />}
              aria-label={t("summaryActions")}
            >
              <HugeiconsIcon icon={MoreHorizontalIcon} aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[208px]">
              <DropdownMenuItem disabled={translated.busy} onClick={() => setEditing(true)}>
                <MenuIcon icon={Edit02Icon} />
                {t("editSummary")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={noModel} onClick={writeAgain}>
                <MenuIcon icon={RefreshIcon} />
                {t("rewrite")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={copy}>
                <MenuIcon icon={Copy01Icon} />
                {t("copySummary")}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                className="mt-1"
                onClick={() => setDialog("delete")}
              >
                <MenuIcon icon={Delete02Icon} />
                {t("deleteSummaryMenu")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>,
      )}
      <ReplaceWithModelDialog
        open={dialog === "write"}
        onOpenChange={(open) => setDialog(open ? "write" : null)}
        title={t("replaceSummary")}
        description={t("replaceSummaryHint", { model: modelName ?? t("theModel") })}
        confirm={t("newSummary")}
        busy={write.isPending}
        onConfirm={() => write.mutate("summary", { onSuccess: () => setDialog(null) })}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
        returnFocus={menuTrigger}
        icon={Delete02Icon}
        title={t("deleteSummaryTitle")}
        description={t("deleteSummaryHint", {
          count: summary.keyPoints.length,
          languages: translated.language ? t("allLanguages") : "",
        })}
        keep={t("cancel")}
        confirm={t("deleteSummary")}
        pending={t("deleting")}
        busy={remove.isPending}
        error={remove.error?.message ?? null}
        severity="permanent"
        onConfirm={() => remove.mutate(undefined, { onSuccess: () => setDialog(null) })}
      />
    </>
  );
}

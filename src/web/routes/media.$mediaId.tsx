import { useTranslation } from "react-i18next";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Add01Icon, InformationCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useLocation, useNavigate } from "@tanstack/react-router";
import { Schema } from "effect";
import { TranslationLanguage } from "../../shared/contracts/languages.ts";
import { maxSearchLength } from "../../shared/contracts/library.ts";
import { detectedLanguage } from "../../shared/translation-languages.ts";
import type { MediaItem } from "../../shared/contracts/media.ts";
import { SpeakerId, type TranscriptionJob } from "../../shared/contracts/transcriptions.ts";
import { AskButton, AskPanel } from "../components/ask-panel.tsx";
import { BackToLibrary } from "../components/back-to-library.tsx";
import { MediaPlayer } from "../components/media-player.tsx";
import { NotFound } from "../components/not-found.tsx";
import {
  RecordingLanguageProvider,
  useRecordingLanguage,
} from "../components/recording-language.tsx";
import { RecordingMenu } from "../components/recording-menu.tsx";
import { SourceLink } from "../components/source-site.tsx";
import { TagChip } from "../components/tag-chip.tsx";
import { RecordingTagsPanel, TagPopover } from "../components/tag-popovers.tsx";
import { useSpeakerFilter } from "../components/speaker-filter.tsx";
import { type HistoryPanel, TranscriptionPanel } from "../components/transcription-panel.tsx";
import { Button } from "../components/ui/button.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { ApiError, mediaItemOptions, overviewOptions, transcriptionOptions } from "../lib/api.ts";
import { chapterRanges } from "../../shared/chapters.ts";
import { ChapterList, type ChapterContext } from "../components/chapter-list.tsx";
import { RecordingSummary } from "../components/recording-summary.tsx";
import { formatBytes, formatDuration } from "../lib/format.ts";
import { useMediaQuery } from "../lib/media-query.ts";
import { SidePanelSwitch } from "../components/side-panel.tsx";
import { useSidePanels } from "../lib/side-panels.ts";
import { cn } from "../lib/utils.ts";
import { searchParams } from "../lib/search-params.ts";
import { chosenSegments } from "../lib/speaker-filter.ts";
import {
  useEditNote,
  type TranscriptionActionMutation,
  useResultDescription,
  useTranscriptionAction,
} from "../lib/transcription-actions.ts";

export const Route = createFileRoute("/media/$mediaId")({
  validateSearch: searchParams(
    Schema.Struct({
      startMs: Schema.optional(
        Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
      ),
      q: Schema.optional(Schema.String.check(Schema.isMaxLength(maxSearchLength))),
      speakers: Schema.optional(Schema.Array(SpeakerId)),
      only: Schema.optional(Schema.Boolean),
      language: Schema.optional(Schema.Union([TranslationLanguage, Schema.Literal("original")])),
    }),
  ),
  remountDeps: ({ params }) => params.mediaId,
  component: MediaDetail,
});

const splitView = "(width >= 64rem)";
const splitViewBesidePanel = "(width >= 78rem)";

function RecordingDetails({ item }: { item: MediaItem }) {
  const { t } = useTranslation("recording");
  const facts = [
    item.kind === "video" ? t("video") : t("audio"),
    formatDuration(item.durationSeconds),
    item.fileRemovedAt === null ? formatBytes(item.byteSize) : null,
    item.sourceUrl === null ? item.originalName : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <p className="mt-1.5 text-[13px]/[normal] wrap-anywhere text-muted-foreground tabular-nums">
      {facts}
      {item.sourceUrl === null ? null : (
        <>
          {" · "}
          <SourceLink url={item.sourceUrl} />
        </>
      )}
    </p>
  );
}

function SavedCopyRemoved({ className }: { className?: string | undefined }) {
  const { t } = useTranslation("recording");
  return (
    <p
      className={cn(
        "flex items-start gap-3 rounded-xl bg-subtle px-4 py-3.5 text-[13px]/5 text-muted-foreground shadow-[inset_0_0_0_1px_var(--color-border)]",
        className,
      )}
    >
      <HugeiconsIcon
        icon={InformationCircleIcon}
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0"
      />
      <span>
        <strong className="font-medium text-foreground">{t("copyGone")}</strong> {t("copyGoneHint")}
      </span>
    </p>
  );
}

function BackRow({ split, actions }: { split: boolean; actions?: ReactNode }) {
  return (
    <div
      className={
        split
          ? "mb-5"
          : "sticky top-0 z-20 -mx-5 flex h-(--back-row) items-center bg-background px-5"
      }
    >
      <div className="-mr-1.5 -ml-2.5 flex flex-1 items-center justify-between">
        <BackToLibrary />
        {actions ? <div className="flex items-center gap-1.5">{actions}</div> : null}
      </div>
    </div>
  );
}

function RecordingTags({
  item,
  open,
  onOpenChange,
}: {
  item: MediaItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation("recording");
  const empty = item.tags.length === 0;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      {item.tags.map((tag) => (
        <TagChip key={tag.id} tag={tag} />
      ))}
      <TagPopover
        open={open}
        onOpenChange={onOpenChange}
        label={t("tagsFor", { title: item.title })}
        trigger={
          empty ? (
            <Button
              variant="ghost"
              size="sm"
              className="-ml-1.5 h-6 gap-1 rounded-[7px] px-1.5 aria-expanded:bg-muted"
            >
              <HugeiconsIcon
                icon={Add01Icon}
                strokeWidth={2}
                className="size-3"
                aria-hidden="true"
              />
              {t("addTags")}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("editTags")}
              className="size-6 rounded-[7px] aria-expanded:bg-muted"
            >
              <HugeiconsIcon
                icon={Add01Icon}
                strokeWidth={2}
                className="size-3.5"
                aria-hidden="true"
              />
            </Button>
          )
        }
      >
        <RecordingTagsPanel item={item} />
      </TagPopover>
    </div>
  );
}

function EditNote({ job }: { job: TranscriptionJob }) {
  const note = useEditNote(job);
  return note ? ` · ${note}` : null;
}

function RecordingHeading({
  item,
  split,
  job,
  tagging,
  onTaggingChange,
}: {
  item: MediaItem;
  split: boolean;
  job: TranscriptionJob | null | undefined;
  tagging: boolean;
  onTaggingChange: (open: boolean) => void;
}) {
  const describeResult = useResultDescription();
  return (
    <div className={split ? "order-1 mt-5" : "mt-1"}>
      <h1
        className={cn(
          "font-semibold text-balance wrap-anywhere",
          split ? "text-xl/[26px] tracking-[-0.015em]" : "text-[28px]/[34px] tracking-[-0.025em]",
        )}
      >
        {item.title}
      </h1>
      <RecordingDetails item={item} />
      {job?.transcript ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {describeResult(job)}
          <EditNote job={job} />
        </p>
      ) : null}
      <RecordingTags item={item} open={tagging} onOpenChange={onTaggingChange} />
    </div>
  );
}

function usePlaybackSync(startMs: number | undefined, moment: number | undefined) {
  const player = useRef<HTMLMediaElement | null>(null);
  const [positionMs, setPositionMs] = useState(startMs ?? 0);
  const [following, setFollowing] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [jumps, setJumps] = useState(0);
  const [request, setRequest] = useState({ startMs, moment });
  if (request.startMs !== startMs || request.moment !== moment) {
    setRequest({ startMs, moment });
    if (startMs !== undefined) {
      setPositionMs(startMs);
      setFollowing(true);
      setJumps(jumps + 1);
    }
  }
  const sought = useRef(request);
  useEffect(() => {
    if (sought.current === request) return;
    sought.current = request;
    if (player.current && request.startMs !== undefined)
      player.current.currentTime = request.startMs / 1000;
  }, [request]);
  const playerRef = useCallback((element: HTMLMediaElement | null) => {
    player.current = element;
  }, []);
  const seek = useCallback((milliseconds: number) => {
    if (player.current) player.current.currentTime = milliseconds / 1000;
  }, []);
  const resumeFollowing = useCallback(() => setFollowing(true), []);
  const stopFollowing = useCallback(() => setFollowing(false), []);
  return {
    playerRef,
    positionMs,
    setPositionMs,
    following,
    setFollowing,
    playing,
    setPlaying,
    jumps,
    seek,
    resumeFollowing,
    stopFollowing,
  };
}

function RecordingWorkspace({
  item,
  split,
  transcribe,
  askButton,
  history,
  startMs,
  moment,
}: {
  item: MediaItem;
  split: boolean;
  transcribe: TranscriptionActionMutation;
  askButton: ReactNode;
  history: HistoryPanel;
  startMs: number | undefined;
  moment: number | undefined;
}) {
  const sync = usePlaybackSync(startMs, moment);
  const [tagging, setTagging] = useState(false);
  const transcription = useQuery(transcriptionOptions(item.id));
  const job = transcription.data;
  const filter = useSpeakerFilter(job?.transcript);
  const { only, chosen, passages, names } = filter;
  const playOnly = useMemo(
    () => (only && chosen ? { segments: chosenSegments(passages, chosen), names } : undefined),
    [only, chosen, passages, names],
  );
  const fileAvailable = item.fileRemovedAt === null;
  const overview = useQuery(overviewOptions(item.id));
  const summarizedVersion = job
    ? `${job.revision}:${JSON.stringify(job.transcript?.speakers ?? [])}`
    : undefined;
  const previousSummarizedVersion = useRef(summarizedVersion);
  const { refetch: refetchOverview } = overview;
  useEffect(() => {
    if (
      previousSummarizedVersion.current !== undefined &&
      previousSummarizedVersion.current !== summarizedVersion
    )
      void refetchOverview();
    previousSummarizedVersion.current = summarizedVersion;
  }, [summarizedVersion, refetchOverview]);
  const durationMs = item.durationSeconds * 1000;
  const { localize, language, view } = useRecordingLanguage();
  const chapters = overview.data?.chapters;
  const ranges = useMemo(
    () => chapterRanges(localize(chapters ?? []), durationMs),
    [chapters, durationMs, localize],
  );
  const chapterContext: ChapterContext = {
    mediaId: item.id,
    durationMs,
    sourceUrl: item.sourceUrl,
    positionMs: fileAvailable ? sync.positionMs : undefined,
    onSeek: fileAvailable ? sync.seek : undefined,
  };
  const floatingPlayer = fileAvailable && item.kind === "audio" && !split;
  const compactPlayer = fileAvailable && item.kind === "video" && !split;
  return (
    <main
      className={cn(
        "mx-auto",
        split
          ? "grid max-w-[1192px] grid-cols-[minmax(17rem,1fr)_minmax(27.5rem,42.5rem)] items-start gap-x-12 px-6 [--tools-top:0px]"
          : "max-w-[720px] px-5 pt-2.5",
        !split &&
          (compactPlayer
            ? "[--tools-top:calc(var(--back-row)+var(--compact-player))]"
            : "[--tools-top:var(--back-row)]"),
        floatingPlayer ? "pb-32" : "pb-16",
      )}
    >
      <div
        className={
          split
            ? "sticky top-5 mt-5 flex max-h-[calc(100dvh-var(--app-header-height)-1.25rem)] flex-col"
            : "contents"
        }
      >
        <BackRow
          split={split}
          actions={
            <RecordingMenu
              item={item}
              transcribe={transcribe}
              chapterContext={chapterContext}
              onTags={() => setTagging(true)}
            />
          }
        />
        <RecordingHeading
          item={item}
          split={split}
          job={job}
          tagging={tagging}
          onTaggingChange={setTagging}
        />
        {fileAvailable ? (
          <MediaPlayer
            item={item}
            transcript={language ? view?.transcript : job?.transcript}
            layout={split ? "split" : "single"}
            className={split ? undefined : "mt-5"}
            playerRef={sync.playerRef}
            startMs={startMs}
            onPositionChange={sync.setPositionMs}
            onSeeking={sync.resumeFollowing}
            onPlayingChange={sync.setPlaying}
            onShowVideo={sync.stopFollowing}
            playOnly={playOnly}
            chapters={ranges}
            chapterContext={chapterContext}
          />
        ) : (
          <SavedCopyRemoved className={split ? undefined : "mt-5"} />
        )}
        {split ? <ChapterList context={chapterContext} className="order-2 mt-7" /> : null}
      </div>
      <div className={split ? "min-w-0" : "contents"}>
        <TranscriptionPanel
          key={fileAvailable ? undefined : moment}
          mediaId={item.id}
          action={transcribe}
          toolbarAction={askButton}
          history={history}
          revealMs={startMs}
          chapters={ranges}
          summary={
            <RecordingSummary
              context={{
                mediaId: item.id,
                durationMs,
                language: job?.transcript?.language ?? null,
                positionMs: fileAvailable ? sync.positionMs : undefined,
                onSeek: fileAvailable ? sync.seek : undefined,
              }}
            />
          }
          playback={
            fileAvailable
              ? {
                  positionMs: sync.positionMs,
                  onSeek: sync.seek,
                  floatingPlayer,
                  following: sync.following,
                  playing: sync.playing,
                  jumps: sync.jumps,
                  onFollowingChange: sync.setFollowing,
                }
              : undefined
          }
        />
      </div>
    </main>
  );
}

function MediaDetail() {
  const { t } = useTranslation("recording");
  const { mediaId } = Route.useParams();
  const { startMs, language } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const chooseLanguage = useCallback(
    (next: TranslationLanguage | null) =>
      void navigate({
        search: (previous) => ({ ...previous, language: next ?? undefined }),
        replace: true,
        resetScroll: false,
      }),
    [navigate],
  );
  const transcriptLanguage = useQuery({
    ...transcriptionOptions(mediaId),
    select: (job) => detectedLanguage(job?.transcript?.language ?? null),
  }).data;
  const moment = useLocation({ select: (location) => location.state.moment });
  const media = useQuery(mediaItemOptions(mediaId));
  const transcribe = useTranscriptionAction(mediaId);
  const panels = useSidePanels();
  const panelOpen = panels.askOpen || panels.historyOpen;
  const askShown = panels.askOpen && !panels.historyOpen;
  const split = useMediaQuery(panelOpen ? splitViewBesidePanel : splitView);
  const askButton = <AskButton open={askShown} onToggle={() => panels.setAskOpen(!askShown)} />;
  const switcher = panels.historyAvailable ? (
    <SidePanelSwitch
      shown={panels.historyOpen ? "history" : "ask"}
      onSwitch={(next) => (next === "ask" ? panels.setAskOpen(true) : panels.setHistoryOpen(true))}
    />
  ) : null;
  const item = media.data;
  if (media.isError && media.error instanceof ApiError && media.error.status === 404)
    return <NotFound description={t("unavailable")} />;
  return (
    <RecordingLanguageProvider
      mediaId={mediaId}
      requested={language === "original" ? null : language}
      originalLanguage={transcriptLanguage ?? null}
      onChoose={chooseLanguage}
    >
      <div
        className={cn(
          "pr-(--panel-inset) transition-[padding] duration-260 ease-move [--back-row:3rem] [--compact-player:4.5rem] [--panel-inset:0px] motion-reduce:transition-none",
          panelOpen && item && "min-[60rem]:[--panel-inset:clamp(0px,2040px_-_100%,424px)]",
        )}
      >
        {item ? (
          <RecordingWorkspace
            item={item}
            split={split}
            transcribe={transcribe}
            askButton={askButton}
            history={{
              open: panels.historyOpen,
              motion: panels.historyMotion,
              switcher,
              onOpenChange: panels.setHistoryOpen,
              onShowTranscript: () => panels.setAskOpen(false),
              onAvailableChange: panels.setHistoryAvailable,
            }}
            startMs={startMs}
            moment={moment}
          />
        ) : (
          <main className="mx-auto max-w-[720px] px-5 pt-2.5 pb-16">
            <BackRow split={false} />
            {media.isPending ? (
              <output aria-label={t("loadingRecording")} className="mt-1 grid gap-3 opacity-50">
                <Skeleton className="h-7 w-2/3 rounded-full" />
                <Skeleton className="h-3 w-1/3 rounded-full" />
              </output>
            ) : null}
            {media.isError ? (
              <div role="alert" className="mt-3 space-y-4 rounded-lg border p-6">
                <h1 className="text-lg font-semibold">{t("loadError")}</h1>
                <p className="text-sm text-muted-foreground">{media.error.message}</p>
                <Button variant="outline" onClick={() => void media.refetch()}>
                  {t("retry")}
                </Button>
              </div>
            ) : null}
          </main>
        )}
        {item ? (
          <AskPanel
            item={item}
            open={panels.askOpen}
            covered={panels.askOpen && panels.historyOpen}
            motion={panels.askMotion}
            switcher={switcher}
            onOpenChange={panels.setAskOpen}
            transcribe={transcribe}
          />
        ) : null}
      </div>
    </RecordingLanguageProvider>
  );
}

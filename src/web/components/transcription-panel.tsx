import { jobError } from "../lib/errors.ts";
import { useTranslation } from "react-i18next";
import { type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Clock01Icon, Search01Icon, SearchReplaceIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { maxSearchLength } from "../../shared/contracts/library.ts";
import type { ChapterRange } from "../../shared/chapters.ts";
import type { Transcript, TranscriptionJob } from "../../shared/contracts/transcriptions.ts";
import type { TranslationView } from "../../shared/contracts/translations.ts";
import { transcriptSpeakers } from "../lib/speaker-labels.ts";
import { transcriptionOptions } from "../lib/api.ts";
import { transcriptVersion, type TranscriptVersion } from "../lib/transcript-version.ts";
import { focusPinned } from "../lib/match-stepper.ts";
import { useReplaceAll } from "../lib/replace-all.ts";
import { pinTranscriptBelow } from "../lib/transcript-follow.ts";
import type { PanelMotion, SetPanelOpen } from "../lib/side-panels.ts";
import { replaceShortcut, searchShortcut } from "../lib/transcript-shortcuts.ts";
import {
  hasEdits,
  isActiveTranscription,
  type TranscriptionActionMutation,
  useResultDescription,
} from "../lib/transcription-actions.ts";
import { ChangeHistory, historyTriggerId, type VersionResult } from "./change-history.tsx";
import { CorrectionStatusLine } from "./correction-status.tsx";
import { ReplaceEditsDialog } from "./confirm-dialog.tsx";
import { useFindAndReplace } from "./find-and-replace.tsx";
import { LanguageMenu, translatedBy } from "./language-menu.tsx";
import type { TranslationSource } from "./passage-editor.tsx";
import { useRecordingLanguage } from "./recording-language.tsx";
import { TranslateDialog } from "./translate-dialog.tsx";
import { TranslationStatusLine } from "./translation-status.tsx";
import { SpeakerFilterMenu, useSpeakerFilter } from "./speaker-filter.tsx";
import { TranscriptActions } from "./transcript-actions.tsx";
import { findBarSelector, type FindTool, TranscriptFindBar } from "./transcript-find-bar.tsx";
import { useTranscriptSearch } from "./transcript-search.tsx";
import {
  TranscriptReader,
  type TranscriptEditing,
  type TranscriptPlayback,
} from "./transcript-reader.tsx";
import {
  FailedTranscriptionCard,
  NoTranscriptCard,
  TranscribingCard,
} from "./transcription-state.tsx";
import { Button } from "./ui/button.tsx";
import { ariaShortcut } from "../lib/shortcut-keys.ts";
import { Shortcut } from "./ui/shortcut.tsx";
import { Skeleton } from "./ui/skeleton.tsx";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip.tsx";

const isInside = (selector: string) => (target: EventTarget | null) =>
  target instanceof Element && target.closest(selector) !== null;
const insideDialog = isInside("[role=dialog], [role=alertdialog]");
const insideFindBar = isInside(findBarSelector);
const statusClassName = "grid gap-4 pb-2 empty:hidden";

function ToolsZone({ children }: { children: ReactNode }) {
  return (
    <div
      ref={pinTranscriptBelow}
      className="sticky top-(--tools-top) z-20 -mx-5 px-5 py-4 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-linear-to-b after:from-background after:to-transparent after:opacity-0 after:transition-opacity after:duration-150 data-covering:bg-background data-covering:after:opacity-100"
    >
      {children}
    </div>
  );
}

function ToolsRow({ start, end }: { start?: ReactNode; end: ReactNode }) {
  const { t } = useTranslation("transcript");
  return (
    <div role="toolbar" aria-label={t("transcript")} className="flex h-9 items-center gap-1.5">
      {start}
      <div className="ml-auto flex items-center gap-1.5">{end}</div>
    </div>
  );
}

interface ShownVersion {
  version: TranscriptVersion;
  transcript: Transcript;
  revision: number;
  resultRevision: number;
  editable: boolean;
  result: VersionResult;
  original: TranslationSource | undefined;
}

export interface HistoryPanel {
  open: boolean;
  motion: PanelMotion;
  switcher: ReactNode;
  onOpenChange: SetPanelOpen;
  onShowTranscript: () => void;
  onAvailableChange: (available: boolean) => void;
}

const isEdited = ({ revision, resultRevision }: ShownVersion) => revision > resultRevision;
const hasHistory = (shown: ShownVersion) =>
  shown.editable && (shown.transcript.words.length > 0 || isEdited(shown));

function TranscriptView({
  shown: view,
  playback,
  revealMs,
  toolbarAction,
  status,
  summary,
  chapters,
  historyOpen,
  onHistoryToggle,
  onShowChange,
}: {
  shown: ShownVersion;
  historyOpen: boolean;
  onHistoryToggle: () => void;
  onShowChange: (revision: number) => void;
  summary: ReactNode;
  chapters: readonly ChapterRange[] | undefined;
  playback: TranscriptPlayback | undefined;
  revealMs: number | undefined;
  toolbarAction: ReactNode;
  status: ReactNode;
}) {
  const { t } = useTranslation("transcript");
  const { version, transcript, revision, editable, original } = view;
  const { mediaId, language } = version;
  const filter = useSpeakerFilter(transcript);
  const search = useTranscriptSearch(transcript, filter.chosen);
  const [tool, setTool] = useState<FindTool | null>(search.query === undefined ? null : "search");
  const [returnFocus, setReturnFocus] = useState(tool);
  const [seenQuery, setSeenQuery] = useState(search.query);
  if (search.query !== seenQuery) {
    setSeenQuery(search.query);
    if (search.query !== undefined) {
      if (tool === null) setReturnFocus("search");
      setTool("search");
    }
  }
  const find = useFindAndReplace(transcript, filter.chosen);
  const replace = useReplaceAll(version);
  const field = useRef<HTMLInputElement>(null);
  const editing = useMemo<TranscriptEditing | undefined>(
    () => (editable ? { version, revision, original } : undefined),
    [editable, version, revision, original],
  );
  const hasWords = transcript.words.length > 0;
  const canReplace = editable && hasWords;
  const shown = !hasWords || (tool === "replace" && !canReplace) ? null : tool;
  const open = (next: FindTool) => {
    if (next === "replace" && shown === "search") {
      find.setFind(search.draft);
      search.clear();
    }
    if (next === "search" && shown === "replace")
      search.setDraft(find.find.slice(0, maxSearchLength));
    if (shown === null) setReturnFocus(next);
    setTool(next);
  };
  const close = () => {
    if (shown === "search") search.clear();
    setTool(null);
  };
  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape" && shown !== null && insideFindBar(event.target)) {
      event.preventDefault();
      close();
      return;
    }
    const wantsReplace = canReplace && replaceShortcut.matches(event);
    const wantsSearch = hasWords && searchShortcut.matches(event);
    if (!wantsReplace && !wantsSearch) return;
    if (insideDialog(event.target)) return;
    if (wantsSearch && shown === "search" && document.activeElement === field.current) return;
    event.preventDefault();
    if (wantsReplace && shown !== "replace") open("replace");
    else if (wantsSearch && shown !== "search") open("search");
    else focusPinned(field.current);
  });
  useEffect(() => {
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);
  useEffect(() => {
    if (shown) focusPinned(field.current);
  }, [shown]);
  return (
    <>
      <ToolsZone>
        {shown ? (
          <TranscriptFindBar
            tool={shown}
            replace={replace}
            revision={revision}
            search={search}
            find={find}
            filter={filter}
            canReplace={canReplace}
            fieldRef={field}
            onToolChange={open}
            onClose={close}
          />
        ) : (
          <ToolsRow
            end={
              <>
                <LanguageMenu />
                {toolbarAction}
                {hasWords ? (
                  <TranscriptActions
                    mediaId={mediaId}
                    transcript={transcript}
                    language={language}
                    filter={filter}
                  />
                ) : null}
              </>
            }
            start={
              <>
                {hasWords ? (
                  <Button
                    ref={returnFocus === "search" ? focusPinned : undefined}
                    variant="toggle"
                    size="sm"
                    aria-keyshortcuts={ariaShortcut(searchShortcut.keys)}
                    className="max-sm:w-7 max-sm:px-0"
                    onClick={() => open("search")}
                  >
                    <HugeiconsIcon
                      icon={Search01Icon}
                      data-icon="inline-start"
                      aria-hidden="true"
                    />
                    <span className="max-sm:sr-only">{t("search")}</span>
                    <Shortcut keys={searchShortcut.keys} className="ml-0.5 max-sm:hidden" />
                  </Button>
                ) : null}
                {canReplace ? (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger
                        ref={returnFocus === "replace" ? focusPinned : undefined}
                        render={
                          <Button variant="toggle" size="sm" className="max-sm:w-7 max-sm:px-0" />
                        }
                        aria-keyshortcuts={ariaShortcut(replaceShortcut.keys)}
                        onClick={() => open("replace")}
                      >
                        <HugeiconsIcon
                          icon={SearchReplaceIcon}
                          data-icon="inline-start"
                          aria-hidden="true"
                        />
                        <span className="max-sm:sr-only">{t("replace")}</span>
                      </TooltipTrigger>
                      <TooltipContent>
                        {t("findReplace")}
                        <Shortcut keys={replaceShortcut.keys} className="ml-1.5" />
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                ) : null}
                {hasHistory(view) ? (
                  <Button
                    variant="toggle"
                    size="sm"
                    id={historyTriggerId}
                    aria-expanded={historyOpen}
                    className="max-sm:w-7 max-sm:px-0"
                    onClick={onHistoryToggle}
                  >
                    <HugeiconsIcon icon={Clock01Icon} data-icon="inline-start" aria-hidden="true" />
                    <span className="max-sm:sr-only">{t("history")}</span>
                  </Button>
                ) : null}
                {filter.choices.length > 0 ? <SpeakerFilterMenu filter={filter} /> : null}
              </>
            }
          />
        )}
      </ToolsZone>
      <div className={statusClassName}>
        {language === null && editable ? (
          <CorrectionStatusLine
            mediaId={mediaId}
            revision={revision}
            onShowChanges={onShowChange}
          />
        ) : null}
        {status}
      </div>
      {hasWords ? summary : null}
      {hasWords ? (
        <TranscriptReader
          wordTiming={language === null}
          chapters={chapters}
          transcript={transcript}
          playback={playback}
          revealMs={revealMs}
          editing={editing}
          findTool={shown}
          chosenSpeakers={filter.chosen}
          skipping={filter.only}
          matches={shown === "replace" ? find.matches : undefined}
          found={shown === "search" ? search.found : undefined}
        />
      ) : (
        <p className="text-[15px]/6 text-muted-foreground">
          {isEdited(view) ? t("allRemoved") : t("noSpeech")}
        </p>
      )}
    </>
  );
}

export function TranscriptionPanel({
  mediaId,
  action,
  playback,
  revealMs,
  toolbarAction,
  summary,
  chapters,
  history,
}: {
  history: HistoryPanel;
  summary?: ReactNode;
  chapters?: readonly ChapterRange[] | undefined;
  mediaId: string;
  action: TranscriptionActionMutation;
  playback?: TranscriptPlayback | undefined;
  revealMs?: number | undefined;
  toolbarAction?: ReactNode;
}) {
  const { t } = useTranslation("transcript");
  const query = useQuery(transcriptionOptions(mediaId));
  const [confirmingRetry, setConfirmingRetry] = useState(false);
  const job = query.data;
  const fileAvailable = playback !== undefined;
  const transcript = job?.transcript;
  const active = isActiveTranscription(job);
  const shown = useShownVersion(job);
  const recordingLanguage = useRecordingLanguage();
  const [expandedRevision, setExpandedRevision] = useState<number | null>(null);
  const historyAvailable = shown
    ? hasHistory(shown)
    : Boolean(transcript) && recordingLanguage.language !== null && !recordingLanguage.viewError;
  const { open: historyOpen, onOpenChange: onHistoryOpenChange, onAvailableChange } = history;
  useEffect(() => {
    onAvailableChange(historyAvailable);
  }, [historyAvailable, onAvailableChange]);
  const status = (
    <>
      <TranslationStatusLine />
      {recordingLanguage.viewError ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-[13px]/5 wrap-anywhere text-destructive">
            {recordingLanguage.viewError.message}
          </p>
          <Button variant="outline" size="sm" onClick={recordingLanguage.retryView}>
            {t("retry")}
          </Button>
        </div>
      ) : null}
      {query.isPending ? (
        <output aria-label={t("loadingTranscript")} className="grid gap-3 opacity-50">
          <Skeleton className="h-3 w-12 rounded-full" />
          <Skeleton className="h-3.5 w-full rounded-full" />
          <Skeleton className="h-3.5 w-3/4 rounded-full" />
        </output>
      ) : null}
      {query.isError ? (
        <div role="alert" className="space-y-4 rounded-lg border p-6">
          <p className="text-sm">{query.error.message}</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            {t("retry")}
          </Button>
        </div>
      ) : null}
      {action.isError ? (
        <p role="alert" className="text-[13px]/5 wrap-anywhere text-destructive">
          {action.error.message}
        </p>
      ) : null}
      {query.isSuccess && job === null && fileAvailable ? (
        <NoTranscriptCard
          title={t("noTranscript")}
          description={t("transcribeHint")}
          action={t("transcribe")}
          pending={action.isPending}
          onStart={() => action.mutate("start")}
        />
      ) : null}
      {job && active ? (
        <TranscribingCard
          job={job}
          cancelling={action.isPending}
          onCancel={() => action.mutate("cancel")}
        />
      ) : null}
      {job && (job.status === "failed" || job.status === "interrupted") && fileAvailable ? (
        <FailedTranscriptionCard
          job={job}
          retrying={action.isPending}
          onRetry={() => (hasEdits(job) ? setConfirmingRetry(true) : action.mutate("retry"))}
        />
      ) : null}
      {job && (job.status === "failed" || job.status === "interrupted") && !fileAvailable ? (
        <p role="alert" className="text-[13px]/5 wrap-anywhere text-destructive">
          {job.error && jobError(job.error)}
        </p>
      ) : null}
      {job?.status === "cancelled" && !transcript && fileAvailable ? (
        <NoTranscriptCard
          title={t("stopped")}
          description={t("stoppedHint")}
          action={t("transcribe")}
          pending={action.isPending}
          onStart={() => action.mutate("retry")}
        />
      ) : null}
      {job?.cleanupError && job.cleanupError !== job.error ? (
        <p role="alert" className="text-[13px]/5 wrap-anywhere text-warning">
          {jobError(job.cleanupError)}
        </p>
      ) : null}
      {transcript && job && !["completed", "cancelled"].includes(job.status) ? (
        <p className="text-xs text-muted-foreground">
          {active ? t("untilComplete") : t("previous")}
        </p>
      ) : null}
    </>
  );
  return (
    <section aria-label={t("transcription")}>
      {shown ? (
        <TranscriptView
          key={shown.version.language ?? "original"}
          shown={shown}
          historyOpen={historyOpen}
          onHistoryToggle={() => {
            if (!historyOpen) setExpandedRevision(null);
            onHistoryOpenChange(!historyOpen);
          }}
          onShowChange={(revision) => {
            setExpandedRevision(revision);
            onHistoryOpenChange(true);
          }}
          playback={playback}
          revealMs={revealMs}
          toolbarAction={toolbarAction}
          status={status}
          summary={summary}
          chapters={chapters}
        />
      ) : (
        <>
          <ToolsZone>
            <ToolsRow
              end={
                <>
                  {transcript ? <LanguageMenu /> : null}
                  {toolbarAction}
                </>
              }
            />
          </ToolsZone>
          <div className={statusClassName}>{status}</div>
        </>
      )}
      <ChangeHistory
        shown={
          shown && {
            version: shown.version,
            revision: shown.revision,
            resultRevision: shown.resultRevision,
            result: shown.result,
            speakerLabel: transcriptSpeakers(shown.transcript).label,
          }
        }
        onSeek={playback?.onSeek}
        expandedRevision={expandedRevision}
        open={historyOpen}
        motion={history.motion}
        switcher={history.switcher}
        onOpenChange={onHistoryOpenChange}
        onShowTranscript={history.onShowTranscript}
      />
      <ReplaceEditsDialog
        open={confirmingRetry}
        onOpenChange={setConfirmingRetry}
        transcribe={action}
      />
      <TranslateDialog />
    </section>
  );
}

function originalText(originals: TranslationView["originals"], startMs: number, endMs: number) {
  return originals
    .filter((original) => original.startMs <= endMs && original.endMs >= startMs)
    .flatMap((original) => (original.text === null ? [] : [original.text]))
    .join(" ");
}

function useShownVersion(job: TranscriptionJob | null | undefined): ShownVersion | null {
  const { t } = useTranslation("transcript");
  const describeResult = useResultDescription();
  const { mediaId, language, view, nameOf, statusOf } = useRecordingLanguage();
  const transcript = job?.transcript;
  const originals = view?.originals;
  const original = useMemo<TranslationSource | undefined>(
    () =>
      originals && language
        ? {
            originalName: nameOf(null),
            translationName: nameOf(language),
            textAt: (startMs, endMs) => originalText(originals, startMs, endMs),
          }
        : undefined,
    [originals, language, nameOf],
  );
  const version = useMemo(() => transcriptVersion(mediaId, language), [mediaId, language]);
  if (!job || !transcript) return null;
  if (language === null)
    return {
      version,
      transcript,
      revision: job.revision,
      resultRevision: job.resultRevision,
      editable: !isActiveTranscription(job),
      result: { name: t("result"), details: describeResult(job, { devices: true }) },
      original: undefined,
    };
  if (!view) return null;
  const status = statusOf(language);
  return {
    version,
    transcript: view.transcript,
    revision: view.revision,
    resultRevision: view.resultRevision,
    editable: !(status?.scope === "all" && ["queued", "running"].includes(status.status)),
    result: {
      name: t("translation", { language: nameOf(language) }),
      details: status ? translatedBy(status) : "",
    },
    original,
  };
}

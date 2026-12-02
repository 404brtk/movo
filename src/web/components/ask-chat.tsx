import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Alert02Icon,
  ArrowDown02Icon,
  ArrowUp02Icon,
  Cancel01Icon,
  File01Icon,
  InformationCircleIcon,
  Key01Icon,
  LaptopIcon,
  StopIcon,
  Tick02Icon,
  Undo02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  maxQuestionCharacters,
  type ChatMessage,
  type ChatPart,
  type FailureKind,
  type LiveActivity,
  type Passage,
} from "../../shared/contracts/ask.ts";
import type { LibraryItem } from "../../shared/contracts/library.ts";
import type { Transcript } from "../../shared/contracts/transcriptions.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";
import { transcriptSpeakers } from "../../shared/transcript-speakers.ts";
import {
  connectionsOptions,
  mediaListKey,
  restoreTranscript,
  transcriptionOptions,
} from "../lib/api.ts";
import type { AskChatState } from "../lib/ask-chat.ts";
import {
  editReceipt,
  changedRevision,
  correctionReceipt,
  editRevision,
  type CorrectionReceipt,
  failureActions,
  isEditTool,
  modelChanges,
  stepReceipt,
  toolLabel,
  transcriptReceipt,
} from "../lib/ask-view.ts";
import { useCorrection } from "../lib/correction.ts";
import { formatDuration } from "../lib/format.ts";
import { originalVersion } from "../lib/transcript-version.ts";
import { cn } from "../lib/utils.ts";
import { AskMarkdown } from "./ask-markdown.tsx";
import { ModelPicker } from "./ask-model-picker.tsx";
import { AskSources } from "./ask-sources.tsx";
import { ChangePlaces } from "./change-places.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";

type ToolPart = Extract<ChatPart, { type: "tool" }>;

const failureIcons = {
  busy: Alert02Icon,
  other: Alert02Icon,
  tools: Alert02Icon,
  model: Alert02Icon,
  key: Key01Icon,
  server: LaptopIcon,
} as const satisfies Record<FailureKind, IconSvgElement>;

function Divider({ children, icon }: { children: string; icon?: IconSvgElement | undefined }) {
  return (
    <p className="flex items-center gap-2.5 text-[11.5px]/4 text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
      {icon ? (
        <HugeiconsIcon icon={icon} size={13} aria-hidden="true" className="shrink-0" />
      ) : null}
      <span className="truncate">{children}</span>
    </p>
  );
}

function ActivityLine({ text }: { text: string }) {
  return (
    <output
      key={text}
      className="ask-fade-in flex items-center gap-1.5 text-[12.5px] text-muted-foreground"
    >
      <HugeiconsIcon icon={File01Icon} size={14} aria-hidden="true" className="shrink-0" />
      <span className="ask-sweep truncate">{text}</span>
    </output>
  );
}

function StatusLine({ icon, children }: { icon: IconSvgElement; children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-[12px]/[18px] text-muted-foreground">
      <HugeiconsIcon icon={icon} size={13} aria-hidden="true" className="mt-[2.5px] shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}

const cardIcons = {
  done: Tick02Icon,
  failed: Alert02Icon,
  stopped: InformationCircleIcon,
} as const satisfies Record<Exclude<CorrectionReceipt["marker"], "working">, IconSvgElement>;

function ChangeCard({
  marker,
  text,
  detail,
  action,
  children,
  error,
}: CorrectionReceipt & { action?: ReactNode; children?: ReactNode; error?: Error | null }) {
  const working = marker === "working";
  return (
    <div className="ask-card-in rounded-xl bg-subtle px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-border)]">
      <div className="flex min-h-6 items-center gap-2">
        {working ? (
          <span className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
            <Spinner />
          </span>
        ) : (
          <HugeiconsIcon
            icon={cardIcons[marker]}
            size={14}
            aria-hidden="true"
            className="shrink-0 text-muted-foreground"
          />
        )}
        <p className={cn("min-w-0 flex-1 text-[13px]", working && "text-muted-foreground")}>
          {text}
        </p>
        {action}
      </div>
      {detail ? (
        <p className="pb-0.5 pl-5.5 text-[12px]/[18px] wrap-anywhere text-muted-foreground">
          {detail}
        </p>
      ) : null}
      {children}
      {error ? (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}

function CardButton({
  icon,
  pending,
  onClick,
  children,
}: {
  icon?: IconSvgElement;
  pending: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <Button
      size="xs"
      variant="link"
      className="h-6 px-1 text-[12.5px]"
      disabled={pending}
      onClick={onClick}
    >
      {icon ? <HugeiconsIcon icon={icon} data-icon="inline-start" aria-hidden="true" /> : null}
      {children}
    </Button>
  );
}

function useUndoChange(mediaId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ revision, target }: { revision: number; target: number }) =>
      restoreTranscript(mediaId ?? "", { revision, target }),
    onSuccess: () => {
      if (!mediaId) return;
      void queryClient.invalidateQueries({ queryKey: transcriptionOptions(mediaId).queryKey });
      void queryClient.invalidateQueries({ queryKey: mediaListKey });
    },
  });
}

function EditCard({ part, mediaId }: { part: ToolPart; mediaId: string | null }) {
  const changed = changedRevision(part);
  const transcription = useQuery({
    ...transcriptionOptions(mediaId ?? ""),
    enabled: mediaId !== null && part.state === "done",
  });
  const undo = useUndoChange(mediaId);
  if (part.state === "failed")
    return <StatusLine icon={Alert02Icon}>The change couldn't be made.</StatusLine>;
  const transcript = transcription.data?.transcript;
  const speakers = transcript ? transcriptSpeakers(transcript) : null;
  const canUndo = changed !== null && transcription.data?.revision === changed;
  const listsPlaces =
    changed !== null &&
    mediaId !== null &&
    (part.toolName === "edit_transcript" || part.toolName === "replace_in_transcript");
  return (
    <ChangeCard
      marker={part.state === "running" ? "working" : "done"}
      text={
        undo.isSuccess
          ? "Change undone"
          : editReceipt(part, (speaker) => speakers?.label(speaker) ?? `Speaker ${speaker}`)
      }
      action={
        canUndo && !undo.isSuccess ? (
          <CardButton
            icon={Undo02Icon}
            pending={undo.isPending}
            onClick={() => undo.mutate({ revision: changed, target: editRevision(part) ?? 0 })}
          >
            Undo
          </CardButton>
        ) : null
      }
      error={undo.error}
    >
      {listsPlaces && !undo.isSuccess ? (
        <ChangePlaces
          version={originalVersion(mediaId)}
          revision={changed}
          className="max-h-48 overflow-y-auto pt-1 pb-0.5"
        />
      ) : null}
    </ChangeCard>
  );
}

function CorrectionCard({ part, mediaId }: { part: ToolPart; mediaId: string }) {
  const transcription = useQuery(transcriptionOptions(mediaId));
  const revision = transcription.data?.revision;
  const { status, startError, start } = useCorrection(mediaId, revision);
  const undo = useUndoChange(mediaId);
  const receipt = correctionReceipt(part, status);
  const ours = status !== null && status.attempt === part.attempt && part.state === "done";
  const changed =
    ours && status.status === "completed" && status.correctedCount ? status.resultRevision : null;
  if (undo.isSuccess) return <ChangeCard marker="done" text="Corrections undone" />;
  const action = (() => {
    if (!ours) return null;
    if (changed !== null && revision === changed)
      return (
        <CardButton
          icon={Undo02Icon}
          pending={undo.isPending}
          onClick={() => undo.mutate({ revision: changed, target: changed - 1 })}
        >
          Undo
        </CardButton>
      );
    if (status.status === "failed" && status.noModel)
      return (
        <Button
          size="xs"
          variant="link"
          className="h-6 px-1 text-[12.5px]"
          render={<Link to="/settings" hash="ask" />}
        >
          Open Settings
        </Button>
      );
    if (["failed", "cancelled", "interrupted"].includes(status.status))
      return (
        <CardButton pending={start.isPending} onClick={() => start.mutate()}>
          {status.status === "failed" ? "Try again" : "Continue"}
        </CardButton>
      );
    return null;
  })();
  return (
    <ChangeCard {...receipt} action={action} error={undo.error ?? (ours ? startError : null)}>
      {changed !== null ? (
        <ChangePlaces
          version={originalVersion(mediaId)}
          revision={changed}
          className="max-h-48 overflow-y-auto pt-1 pb-0.5"
        />
      ) : null}
    </ChangeCard>
  );
}

function Answer({
  message,
  live,
  liveTranscriptStarts,
  latest,
  mediaId,
  recordings,
}: {
  message: ChatMessage;
  live: { text: string; activity: LiveActivity } | null;
  liveTranscriptStarts: ReadonlySet<number> | null;
  latest: boolean;
  mediaId: string | null;
  recordings: ReadonlyMap<string, LibraryItem> | null;
}) {
  const answering = message.state === "answering";
  const moments = new Map(message.moments.map((moment) => [moment.startMs, moment.mediaId]));
  const liveMoments = {
    get: (startMs: number) =>
      moments.get(startMs) ??
      (liveTranscriptStarts?.has(startMs) ? (mediaId ?? undefined) : undefined),
  };
  const titles = recordings
    ? new Map([...recordings].map(([id, item]) => [id, item.title]))
    : undefined;
  const receipt = stepReceipt(message.parts, recordings !== null);
  const reading = transcriptReceipt(message, live?.text);
  const scanFailed = message.parts.some(
    (part) =>
      part.type === "tool" && part.toolName === "scan_transcript" && part.state === "failed",
  );
  const runningLabel = live?.activity
    ? toolLabel(live.activity, "now", titles)
    : answering && !live?.text
      ? "Thinking"
      : null;
  return (
    <div className="grid grid-cols-1 gap-2" aria-busy={answering}>
      {receipt.length > 0 || reading ? (
        <div className="ask-fade-in grid gap-0.5">
          {reading ? (
            <StatusLine
              icon={message.transcriptReading === "whole" ? Tick02Icon : InformationCircleIcon}
            >
              {reading}
            </StatusLine>
          ) : null}
          {receipt.map((step) => (
            <StatusLine key={step} icon={Tick02Icon}>
              {step}
            </StatusLine>
          ))}
        </div>
      ) : null}
      {scanFailed ? (
        <StatusLine icon={Alert02Icon}>Could not read the whole transcript</StatusLine>
      ) : null}
      {message.parts.map((part, index) =>
        part.type === "text" ? (
          <AskMarkdown key={index} text={part.text} moments={moments} />
        ) : part.toolName === "correct_transcript" && mediaId ? (
          <CorrectionCard key={index} part={part} mediaId={mediaId} />
        ) : isEditTool(part) ? (
          <EditCard key={index} part={part} mediaId={mediaId} />
        ) : null,
      )}
      {live?.text ? <AskMarkdown text={live.text} moments={liveMoments} live /> : null}
      {runningLabel ? <ActivityLine text={runningLabel} /> : null}
      {recordings && !answering ? (
        <AskSources parts={message.parts} recordings={recordings} moments={moments} />
      ) : null}
      {message.state === "stopped" ? (
        <p className="ask-fade-in text-[12px] text-muted-foreground">Stopped</p>
      ) : null}
      {message.state === "failed" && !(latest && message.errorKind) ? (
        <StatusLine icon={Alert02Icon}>{message.error}</StatusLine>
      ) : null}
    </div>
  );
}

function PassageChip({ passage, onClear }: { passage: Passage; onClear?: () => void }) {
  return (
    <span className="flex min-w-0 items-center gap-2 rounded-lg bg-tint px-2.5 py-1.5 text-[12.5px]">
      <span className="shrink-0 font-medium text-primary-strong tabular-nums">
        {formatDuration(passage.startMs / 1000)}
      </span>
      <span className="truncate text-foreground">{passage.text}</span>
      {onClear ? (
        <button
          type="button"
          aria-label="Remove the passage"
          onClick={onClear}
          className="ml-auto shrink-0 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <HugeiconsIcon icon={Cancel01Icon} size={13} aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}

export function AskConversation({
  state,
  mediaId,
  recordings = null,
  transcript,
}: {
  state: AskChatState;
  mediaId: string | null;
  recordings?: ReadonlyMap<string, LibraryItem> | null;
  transcript?: Transcript | null | undefined;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [shownSince] = useState(() => Date.now());
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const connections = useQuery(connectionsOptions);
  const { detail } = state;
  const liveTranscript = detail?.messages.at(-1)?.liveTranscript ? transcript : null;
  const liveTranscriptStarts = useMemo(
    () =>
      liveTranscript
        ? new Set(transcriptPassages(liveTranscript.words).map((passage) => passage.startMs))
        : null,
    [liveTranscript],
  );
  if (!detail) return null;
  const changes = modelChanges(detail.messages);
  const firstSeq = detail.messages[0]?.seq ?? 0;
  const lastSeq = detail.messages.at(-1)?.seq;
  const chatIsLocal =
    connections.data?.find((connection) => connection.id === detail.chat.connectionId)?.kind ===
    "server";
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        onScroll={(event) => setAwayFromLatest(event.currentTarget.scrollTop < -80)}
        className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain"
      >
        <div className="mb-auto grid grid-cols-1 gap-4 px-4 py-4">
          {detail.messages.map((message, index) => {
            const previous = detail.messages[index - 1];
            const hiddenStart =
              detail.hiddenBeforeSeq > firstSeq &&
              message.seq >= detail.hiddenBeforeSeq &&
              (previous?.seq ?? 0) < detail.hiddenBeforeSeq;
            const changedModel = changes.get(message.seq);
            return (
              <Fragment key={message.seq}>
                {hiddenStart ? (
                  <Divider>Older messages are no longer visible to the model</Divider>
                ) : null}
                {changedModel ? (
                  <Divider
                    icon={
                      chatIsLocal && changedModel === detail.chat.modelName ? LaptopIcon : undefined
                    }
                  >
                    {`${changedModel} answers from here`}
                  </Divider>
                ) : null}
                {message.role === "user" ? (
                  <div
                    className={cn(
                      "ml-8 grid max-w-[85%] gap-1.5 justify-self-end rounded-[14px] bg-muted px-3 py-2 text-[13.5px]/[21px] wrap-anywhere whitespace-pre-wrap",
                      message.createdAt > shownSince && "ask-rise",
                    )}
                  >
                    {message.passage ? <PassageChip passage={message.passage} /> : null}
                    {message.parts.map((part) => (part.type === "text" ? part.text : "")).join("")}
                  </div>
                ) : (
                  <Answer
                    message={message}
                    live={message.seq === lastSeq ? state.live : null}
                    liveTranscriptStarts={message.seq === lastSeq ? liveTranscriptStarts : null}
                    latest={message.seq === lastSeq}
                    mediaId={mediaId}
                    recordings={recordings}
                  />
                )}
              </Fragment>
            );
          })}
        </div>
      </div>
      {awayFromLatest ? (
        <Button
          variant="outline"
          size="sm"
          className="ask-pill-in absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-card"
          onClick={() => scroller.current?.scrollTo({ top: 0, behavior: "smooth" })}
        >
          <HugeiconsIcon icon={ArrowDown02Icon} data-icon="inline-start" aria-hidden="true" />
          Jump to latest
        </Button>
      ) : null}
    </div>
  );
}

export interface ComposerBlock {
  reason: string;
  action?: { label: string; onClick: () => void } | undefined;
}

const withQuestion = (text: string) => (current: string) =>
  current ? `${text}\n${current}` : text;

export function AskComposer({
  state,
  placeholder,
  block,
  passage,
  onPassageChange,
  composerRef,
  leading,
  footer,
}: {
  state: AskChatState;
  placeholder: string;
  block: ComposerBlock | null;
  passage: Passage | null;
  onPassageChange: (passage: Passage | null) => void;
  composerRef?: RefObject<HTMLTextAreaElement | null> | undefined;
  leading?: ReactNode;
  footer?: ReactNode;
}) {
  const navigate = useNavigate();
  const ownField = useRef<HTMLTextAreaElement>(null);
  const field = composerRef ?? ownField;
  const [draft, setDraft] = useState("");
  const [queued, setQueued] = useState<{
    text: string;
    passage: Passage | null;
    chatId: string | null;
  } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const connections = useQuery(connectionsOptions);
  const { detail, answering, send, stop, chooseModel, model } = state;
  const chatId = detail?.chat.id ?? null;
  const last = detail?.messages.at(-1);
  const question = detail?.messages.findLast((message) => message.role === "user");
  const failure = last?.state === "failed" && last.errorKind ? last : null;
  const local =
    connections.data?.find((connection) => connection.id === model?.connectionId)?.kind ===
    "server";
  const blocked = block !== null;
  const hasMessages = (detail?.messages.length ?? 0) > 0;
  useEffect(() => {
    if (!queued) return;
    const returnToField = () => {
      setQueued(null);
      setDraft(withQuestion(queued.text));
      if (queued.passage) onPassageChange(queued.passage);
    };
    const sending = send.variables === queued;
    if (queued.chatId !== chatId || blocked) {
      if (!sending) returnToField();
    } else if (!answering && !send.isPending)
      send.mutate(queued, { onSuccess: () => setQueued(null), onError: returnToField });
  }, [answering, blocked, queued, send, chatId, onPassageChange]);
  const submit = () => {
    const text = draft.trim();
    if (!text || blocked || !model || send.isPending) return;
    if (answering) {
      setQueued({ text, passage, chatId });
      setDraft("");
      onPassageChange(null);
      return;
    }
    send.mutate(
      { text, passage },
      {
        onSuccess: () => {
          setDraft("");
          onPassageChange(null);
        },
      },
    );
  };
  const retry = () => {
    const text = question?.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
    if (text) send.mutate({ text, passage: question?.passage ?? null });
  };
  const failureAction = failure?.errorKind
    ? {
        label: failureActions[failure.errorKind],
        onClick:
          failure.errorKind === "key"
            ? () => void navigate({ to: "/settings" })
            : failure.errorKind === "tools" || failure.errorKind === "model"
              ? () => setPickerOpen(true)
              : retry,
      }
    : null;
  const error = send.error ?? stop.error ?? chooseModel.error;
  const shownPlaceholder = block ? block.reason : hasMessages ? "Ask a follow-up…" : placeholder;
  const canSend = draft.trim().length > 0 && !blocked && model !== null && !send.isPending;
  return (
    <form
      className="px-3 pb-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {failure && failureAction ? (
        <div
          role="alert"
          className="mb-2 flex items-center gap-2 px-1 text-[12.5px] text-destructive"
        >
          <HugeiconsIcon
            icon={failureIcons[failure.errorKind ?? "other"]}
            size={14}
            aria-hidden="true"
            className="shrink-0"
          />
          <span className="min-w-0 flex-1 wrap-anywhere">{failure.error}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-mr-1 text-foreground"
            disabled={blocked && failureAction.onClick === retry}
            onClick={failureAction.onClick}
          >
            {failureAction.label}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mb-2 px-1 text-xs wrap-anywhere text-destructive">
          {error.message}
        </p>
      ) : null}
      {queued ? (
        <p className="mb-2 truncate px-1 text-xs text-muted-foreground">
          “{queued.text}” is sent when this answer ends.
        </p>
      ) : null}
      <div
        className={cn(
          "rounded-[14px] bg-background shadow-[inset_0_0_0_1px_var(--color-input)] transition-shadow duration-150 focus-within:shadow-[inset_0_0_0_1px_var(--color-ring),0_0_0_3px_color-mix(in_oklab,var(--color-ring)_18%,transparent)]",
          blocked && "bg-subtle",
        )}
      >
        {passage ? (
          <div className="flex px-2 pt-2">
            <PassageChip passage={passage} onClear={() => onPassageChange(null)} />
          </div>
        ) : null}
        <textarea
          ref={field}
          aria-label={placeholder}
          placeholder={shownPlaceholder}
          value={draft}
          maxLength={maxQuestionCharacters}
          disabled={blocked}
          rows={1}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && answering) {
              event.preventDefault();
              stop.mutate();
            }
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          className="block field-sizing-content max-h-[154px] min-h-[46px] w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-[14px]/[22px] outline-none placeholder:text-muted-foreground disabled:cursor-default"
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          {leading}
          {block?.action ? null : (
            <ModelPicker
              value={model}
              local={local}
              open={pickerOpen}
              onOpenChange={setPickerOpen}
              disabled={answering || chooseModel.isPending}
              onChoose={(choice) => chooseModel.mutate(choice)}
            />
          )}
          <span className="flex-1" />
          {block?.action ? (
            <Button type="button" size="sm" variant="outline" onClick={block.action.onClick}>
              {block.action.label}
            </Button>
          ) : answering ? (
            <Button
              key="stop"
              type="button"
              size="icon-sm"
              variant="outline"
              aria-label="Stop answering"
              title="Stop (Esc)"
              disabled={stop.isPending}
              onClick={() => stop.mutate()}
              className="ask-swap size-8 rounded-[10px]"
            >
              <HugeiconsIcon icon={StopIcon} aria-hidden="true" />
            </Button>
          ) : (
            <Button
              key="send"
              type="submit"
              size="icon-sm"
              aria-label="Send"
              aria-busy={send.isPending}
              disabled={!canSend}
              className="ask-swap size-8 rounded-[10px]"
            >
              <HugeiconsIcon icon={ArrowUp02Icon} aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
      {footer}
    </form>
  );
}

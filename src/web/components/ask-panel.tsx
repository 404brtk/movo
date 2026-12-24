import { useTranslation } from "react-i18next";
import { contentViewport } from "../lib/content-scroll.ts";
import i18n from "../i18n.ts";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  AiChat02Icon,
  ArrowUp02Icon,
  Clock01Icon,
  Copy01Icon,
  PencilEdit02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { maxPassageCharacters, type Passage } from "../../shared/contracts/ask.ts";
import type { MediaItem } from "../../shared/contracts/media.ts";
import type { TranscriptionJob } from "../../shared/contracts/transcriptions.ts";
import {
  chatListOptions,
  connectionsOptions,
  defaultModelOptions,
  transcriptionOptions,
} from "../lib/api.ts";
import { useAskChat } from "../lib/ask-chat.ts";
import { useRecordingLanguage } from "./recording-language.tsx";
import {
  hasEdits,
  isActiveTranscription,
  type TranscriptionActionMutation,
} from "../lib/transcription-actions.ts";
import { panelCoversContent, type PanelMotion, type SetPanelOpen } from "../lib/side-panels.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { AskComposer, AskConversation, type ComposerBlock } from "./ask-chat.tsx";
import { AskConnect } from "./ask-connect.tsx";
import { MomentContext } from "./ask-markdown.tsx";
import { SidePanel } from "./side-panel.tsx";
import { Button } from "./ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { Kbd } from "./ui/kbd.tsx";

const askTriggerId = "ask-panel-trigger";
const panelSuggestions = ["listDecisions", "leftOpen", "questions"] as const;

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  Boolean(
    target.closest(
      "input, textarea, select, [contenteditable=true], [role=dialog], [role=alertdialog], [role=menu]",
    ),
  );

export function AskButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useTranslation("ask");

  return (
    <Button
      variant="toggle"
      size="sm"
      id={askTriggerId}
      aria-expanded={open}
      aria-keyshortcuts="/"
      onClick={onToggle}
    >
      <HugeiconsIcon icon={AiChat02Icon} data-icon="inline-start" aria-hidden="true" />
      {t("title")}
      {open ? null : (
        <Kbd aria-hidden="true" className="ml-0.5 max-sm:hidden">
          /
        </Kbd>
      )}
    </Button>
  );
}

export function ChatHistory({
  mediaId,
  currentId,
  onSelect,
}: {
  mediaId: string | null;
  currentId: string | null;
  onSelect: (chatId: string) => void;
}) {
  const { t } = useTranslation("ask");

  const chats = useQuery(chatListOptions(mediaId));
  const earlier = (chats.data ?? []).filter((chat) => chat.id !== currentId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label={t("earlierChats")}
        disabled={earlier.length === 0}
      >
        <HugeiconsIcon icon={Clock01Icon} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[260px]">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("earlierChats")}</DropdownMenuLabel>
          {earlier.map((chat) => (
            <DropdownMenuItem key={chat.id} onClick={() => onSelect(chat.id)}>
              <span className="truncate">{chat.title ?? t("newChat")}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface Selection {
  passage: Passage;
  top: number;
  left: number;
}

function readSelection(): Selection | null {
  const current = window.getSelection();
  const range = current && current.rangeCount > 0 ? current.getRangeAt(0) : null;
  const text = current?.toString().replace(/\s+/gu, " ").trim() ?? "";
  const start = range?.startContainer;
  const element = start instanceof Element ? start : start?.parentElement;
  const passage = element?.closest<HTMLElement>("[data-start-ms]");
  if (!range || !text || !passage?.closest("[data-transcript-passages]")) return null;
  const bounds = range.getBoundingClientRect();
  return {
    passage: {
      startMs: Number(passage.dataset.startMs ?? 0),
      text: text.slice(0, maxPassageCharacters),
    },
    top: Math.max(8, bounds.top - 44),
    left: bounds.left + bounds.width / 2,
  };
}

function useTranscriptSelection() {
  const [selection, setSelection] = useState<Selection | null>(null);
  useEffect(() => {
    const update = () => setSelection(readSelection());
    document.addEventListener("selectionchange", update);
    const viewport = contentViewport();
    viewport.addEventListener("scroll", update, { passive: true });
    return () => {
      document.removeEventListener("selectionchange", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);
  return selection;
}

function SelectionToolbar({
  selection,
  onAsk,
}: {
  selection: Selection;
  onAsk: (passage: Passage) => void;
}) {
  const { t } = useTranslation("ask");

  return (
    <div
      role="toolbar"
      aria-label={t("selectedText")}
      className="ask-fade-in fixed z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-[10px] bg-popover p-1 shadow-popover"
      style={{ top: selection.top, left: selection.left }}
    >
      <Button
        variant="ghost"
        size="sm"
        className="text-primary-strong hover:text-primary-strong"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onAsk(selection.passage)}
      >
        <HugeiconsIcon icon={AiChat02Icon} data-icon="inline-start" aria-hidden="true" />
        {t("askThis")}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          void navigator.clipboard.writeText(selection.passage.text);
          window.getSelection()?.removeAllRanges();
        }}
      >
        <HugeiconsIcon icon={Copy01Icon} data-icon="inline-start" aria-hidden="true" />
        {t("copy")}
      </Button>
    </div>
  );
}

function EmptyChat({ disabled, onAsk }: { disabled: boolean; onAsk: (question: string) => void }) {
  const { t } = useTranslation("ask");

  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-y-auto px-4 pb-3">
      <AccentIcon icon={AiChat02Icon} size={30} />
      <div>
        <h3 className="text-[15px]/[22px] font-semibold tracking-[-0.01em]">{t("askRecording")}</h3>
        <p className="mt-0.5 text-[13px]/5 text-pretty text-muted-foreground">
          {t("answersSource")}
        </p>
      </div>
      <ul aria-label={t("suggestions")} className="grid gap-1.5">
        {panelSuggestions.map((suggestion) => (
          <li key={suggestion}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onAsk(t(suggestion))}
              className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2.5 text-left text-[13px] font-medium shadow-[inset_0_0_0_1px_var(--color-border)] outline-none hover:bg-subtle focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-45"
            >
              <span className="flex-1">{t(suggestion)}</span>
              <HugeiconsIcon
                icon={ArrowUp02Icon}
                size={14}
                aria-hidden="true"
                className="text-muted-foreground"
              />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function transcriptBlock(
  loaded: boolean,
  job: TranscriptionJob | null | undefined,
  item: MediaItem,
  transcribe: TranscriptionActionMutation,
): ComposerBlock | null {
  if (!loaded || (job?.transcript?.words.length ?? 0) > 0) return null;
  if (isActiveTranscription(job)) return { reason: i18n.t("ask:readyWhenTranscribed") };
  if (job?.transcript)
    return {
      reason: hasEdits(job) ? i18n.t("ask:restoreFirst") : i18n.t("ask:noSpeech"),
    };
  if (item.fileRemovedAt !== null) return { reason: i18n.t("ask:noTranscript") };
  return {
    reason: i18n.t("ask:transcribeFirst"),
    action: {
      label: i18n.t("ask:transcribe"),
      onClick: () => transcribe.mutate(job ? "retry" : "start"),
    },
  };
}

export function AskPanel({
  item,
  open,
  covered,
  motion,
  switcher,
  onOpenChange,
  transcribe,
}: {
  item: MediaItem;
  open: boolean;
  covered: boolean;
  motion: PanelMotion;
  switcher: ReactNode;
  onOpenChange: SetPanelOpen;
  transcribe: TranscriptionActionMutation;
}) {
  const { t } = useTranslation("ask");

  const composer = useRef<HTMLTextAreaElement>(null);
  const [selected, setSelected] = useState<string | null | undefined>(undefined);
  const [passage, setPassage] = useState<Passage | null>(null);
  const chats = useQuery(chatListOptions(item.id));
  const connections = useQuery(connectionsOptions);
  const defaultModel = useQuery(defaultModelOptions);
  const transcription = useQuery(transcriptionOptions(item.id));
  const chatId = selected === undefined ? (chats.data?.[0]?.id ?? null) : selected;
  const { language } = useRecordingLanguage();
  const state = useAskChat({ mediaId: item.id, chatId, onChatChange: setSelected, language });
  const selection = useTranscriptSelection();

  const openAndFocus = useCallback(
    (how: "pointer" | "keyboard") => {
      onOpenChange(true, how);
      requestAnimationFrame(() => composer.current?.focus());
    },
    [onOpenChange],
  );

  useEffect(() => {
    const openOnSlash = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.defaultPrevented || isTyping(event.target)) return;
      event.preventDefault();
      openAndFocus("keyboard");
    };
    window.addEventListener("keydown", openOnSlash);
    return () => window.removeEventListener("keydown", openOnSlash);
  }, [openAndFocus]);

  const { answering, stop } = state;
  const { mutate: stopAnswer } = stop;
  const stopOnEscape = useCallback(() => stopAnswer(), [stopAnswer]);

  const askAbout = (quoted: Passage) => {
    setPassage(quoted);
    window.getSelection()?.removeAllRanges();
    openAndFocus("pointer");
  };
  const needsConnection =
    connections.data?.length === 0 && defaultModel.isSuccess && defaultModel.data === null;
  const block = transcriptBlock(transcription.isSuccess, transcription.data, item, transcribe);
  const hasMessages = (state.detail?.messages.length ?? 0) > 0;
  const cannotAsk = block !== null || state.model === null || state.send.isPending;
  const closeWhenCoveringContent = () => {
    if (panelCoversContent()) onOpenChange(false);
  };
  return (
    <>
      {selection ? <SelectionToolbar selection={selection} onAsk={askAbout} /> : null}
      <SidePanel
        label={t("askRecording")}
        title={t("title")}
        switcher={switcher}
        triggerId={askTriggerId}
        closeLabel={t("closeAsk")}
        open={open}
        covered={covered}
        motion={motion}
        onOpenChange={onOpenChange}
        onEscape={answering ? stopOnEscape : undefined}
        actions={
          needsConnection ? null : (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("newChat")}
                disabled={chatId === null}
                onClick={() => {
                  setSelected(null);
                  requestAnimationFrame(() => composer.current?.focus());
                }}
              >
                <HugeiconsIcon icon={PencilEdit02Icon} aria-hidden="true" />
              </Button>
              <ChatHistory mediaId={item.id} currentId={chatId} onSelect={setSelected} />
            </>
          )
        }
      >
        <MomentContext value={closeWhenCoveringContent}>
          {needsConnection ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <AskConnect />
            </div>
          ) : (
            <>
              {hasMessages ? (
                <AskConversation
                  state={state}
                  mediaId={item.id}
                  transcript={transcription.data?.transcript}
                />
              ) : (
                <EmptyChat
                  disabled={cannotAsk}
                  onAsk={(question) => state.send.mutate({ text: question, passage: null })}
                />
              )}
              <AskComposer
                state={state}
                placeholder={t("askPlaceholder")}
                block={block}
                passage={passage}
                onPassageChange={setPassage}
                composerRef={composer}
                footer={
                  <p className="mt-2 text-center text-[11.5px] text-muted-foreground">
                    {t("verifyAnswers")}
                  </p>
                }
              />
            </>
          )}
        </MomentContext>
      </SidePanel>
    </>
  );
}

import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { Alert02Icon, InformationCircleIcon, Undo02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import type { ChatPart } from "../../shared/contracts/ask.ts";
import type { SpeakerRename, TranscriptionJob } from "../../shared/contracts/transcriptions.ts";
import { transcriptSpeakers } from "../../shared/transcript-speakers.ts";
import { interfaceLanguage } from "../i18n.ts";
import { speakerLabel } from "../lib/speaker-labels.ts";
import { renameSpeaker, transcriptionOptions } from "../lib/api.ts";
import {
  changedRevision,
  correctionEffect,
  editEffect,
  isEditTool,
  speakerNameUndo,
  type ChangeEffect,
} from "../lib/ask-view.ts";
import { useCorrectionAttempt } from "../lib/correction.ts";
import { useTranscriptChange, useUndoChange } from "../lib/transcript-change.ts";
import { changePlacesOptions, originalVersion } from "../lib/transcript-version.ts";
import { cn } from "../lib/utils.ts";
import { ChangePlaces, PlaceLine } from "./change-places.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";

type ToolPart = Extract<ChatPart, { type: "tool" }>;

const speakersOf = (job: TranscriptionJob | null | undefined) =>
  job?.transcript ? transcriptSpeakers(job.transcript, interfaceLanguage()) : null;

export function StatusLine({ icon, children }: { icon: IconSvgElement; children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-[12px]/[18px] text-muted-foreground">
      <HugeiconsIcon icon={icon} size={13} aria-hidden="true" className="mt-[2.5px] shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}

function EffectLine({ effect }: { effect: ChangeEffect }) {
  return (
    <StatusLine icon={effect.tone === "problem" ? Alert02Icon : InformationCircleIcon}>
      {effect.text}
    </StatusLine>
  );
}

function ChangeCard({
  working,
  title,
  detail,
  action,
  children,
  error,
}: {
  working: boolean;
  title: ReactNode;
  detail?: string | undefined;
  action?: ReactNode;
  children?: ReactNode;
  error: Error | null;
}) {
  return (
    <div className="ask-card-in rounded-xl bg-subtle px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-border)]">
      <div className="flex min-h-6 items-center gap-2">
        {working ? (
          <span className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
            <Spinner />
          </span>
        ) : null}
        <div className={cn("min-w-0 flex-1 text-[13px]", working && "text-muted-foreground")}>
          {title}
        </div>
        {action}
      </div>
      {detail ? (
        <p className="pb-0.5 pl-5.5 text-[12px]/[18px] text-muted-foreground">{detail}</p>
      ) : null}
      {children}
      {error ? (
        <p role="alert" className="mt-2 text-xs wrap-anywhere text-destructive">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}

const placesClassName = "max-h-48 overflow-y-auto pt-1 pb-0.5";

function UndoButton({ pending, onClick }: { pending: boolean; onClick: () => void }) {
  const { t } = useTranslation("ask");

  return (
    <Button
      variant="ghost"
      size="sm"
      className="-mr-1.5 h-6 px-1.5"
      aria-busy={pending}
      disabled={pending}
      onClick={onClick}
    >
      <HugeiconsIcon icon={Undo02Icon} data-icon="inline-start" aria-hidden="true" />
      {t("undo")}
    </Button>
  );
}

function useChangeControls(mediaId: string, changed: number | null) {
  useTranslation();
  const transcription = useQuery(transcriptionOptions(mediaId));
  const undo = useUndoChange(mediaId);
  const canUndo = changed !== null && transcription.data?.revision === changed;
  const undoButton =
    canUndo && !undo.isSuccess ? (
      <UndoButton pending={undo.isPending} onClick={() => undo.mutate(changed)} />
    ) : null;
  return {
    undo,
    undoButton,
    speakerLabel: speakersOf(transcription.data)?.label ?? speakerLabel,
  };
}

function EditChange({ part, mediaId }: { part: ToolPart; mediaId: string }) {
  const { t } = useTranslation("ask");

  const changed = changedRevision(part);
  const change = useChangeControls(mediaId, changed);
  const version = originalVersion(mediaId);
  const places = useQuery({
    ...changePlacesOptions(version, changed ?? 0),
    enabled: changed !== null,
  });
  const effect = editEffect(part, change.speakerLabel);
  if (change.undo.isSuccess) return <EffectLine effect={{ tone: "note", text: t("undone") }} />;
  if (effect.tone === "note" || effect.tone === "problem") return <EffectLine effect={effect} />;
  const changedPlaces = changed === null ? [] : (places.data?.places ?? []);
  const [onlyPlace] = changedPlaces.length === 1 ? changedPlaces : [];
  return (
    <ChangeCard
      working={effect.tone === "working"}
      title={
        onlyPlace ? (
          <PlaceLine place={onlyPlace} mediaId={mediaId} speakerLabel={change.speakerLabel} />
        ) : (
          effect.text
        )
      }
      action={change.undoButton}
      error={change.undo.error}
    >
      {changed !== null && changedPlaces.length > 1 ? (
        <ChangePlaces
          version={version}
          revision={changed}
          speakerLabel={change.speakerLabel}
          className={placesClassName}
        />
      ) : null}
    </ChangeCard>
  );
}

function SpeakerNameChange({ part, mediaId }: { part: ToolPart; mediaId: string }) {
  const { t } = useTranslation("ask");

  const transcription = useQuery(transcriptionOptions(mediaId));
  const undo = useTranscriptChange(originalVersion(mediaId), (request: SpeakerRename) =>
    renameSpeaker(mediaId, request),
  );
  const effect = editEffect(part, speakersOf(transcription.data)?.unnamedLabel ?? speakerLabel);
  if (undo.isSuccess) return <EffectLine effect={{ tone: "note", text: t("undoneName") }} />;
  if (effect.tone === "note" || effect.tone === "problem") return <EffectLine effect={effect} />;
  const restore = speakerNameUndo(part, transcription.data);
  return (
    <ChangeCard
      working={effect.tone === "working"}
      title={effect.text}
      action={
        restore ? (
          <UndoButton pending={undo.isPending} onClick={() => undo.mutate(restore)} />
        ) : null
      }
      error={undo.error}
    />
  );
}

function CorrectionChange({ part, mediaId }: { part: ToolPart; mediaId: string }) {
  const { t } = useTranslation("ask");

  const correction = useCorrectionAttempt(mediaId, part.state === "done" ? part.attempt : null);
  const status = correction.data;
  const changed =
    status?.status === "completed" && status.correctedCount ? status.resultRevision : null;
  const change = useChangeControls(mediaId, changed);
  if (correction.isError)
    return <EffectLine effect={{ tone: "problem", text: correction.error.message }} />;
  if (change.undo.isSuccess)
    return <EffectLine effect={{ tone: "note", text: t("undoneCorrections") }} />;
  const effect = correctionEffect(part, status);
  if (!effect) return null;
  if (effect.tone === "note" || effect.tone === "problem") return <EffectLine effect={effect} />;
  return (
    <ChangeCard
      working={effect.tone === "working"}
      title={effect.text}
      detail={effect.detail}
      action={change.undoButton}
      error={change.undo.error}
    >
      {changed === null ? null : (
        <ChangePlaces
          version={originalVersion(mediaId)}
          revision={changed}
          speakerLabel={change.speakerLabel}
          className={placesClassName}
        />
      )}
    </ChangeCard>
  );
}

export function AnswerChanges({ parts, mediaId }: { parts: readonly ChatPart[]; mediaId: string }) {
  return parts.map((part, index) =>
    part.type !== "tool" || !isEditTool(part) ? null : part.toolName === "correct_transcript" ? (
      <CorrectionChange key={index} part={part} mediaId={mediaId} />
    ) : part.toolName === "rename_speaker" ? (
      <SpeakerNameChange key={index} part={part} mediaId={mediaId} />
    ) : (
      <EditChange key={index} part={part} mediaId={mediaId} />
    ),
  );
}

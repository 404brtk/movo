import i18n from "../i18n.ts";
import { jobError } from "./errors.ts";
import {
  localServerName,
  providerNames,
  type ActivityProgress,
  type AiConnection,
  type ChatMessage,
  type ChatPart,
  type FailureKind,
} from "../../shared/contracts/ask.ts";
import type { CorrectionStatus } from "../../shared/contracts/corrections.ts";
import type { SpeakerRename, TranscriptionJob } from "../../shared/contracts/transcriptions.ts";
import { passageProgress } from "./correction.ts";

export function connectionLabel(connection: AiConnection, short = false) {
  if (connection.kind !== "server") return providerNames[connection.kind];
  if (!connection.baseUrl) return i18n.t("ask:server");
  const url = new URL(connection.baseUrl);
  const name = localServerName(connection.baseUrl);
  if (!name) return i18n.t("ask:serverAt", { host: url.host });
  if (short) return name;
  return connection.reach === "this-computer"
    ? i18n.t("ask:modelLocal", { name })
    : i18n.t("ask:modelRemote", { name, hostname: url.hostname });
}

export const reachLabels = {
  "this-computer": "computer",
  network: "network",
} as const;

const hiddenCodePoints = [
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
] as const;

const isHidden = (codePoint: number) =>
  hiddenCodePoints.some(([first, last]) => codePoint >= first && codePoint <= last);

export const revealHiddenCharacters = (text: string) =>
  Array.from(text, (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return isHidden(codePoint)
      ? `[U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}]`
      : character;
  }).join("");

export function mediaLink(href: string | undefined) {
  if (!href) return null;
  const match = /^\/media\/([0-9a-f-]{36})(?:\?startMs=(\d+))?$/iu.exec(href);
  if (!match?.[1]) return null;
  return { mediaId: match[1], startMs: match[2] === undefined ? undefined : Number(match[2]) };
}

type ToolPart = Extract<ChatPart, { type: "tool" }>;
const field = (input: unknown, key: string): unknown =>
  typeof input === "object" && input !== null ? Reflect.get(input, key) : undefined;
const textField = (input: unknown, key: string) => {
  const value = field(input, key);
  return typeof value === "string" ? value : "";
};

const toolLabels = new Map(
  Object.entries({
    search_library: { now: "searching", done: "searched" },
    read_transcript: { now: "reading", done: "read" },
    get_recording: { now: "checkingRecording", done: "checkedRecording" },
    list_transcript_changes: { now: "readingHistory", done: "readHistory" },
    correct_transcript: { now: "startingCorrection", done: "startedCorrection" },
    edit_transcript: { now: "changing", done: "changed" },
    replace_in_transcript: { now: "changing", done: "changed" },
    assign_speaker: { now: "changing", done: "changed" },
    merge_speakers: { now: "changing", done: "changed" },
    rename_speaker: { now: "changing", done: "changed" },
  } as const),
);

function scanLabel(
  tense: "now" | "done",
  progress: ActivityProgress | null | undefined,
  partCount: number | null | undefined,
) {
  if (tense === "done")
    return partCount && partCount > 1
      ? i18n.t("ask:readParts", { parts: partCount })
      : i18n.t("ask:readAll");
  if (progress && progress.total > 0 && progress.done === progress.total)
    return i18n.t("ask:gatheringNotes");
  if (progress && progress.total > 1)
    return i18n.t("ask:readingPart", { current: progress.done + 1, total: progress.total });
  return i18n.t("ask:readingAll");
}

const speakerTools = new Set(["assign_speaker", "merge_speakers", "rename_speaker"]);

export function toolLabel(
  activity: {
    toolName: string;
    input: unknown;
    progress?: ActivityProgress | null;
    resultCount?: number | null;
  },
  tense: "now" | "done",
  titles?: ReadonlyMap<string, string>,
) {
  if (activity.toolName === "scan_transcript")
    return scanLabel(tense, activity.progress, activity.resultCount);
  const query = textField(activity.input, "q").trim();
  if (activity.toolName === "search_library" && query)
    return tense === "now"
      ? i18n.t("ask:searchingQuery", { query })
      : i18n.t("ask:searchedQuery", { query });
  const title = titles?.get(textField(activity.input, "mediaId"));
  if (activity.toolName === "read_transcript" && title)
    return tense === "now"
      ? i18n.t("ask:readingTitle", { title })
      : i18n.t("ask:readTitle", { title });
  const entry = toolLabels.get(activity.toolName);
  return entry ? i18n.t(`ask:${entry[tense]}`) : activity.toolName;
}

export const describeTool = (part: ToolPart) => toolLabel(part, "done");

export function stepReceipt(parts: readonly ChatPart[], library: boolean) {
  const steps = parts.flatMap((part) =>
    part.type === "tool" && !isEditTool(part) && part.state === "done" ? [part] : [],
  );
  if (steps.length === 0) return [];
  if (library) {
    const searched = steps.some((part) => part.toolName === "search_library");
    const read = new Set(
      steps.flatMap((part) =>
        part.toolName === "read_transcript" ? [textField(part.input, "mediaId")] : [],
      ),
    ).size;
    const summary = [
      searched ? i18n.t("ask:searched") : null,
      read > 0 ? i18n.t(searched ? "ask:readCount" : "ask:readOnly", { read }) : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return summary ? [summary] : [];
  }
  return [...new Set(steps.map((part) => describeTool(part)))].slice(0, 3);
}

export function transcriptReceipt(message: ChatMessage, liveText?: string) {
  const hasText =
    liveText?.trim() || message.parts.some((part) => part.type === "text" && part.text.trim());
  if (message.state === "failed" || !hasText || message.transcriptReading !== "parts") return null;
  return i18n.t("ask:contextLimit", { model: message.modelName ?? i18n.t("ask:thisModel") });
}

export type ChangeEffect = {
  tone: "working" | "done" | "note" | "problem";
  text: string;
  detail?: string;
};

function changedText(part: ToolPart, label: (speaker: number) => string) {
  const speakerAt = (key: string) => label(numberField(part.input, key) ?? 0);
  if (part.toolName === "assign_speaker")
    return i18n.t("ask:assignedSpeaker", { speaker: speakerAt("speaker") });
  if (part.toolName === "merge_speakers")
    return i18n.t("ask:mergedSpeakers", { speaker: speakerAt("speaker"), into: speakerAt("into") });
  if (part.toolName === "replace_in_transcript")
    return i18n.t("ask:replaced", { count: part.resultCount ?? 0 });
  return i18n.t("ask:changedPassage");
}

export function editEffect(
  part: ToolPart,
  label: (speaker: number) => string = (speaker) => i18n.t("ask:speaker", { speaker }),
): ChangeEffect {
  if (part.state === "running") return { tone: "working", text: i18n.t("ask:changingTranscript") };
  if (part.state === "failed") return { tone: "problem", text: i18n.t("ask:changeFailed") };
  if (part.toolName === "rename_speaker") {
    const name = textField(part.input, "name").trim();
    const speaker = i18n.t("ask:speaker", { speaker: numberField(part.input, "speaker") ?? 0 });
    return {
      tone: "done",
      text: name
        ? i18n.t("ask:namedSpeaker", { speaker, name })
        : i18n.t("ask:removedSpeakerName", { speaker }),
    };
  }
  if (changedRevision(part) === null)
    return {
      tone: "note",
      text:
        part.toolName === "replace_in_transcript"
          ? i18n.t("ask:nothingMatched")
          : i18n.t("ask:unchanged"),
    };
  return { tone: "done", text: changedText(part, label) };
}

export function correctionEffect(
  part: ToolPart,
  correction: CorrectionStatus | null | undefined,
): ChangeEffect | null {
  if (part.state === "running") return { tone: "working", text: i18n.t("ask:startingAI") };
  if (part.state === "failed") return { tone: "problem", text: i18n.t("ask:startFailed") };
  if (correction === undefined) return null;
  if (correction === null) return { tone: "note", text: i18n.t("ask:earlierCorrection") };
  const { status, done, total } = correction;
  if (status === "queued" || (status === "running" && total === 0))
    return { tone: "working", text: i18n.t("ask:waitingCorrection") };
  if (status === "running")
    return done >= total
      ? { tone: "working", text: i18n.t("ask:savingCorrections") }
      : {
          tone: "working",
          text: i18n.t("ask:correcting"),
          detail: passageProgress(done, total),
        };
  if (status === "failed")
    return {
      tone: "problem",
      text: i18n.t("ask:correctionFailed", {
        reason: correction.error ? jobError(correction.error) : i18n.t("ask:noResponse"),
      }),
    };
  if (status === "cancelled" || status === "interrupted")
    return { tone: "note", text: i18n.t("ask:correctionStopped") };
  const corrected = correction.correctedCount ?? 0;
  const model = correction.modelName ?? i18n.t("ask:correctAI");
  return corrected > 0
    ? {
        tone: "done",
        text: i18n.t("settings:corrected", { count: corrected }),
        detail: i18n.t("ask:byModel", { model }),
      }
    : { tone: "note", text: i18n.t("ask:nothingToCorrect", { model }) };
}

export const failureActions = {
  busy: "retry",
  server: "retry",
  other: "retry",
  key: "updateKey",
  tools: "changeModel",
  model: "changeModel",
} as const satisfies Record<FailureKind, string>;

export const isEditTool = (part: ToolPart) =>
  part.toolName === "correct_transcript" ||
  part.toolName === "edit_transcript" ||
  part.toolName === "replace_in_transcript" ||
  speakerTools.has(part.toolName);

const numberField = (input: unknown, key: string) => {
  const value = field(input, key);
  return typeof value === "number" ? value : null;
};

export const editRevision = (part: ToolPart) => numberField(part.input, "revision");

export function speakerNameUndo(
  part: ToolPart,
  job: Pick<TranscriptionJob, "resultRevision" | "transcript"> | null | undefined,
): SpeakerRename | null {
  const speaker = numberField(part.input, "speaker");
  if (
    part.toolName !== "rename_speaker" ||
    part.state !== "done" ||
    speaker === null ||
    part.previousName === undefined ||
    part.resultRevision === undefined ||
    job?.resultRevision !== part.resultRevision
  )
    return null;
  const given = textField(part.input, "name").trim();
  const current = job.transcript?.speakers?.find((named) => named.id === speaker)?.name ?? "";
  const previous = part.previousName ?? "";
  return current === given && previous !== given
    ? {
        speaker,
        name: previous,
        expectedName: given,
        expectedResultRevision: part.resultRevision,
      }
    : null;
}

export function changedRevision(part: ToolPart) {
  const before = editRevision(part);
  return part.state === "done" &&
    before !== null &&
    part.revision !== null &&
    part.revision > before
    ? part.revision
    : null;
}

export function modelChanges(messages: readonly ChatMessage[]) {
  const changes = new Map<number, string>();
  let previous: string | null = null;
  for (const message of messages) {
    if (message.role !== "assistant" || !message.modelName) continue;
    if (previous !== null && message.modelName !== previous)
      changes.set(message.seq, message.modelName);
    previous = message.modelName;
  }
  return changes;
}

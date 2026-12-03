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

export function connectionLabel(connection: AiConnection) {
  if (connection.kind !== "server") return providerNames[connection.kind];
  if (!connection.baseUrl) return "Server";
  const url = new URL(connection.baseUrl);
  const name = localServerName(connection.baseUrl);
  if (!name) return `Server at ${url.host}`;
  return connection.reach === "this-computer"
    ? `${name} on this computer`
    : `${name} on ${url.hostname}`;
}

export const reachLabels = {
  "this-computer": "This computer",
  network: "Your network",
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

const toolLabels: Record<string, { now: string; done: string }> = {
  search_library: { now: "Searching the library", done: "Searched the library" },
  read_transcript: { now: "Reading the transcript", done: "Read the transcript" },
  get_recording: { now: "Checking the recording", done: "Checked the recording" },
  list_transcript_changes: { now: "Reading the change history", done: "Read the change history" },
  correct_transcript: { now: "Starting Correct with AI", done: "Started Correct with AI" },
  edit_transcript: { now: "Changing the transcript", done: "Changed the transcript" },
  replace_in_transcript: { now: "Changing the transcript", done: "Changed the transcript" },
  assign_speaker: { now: "Changing the transcript", done: "Changed the transcript" },
  merge_speakers: { now: "Changing the transcript", done: "Changed the transcript" },
  rename_speaker: { now: "Changing the transcript", done: "Changed the transcript" },
};

function scanLabel(
  tense: "now" | "done",
  progress: ActivityProgress | null | undefined,
  partCount: number | null | undefined,
) {
  if (tense === "done")
    return partCount && partCount > 1
      ? `Read the whole transcript in ${partCount} parts`
      : "Read the whole transcript";
  if (progress && progress.total > 0 && progress.done === progress.total)
    return "Bringing the notes together";
  if (progress && progress.total > 1)
    return `Reading the whole transcript, part ${progress.done + 1} of ${progress.total}`;
  return "Reading the whole transcript";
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
    return tense === "now" ? `Searching for “${query}”` : `Searched for “${query}”`;
  const title = titles?.get(textField(activity.input, "mediaId"));
  if (activity.toolName === "read_transcript" && title)
    return tense === "now" ? `Reading ${title}` : `Read ${title}`;
  return toolLabels[activity.toolName]?.[tense] ?? activity.toolName;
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
    const summary = [searched ? "Searched the library" : null, read > 0 ? `read ${read}` : null]
      .filter(Boolean)
      .join(" · ")
      .replace(/^read/u, "Read");
    return summary ? [summary] : [];
  }
  return [...new Set(steps.map((part) => describeTool(part)))].slice(0, 3);
}

export function transcriptReceipt(message: ChatMessage, liveText?: string) {
  const hasText =
    liveText?.trim() || message.parts.some((part) => part.type === "text" && part.text.trim());
  if (message.state === "failed" || !hasText || message.transcriptReading !== "parts") return null;
  return `The whole transcript didn't fit in ${message.modelName ?? "this model"}'s context`;
}

export type ChangeEffect = {
  tone: "working" | "done" | "note" | "problem";
  text: string;
  detail?: string;
};

const places = (count: number) => `${count} ${count === 1 ? "place" : "places"}`;

function changedText(part: ToolPart, label: (speaker: number) => string) {
  const speakerAt = (key: string) => label(numberField(part.input, key) ?? 0);
  if (part.toolName === "assign_speaker") return `Changed the speaker to ${speakerAt("speaker")}`;
  if (part.toolName === "merge_speakers")
    return `Merged ${speakerAt("speaker")} into ${speakerAt("into")}`;
  if (part.toolName === "replace_in_transcript") return `Replaced ${places(part.resultCount ?? 0)}`;
  return "Changed a passage";
}

export function editEffect(
  part: ToolPart,
  label: (speaker: number) => string = (speaker) => `Speaker ${speaker}`,
): ChangeEffect {
  if (part.state === "running") return { tone: "working", text: "Changing the transcript…" };
  if (part.state === "failed") return { tone: "problem", text: "The change couldn't be made" };
  if (part.toolName === "rename_speaker") {
    const name = textField(part.input, "name").trim();
    const speaker = `Speaker ${numberField(part.input, "speaker") ?? 0}`;
    return {
      tone: "done",
      text: name ? `Named ${speaker} “${name}”` : `Removed the name of ${speaker}`,
    };
  }
  if (changedRevision(part) === null)
    return {
      tone: "note",
      text:
        part.toolName === "replace_in_transcript"
          ? "Nothing matched, so nothing changed"
          : "Nothing changed",
    };
  return { tone: "done", text: changedText(part, label) };
}

export function correctionEffect(
  part: ToolPart,
  correction: CorrectionStatus | null | undefined,
): ChangeEffect | null {
  if (part.state === "running") return { tone: "working", text: "Starting Correct with AI…" };
  if (part.state === "failed") return { tone: "problem", text: "Couldn't start Correct with AI" };
  if (correction === undefined) return null;
  if (correction === null)
    return { tone: "note", text: "Correct with AI ran on an earlier transcript" };
  const { status, done, total } = correction;
  if (status === "queued" || (status === "running" && total === 0))
    return { tone: "working", text: "Waiting to correct the transcript…" };
  if (status === "running")
    return done >= total
      ? { tone: "working", text: "Saving the corrections…" }
      : {
          tone: "working",
          text: "Correcting the transcript…",
          detail: passageProgress(done, total),
        };
  if (status === "failed")
    return {
      tone: "problem",
      text: `Couldn't correct the transcript. ${correction.error ?? "The model stopped answering."}`,
    };
  if (status === "cancelled" || status === "interrupted")
    return { tone: "note", text: "Correct with AI stopped before it changed anything" };
  const corrected = correction.correctedCount ?? 0;
  const model = correction.modelName ?? "Correct with AI";
  return corrected > 0
    ? { tone: "done", text: `Corrected ${places(corrected)}`, detail: `By ${model}` }
    : { tone: "note", text: `${model} found nothing to correct` };
}

export const failureActions = {
  busy: "Try again",
  server: "Try again",
  other: "Try again",
  key: "Update key",
  tools: "Change model",
  model: "Change model",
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

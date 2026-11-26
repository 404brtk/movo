import {
  defaultTranscriptExportOptions,
  type SpeakerNamePlacement,
  type Transcript,
  type TranscriptExportFormat,
  type TranscriptExportOptions,
} from "./contracts/transcriptions.ts";
import { transcriptPassages, type TranscriptPassage } from "./transcript-passages.ts";
import {
  passageSpeakers,
  transcriptSpeakers,
  type TranscriptSpeakers,
} from "./transcript-speakers.ts";
import type { TranslationPassage, TranslationResult } from "./contracts/translations.ts";

type ExportPassage = Pick<TranscriptPassage, "startMs" | "endMs" | "text"> & {
  readonly speaker?: number | undefined;
};

type LabeledPassage<Passage extends ExportPassage = ExportPassage> = {
  passage: Passage;
  speaker: string | null;
  turnStart: boolean;
  named: boolean;
};

function labelPassages<Passage extends ExportPassage>(
  passages: readonly Passage[],
  speakers: TranscriptSpeakers,
  placement: SpeakerNamePlacement,
) {
  return passages.map((passage, index): LabeledPassage<Passage> => {
    const speaker =
      placement !== "off" && speakers.labeled && passage.speaker !== undefined
        ? speakers.label(passage.speaker)
        : null;
    const turnStart = index === 0 || passages[index - 1]?.speaker !== passage.speaker;
    return {
      passage,
      speaker,
      turnStart,
      named: speaker !== null && (turnStart || placement === "line"),
    };
  });
}

export function labeledPassages(transcript: Transcript, placement: SpeakerNamePlacement = "turn") {
  return labelPassages(
    transcriptPassages(transcript.words),
    transcriptSpeakers(transcript),
    placement,
  );
}

const labeledTranslation = (
  { passages, speakers }: TranslationResult,
  placement: SpeakerNamePlacement,
): LabeledPassage<TranslationPassage>[] =>
  labelPassages(passages, passageSpeakers(passages, speakers), placement);

function clockTime(milliseconds: number) {
  const hours = Math.floor(milliseconds / 3600000);
  const minutes = Math.floor((milliseconds % 3600000) / 60000);
  const seconds = Math.floor((milliseconds % 60000) / 1000);
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}

const cueTime = (milliseconds: number, separator: "," | ".") =>
  clockTime(milliseconds) + separator + String(milliseconds % 1000).padStart(3, "0");

export function transcriptText(
  transcript: Transcript | TranslationResult,
  { speakers, timestamps }: TranscriptExportOptions = defaultTranscriptExportOptions,
  spokenBy?: readonly number[],
) {
  const passages =
    "words" in transcript
      ? labeledPassages(transcript, speakers)
      : labeledTranslation(transcript, speakers);
  return passages
    .filter(
      ({ passage }) =>
        spokenBy === undefined ||
        (passage.speaker !== undefined && spokenBy.includes(passage.speaker)),
    )
    .map(({ passage, speaker, turnStart, named }, index) => {
      const turnGap = speaker !== null && turnStart && index > 0 ? "\n" : "";
      const time = timestamps ? `[${clockTime(passage.startMs)}] ` : "";
      return turnGap + time + (named ? `${speaker}: ` : "") + passage.text;
    })
    .join("\n");
}

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function cueText(
  format: Exclude<TranscriptExportFormat, "txt">,
  { passage, speaker, named }: LabeledPassage,
) {
  const text = escaped(passage.text);
  if (speaker === null) return text;
  if (format === "vtt") return `<v ${escaped(speaker)}>${text}`;
  return named ? `${escaped(speaker)}: ${text}` : text;
}

export function exportTranscript(
  transcript: Transcript | TranslationResult,
  format: TranscriptExportFormat,
  options: TranscriptExportOptions = defaultTranscriptExportOptions,
) {
  if (format === "txt") return transcriptText(transcript, options);
  const separator = format === "srt" ? "," : ".";
  const passages =
    "words" in transcript
      ? labeledPassages(transcript, options.speakers)
      : labeledTranslation(transcript, options.speakers);
  const cues = passages.map((cue, index) => {
    const start = cueTime(cue.passage.startMs, separator);
    const end = cueTime(Math.max(cue.passage.endMs, cue.passage.startMs + 1), separator);
    return `${index + 1}\n${start} --> ${end}\n${cueText(format, cue)}\n\n`;
  });
  return (format === "vtt" ? "WEBVTT\n\n" : "") + cues.join("");
}

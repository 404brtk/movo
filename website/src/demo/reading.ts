import type { Recording } from "./recording";

type Line = Recording["lines"][number];
export type TranscriptFormat = "TXT" | "SRT" | "VTT";
export type SpokenLine = { start: number; end: number; speaker: string; text: string };

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const words = (text: string) => text.split(" ");

export const lasts = (line: Line) => line.lasts ?? words(line.en).length * 0.36 + 0.5;

export const lineAt = (lines: readonly Line[], time: number) =>
  Math.max(
    0,
    lines.findLastIndex((line) => line.time <= time + 0.001),
  );

export const chapterAt = (recording: Recording, time: number) =>
  recording.chapters.findLastIndex((chapter) => chapter.time <= time);

export const wordAt = (line: Line, time: number) =>
  Math.floor(clamp((time - line.time) / lasts(line), 0, 0.999) * words(line.en).length);

export const seekable = (recording: Recording, time: number) =>
  clamp(time, 0, recording.duration - 0.1);

export const nearestLine = (lines: readonly Line[], time: number) =>
  lines.reduce(
    (best, line) => (Math.abs(line.time - time) < Math.abs(best - time) ? line.time : best),
    0,
  );

export const finished = (recording: Recording, time: number) => {
  const last = recording.lines.at(-1);
  if (!last) throw new Error("A recording needs at least one line");
  return time >= last.time + lasts(last) - 0.1;
};

export function advance(recording: Recording, time: number, seconds: number) {
  const { lines } = recording;
  const index = lineAt(lines, time);
  const line = lines[index];
  if (!line) throw new Error("A recording needs at least one line");
  const next = lines[index + 1];
  const end = line.time + lasts(line) + 0.2;
  const moved = time + seconds;
  if (!next && moved > end) return { time: end - 0.2, playing: false };
  const skipsGap =
    next &&
    moved < next.time &&
    moved > end &&
    chapterAt(recording, next.time) !== chapterAt(recording, time);
  return { time: skipsGap ? next.time : moved, playing: true };
}

const stamp = (seconds: number, separator: string) =>
  new Date(seconds * 1000).toISOString().slice(11, 23).replace(".", separator);

export function transcriptFile(
  format: TranscriptFormat,
  spoken: readonly SpokenLine[],
  clock: (seconds: number) => string,
) {
  if (format === "TXT")
    return (
      spoken.map((line) => `[${clock(line.start)}] ${line.speaker}: ${line.text}`).join("\n") + "\n"
    );
  const subRip = format === "SRT";
  const cues = spoken.map((line, index) => {
    const timing = `${stamp(line.start, subRip ? "," : ".")} --> ${stamp(line.end, subRip ? "," : ".")}`;
    return subRip
      ? `${index + 1}\n${timing}\n${line.speaker}: ${line.text}`
      : `${timing}\n<v ${line.speaker}>${line.text}`;
  });
  return (subRip ? "" : "WEBVTT\n\n") + cues.join("\n\n") + "\n";
}

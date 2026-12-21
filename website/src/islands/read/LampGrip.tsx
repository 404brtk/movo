import { useRef } from "react";
import { clock } from "../../demo/data";
import type { Language, Recording } from "../../demo/recording";

const gripSteps: Record<string, number> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

type ChapterLine = { spoken: Recording["lines"][number]; index: number };

export function LampGrip({
  label,
  chapterLines,
  current,
  line,
  language,
  seek,
  hop,
  togglePlay,
}: {
  label: string;
  chapterLines: ChapterLine[];
  current: number;
  line: Recording["lines"][number];
  language: Language;
  seek: (time: number) => void;
  hop: (step: number) => void;
  togglePlay: () => void;
}) {
  const pointing = useRef(false);
  return (
    <input
      id="grip"
      type="range"
      aria-orientation="vertical"
      aria-label={label}
      min={1}
      max={chapterLines.length}
      step={1}
      value={chapterLines.findIndex(({ index }) => index === current) + 1}
      aria-valuetext={`${clock(line.time)}, ${line[language]}`}
      onPointerDown={() => {
        pointing.current = true;
      }}
      onPointerUp={() => {
        pointing.current = false;
      }}
      onPointerCancel={() => {
        pointing.current = false;
      }}
      onChange={(event) => {
        if (pointing.current) return;
        const target = chapterLines[event.target.valueAsNumber - 1];
        if (target) seek(target.spoken.time);
      }}
      onKeyDown={(event) => {
        const step = gripSteps[event.key];
        if (step !== undefined) {
          event.preventDefault();
          hop(step);
        }
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          togglePlay();
        }
      }}
    />
  );
}

export type { ChapterLine };

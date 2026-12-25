import { AudioWave01Icon } from "@hugeicons/core-free-icons";
import { useLayoutEffect, useRef, useState } from "react";
import type { CustomProperties } from "@/css-properties";
import { Button } from "@/components/ui/button";
import { Icon } from "../../components/Icon";
import { type ActiveCapture, linesHeard, loudness, startCapture } from "../../demo/capture";
import { type HeardLine, type Lane, type Muted, heardLines } from "../../demo/recordings/captured";
import type { Locale, Messages } from "../../i18n/en";
import { OpenTranscript } from "./OpenTranscript";
import { RecordingPill } from "./RecordingPill";
import { focusSource, useCapture, useFrames } from "./useCapture";

const SPEED = 62;
const STROKE = 2.5;
const STROKES = 90;
const HEIGHT = 48;
const NIB = 24;
const PARKED = 17;
const LOWERING_SECONDS = 0.16;
const LETTER = 6.8;
const TEXT_ROWS = 2.4;
const lanes = ["computer", "microphone"] as const satisfies readonly Lane[];
const always: readonly Muted[] = [{ from: 0, to: Infinity }];

const isLifted = (lifted: readonly Muted[], second: number) =>
  lifted.some(({ from, to }) => second >= from && second < to);

function liftedWhile({ source, muted }: ActiveCapture, lane: Lane) {
  if (lane === "microphone") return muted;
  return source === "microphone" ? always : [];
}

const swingAt = (lines: readonly HeardLine[], lane: Lane, stroke: number, gap = STROKE) =>
  loudness(lines, (stroke * gap) / SPEED, lane) * (stroke % 2 ? 0.46 : -0.46) * HEIGHT;

function nibAt(lines: readonly HeardLine[], lane: Lane, second: number) {
  const position = (second * SPEED) / STROKE,
    stroke = Math.floor(position),
    part = position - stroke;
  return swingAt(lines, lane, stroke) * (1 - part) + swingAt(lines, lane, stroke + 1) * part;
}

function trace(
  lines: readonly HeardLine[],
  {
    lane,
    from,
    to,
    gap = STROKE,
    lifted = [],
  }: { lane: Lane; from: number; to: number; gap?: number; lifted?: readonly Muted[] },
) {
  let path = "",
    writing = false;
  for (let stroke = Math.ceil((from * SPEED) / gap); stroke * gap <= to * SPEED; stroke++) {
    if (isLifted(lifted, (stroke * gap) / SPEED)) writing = false;
    else {
      const x = stroke * gap - from * SPEED,
        y = HEIGHT / 2 + swingAt(lines, lane, stroke, gap);
      path += `${writing ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
      writing = true;
    }
  }
  return path;
}

const isNewVoice = (lines: readonly HeardLine[], index: number) =>
  lines.slice(0, index).findLast(({ lane }) => lane === lines[index]?.lane)?.speaker !==
  lines[index]?.speaker;

function Pen({
  lane,
  recording,
  locale,
}: {
  lane: Lane;
  recording: ActiveCapture | undefined;
  locale: Locale;
}) {
  const elapsed = useFrames(recording?.startedAt);
  const arm = useRef<HTMLElement>(null);
  const [reach, setReach] = useState(1);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => setReach(arm.current?.offsetWidth ?? 1));
    if (arm.current) observer.observe(arm.current);
    return () => observer.disconnect();
  }, []);
  const writing = recording && !isLifted(liftedWhile(recording, lane), elapsed);
  const swing = writing
    ? (Math.atan2(-nibAt(linesHeard(recording, locale), lane, elapsed), reach) * 180) / Math.PI
    : PARKED;
  const lowered = Math.min(1, elapsed / LOWERING_SECONDS);
  return (
    <i
      ref={arm}
      className={writing ? "pen" : "pen parked"}
      data-lane={lane}
      aria-hidden="true"
      style={{ rotate: `${(PARKED + (swing - PARKED) * lowered).toFixed(2)}deg` }}
    />
  );
}

function Rolling({
  recording,
  locale,
  before,
}: {
  recording: ActiveCapture;
  locale: Locale;
  before: readonly HeardLine[];
}) {
  const elapsed = useFrames(recording.startedAt);
  const paper = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => setWidth(paper.current?.clientWidth ?? 0), []);
  const lines = linesHeard(recording, locale),
    from = Math.max(0, elapsed - width / SPEED),
    start = width - NIB - (elapsed - from) * SPEED;
  return (
    <div className="rolling" ref={paper} aria-hidden="true">
      <div className="past" style={{ translate: `${(-elapsed * SPEED).toFixed(1)}px` }}>
        <Segments lines={before} locale={locale} />
      </div>
      {lanes.map((lane) => {
        const lifted = liftedWhile(recording, lane),
          path = trace(lines, { lane, from, to: elapsed, lifted }),
          nib = `L${((elapsed - from) * SPEED).toFixed(1)} ${(HEIGHT / 2 + nibAt(lines, lane, elapsed)).toFixed(1)}`;
        return (
          <svg key={lane} data-lane={lane} height={HEIGHT} width={width}>
            <path
              transform={`translate(${start.toFixed(1)} 0)`}
              d={path && !isLifted(lifted, elapsed) ? path + nib : path}
            />
          </svg>
        );
      })}
    </div>
  );
}

function columnOf(lines: readonly HeardLine[], index: number, locale: Locale) {
  const line = lines[index],
    next = lines[index + 1],
    columns = !next || next.lane === line?.lane ? 1 : 2,
    letters = (line?.[locale].length ?? 0) + (isNewVoice(lines, index) ? 8 : 0);
  return {
    "--i": index,
    "--columns": columns,
    "--need": `${Math.ceil((letters * LETTER) / TEXT_ROWS / columns)}px`,
  } satisfies CustomProperties;
}

const holdShortWords = (text: string) => text.replace(/(?<=^| )(\p{L}) /gu, "$1\u00a0");

function Segments({
  lines,
  locale,
  state = "",
  label,
}: {
  lines: readonly HeardLine[];
  locale: Locale;
  state?: "" | "on" | "fresh" | "fresh on";
  label?: string;
}) {
  return (
    <section className={`segments ${state}`} aria-label={label}>
      {lines.map((line, index) => (
        <p key={line.time} data-lane={line.lane} style={columnOf(lines, index, locale)}>
          <svg
            aria-hidden="true"
            viewBox={`0 0 ${(line.lasts * SPEED).toFixed(0)} ${HEIGHT}`}
            preserveAspectRatio="none"
            height={HEIGHT}
          >
            <path
              d={trace(lines, {
                lane: line.lane,
                from: line.time,
                to: line.time + line.lasts,
                gap: (line.lasts * SPEED) / STROKES,
              })}
            />
          </svg>
          {state.endsWith("on") && (
            <span>
              {isNewVoice(lines, index) && <b>{line.speaker} </b>}
              {holdShortWords(line[locale])}
            </span>
          )}
        </p>
      ))}
    </section>
  );
}

export function StripPaper({ label, locale }: { label: string; locale: Locale }) {
  const capture = useCapture();
  const [example] = useState(() => heardLines("call", { locale }));
  const [written, setWritten] = useState<readonly HeardLine[]>(example);
  const finished = capture.phase === "transcribing" || capture.phase === "ready";
  if (finished && capture.lines !== written) setWritten(capture.lines);
  const recording = capture.phase === "recording" ? capture : undefined;
  return (
    <>
      {recording ? (
        <Rolling key={recording.startedAt} recording={recording} locale={locale} before={written} />
      ) : (
        <Segments
          lines={finished ? capture.lines : example}
          locale={locale}
          state={finished ? (capture.phase === "ready" ? "fresh on" : "fresh") : "on"}
          label={label}
        />
      )}
      {lanes.map((lane) => (
        <Pen key={lane} lane={lane} recording={recording} locale={locale} />
      ))}
    </>
  );
}

function captureCall() {
  startCapture("call");
  focusSource("call");
}

export function StripControl({
  t,
  working,
  locale,
}: {
  t: Messages["listening"];
  working: string;
  locale: Locale;
}) {
  const capture = useCapture();
  if (capture.phase === "idle")
    return (
      <Button onClick={captureCall}>
        <Icon icon={AudioWave01Icon} position="inline-start" />
        {t.button}
      </Button>
    );
  if (capture.phase === "recording")
    return <RecordingPill key={capture.startedAt} t={t} recording={capture} locale={locale} />;
  if (capture.phase === "transcribing") return <output className="status active">{working}</output>;
  return (
    <div className="flex items-center gap-2">
      <OpenTranscript source={capture.source} label={t.openTranscript} />
      <Button
        variant="outline"
        size="icon"
        title={t.button}
        aria-label={t.button}
        onClick={captureCall}
      >
        <Icon icon={AudioWave01Icon} />
      </Button>
    </div>
  );
}

import type { Locale } from "../i18n/en";
import { recordings } from "./data";
import {
  type CaptureSource,
  type HeardLine,
  type Lane,
  type Muted,
  captureSources,
  capturedRecording,
  heardLines,
} from "./recordings/captured";

export type ActiveCapture = {
  phase: "recording";
  source: CaptureSource;
  startedAt: number;
  muted: readonly Muted[];
};
export type FinishedCapture = {
  phase: "transcribing" | "ready";
  source: CaptureSource;
  lines: readonly HeardLine[];
};
export type CaptureState = { phase: "idle" } | ActiveCapture | FinishedCapture;

export const TRANSCRIBING_MS = 1800;
const TAIL_SECONDS = 1.5;
const SWELL_SECONDS = 0.18;

const idle: CaptureState = { phase: "idle" };
const listeners = new Set<() => void>();
let state: CaptureState = idle,
  saved: readonly CaptureSource[] = [],
  microphoneOn = true,
  timer: ReturnType<typeof setTimeout> | undefined;

const pageLocale = (): Locale => (document.documentElement.lang === "pl" ? "pl" : "en");

function announce() {
  for (const listener of listeners) listener();
}

function change(next: CaptureState) {
  state = next;
  announce();
}

export function subscribeCapture(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const readCapture = (): CaptureState => state;
export const readSavedCaptures = () => saved;
export const readIdleCapture = (): CaptureState => idle;
export const readMicrophone = () => microphoneOn;
export const readInitialMicrophone = () => true;

export const secondsSince = (startedAt: number) => (Date.now() - startedAt) / 1000;

export const isMuted = ({ muted }: ActiveCapture) => muted.at(-1)?.to === Infinity;

export const linesHeard = ({ source, muted }: ActiveCapture, locale: Locale) =>
  heardLines(source, { muted, locale });

function captureTitle(source: CaptureSource, startedAt: number, locale: Locale) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return `${captureSources[source][locale]}, ${date.format(startedAt)}`;
}

export function startCapture(source: CaptureSource) {
  stopCapture();
  clearTimeout(timer);
  change({
    phase: "recording",
    source,
    startedAt: Date.now(),
    muted: source === "microphone" || microphoneOn ? [] : [{ from: 0, to: Infinity }],
  });
  const ending = heardLines(source, { locale: pageLocale() }).at(-1);
  if (!ending) throw new Error(`Nothing plays in ${source}`);
  timer = setTimeout(stopCapture, (ending.time + ending.lasts + TAIL_SECONDS) * 1000);
}

export function setMicrophone(on: boolean) {
  microphoneOn = on;
  if (state.phase === "recording" && state.source !== "microphone") {
    const now = secondsSince(state.startedAt);
    change({
      ...state,
      muted: on
        ? state.muted.map((span) => (span.to === Infinity ? { ...span, to: now } : span))
        : isMuted(state)
          ? state.muted
          : [...state.muted, { from: now, to: Infinity }],
    });
  } else announce();
}

export function discardCapture() {
  if (state.phase !== "recording") return;
  clearTimeout(timer);
  change(idle);
}

export function stopCapture() {
  if (state.phase !== "recording") return;
  clearTimeout(timer);
  const { source, startedAt, muted } = state,
    seconds = secondsSince(startedAt),
    heard = heardLines(source, { muted, until: seconds, locale: pageLocale() });
  recordings[source] = capturedRecording(source, {
    title: {
      en: captureTitle(source, startedAt, "en"),
      pl: captureTitle(source, startedAt, "pl"),
    },
    seconds: Math.max(1, seconds),
    lines: heard,
  });
  saved = [source, ...saved.filter((other) => other !== source)];
  change({ phase: "transcribing", source, lines: heard });
  timer = setTimeout(() => change({ phase: "ready", source, lines: heard }), TRANSCRIBING_MS);
}

export function loudness(lines: readonly HeardLine[], second: number, lane?: Lane) {
  const spoken = lines.find(
    (line) =>
      (lane === undefined || line.lane === lane) &&
      second >= line.time &&
      second < line.time + line.lasts,
  );
  if (!spoken) return 0.06;
  const moment = second * 1000,
    swell = Math.min(
      1,
      (second - spoken.time) / SWELL_SECONDS,
      (spoken.time + spoken.lasts - second) / SWELL_SECONDS,
    );
  return 0.06 + swell * (0.24 + 0.7 * Math.abs(Math.sin(moment / 97) * Math.sin(moment / 260 + 1)));
}

export const heardLevel = (locale: Locale) =>
  state.phase === "recording"
    ? loudness(linesHeard(state, locale), secondsSince(state.startedAt), "computer")
    : 0;

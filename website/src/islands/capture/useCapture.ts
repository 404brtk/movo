import { useEffect, useState, useSyncExternalStore } from "react";
import { prefersReducedMotion } from "../../components/motion";
import {
  readCapture,
  readIdleCapture,
  readInitialMicrophone,
  readMicrophone,
  secondsSince,
  subscribeCapture,
} from "../../demo/capture";
import type { CaptureSource } from "../../demo/recordings/captured";

const BEAT_MS = 100;

export const useCapture = () =>
  useSyncExternalStore(subscribeCapture, readCapture, readIdleCapture);

export const useMicrophone = () =>
  useSyncExternalStore(subscribeCapture, readMicrophone, readInitialMicrophone);

export function useElapsed(startedAt: number) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setSeconds(secondsSince(startedAt)),
      prefersReducedMotion() ? 1000 : BEAT_MS,
    );
    return () => clearInterval(timer);
  }, [startedAt]);
  return seconds;
}

export function useFrames(startedAt?: number) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (startedAt === undefined) return undefined;
    const show = () => setSeconds(secondsSince(startedAt));
    if (prefersReducedMotion()) {
      const timer = setInterval(show, 1000);
      return () => clearInterval(timer);
    }
    let frame = requestAnimationFrame(function next() {
      show();
      frame = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [startedAt]);
  return seconds;
}

export const focusSource = (source: CaptureSource) =>
  document
    .querySelector<HTMLElement>(`#capture [data-source="${source}"]`)
    ?.focus({ preventScroll: true });

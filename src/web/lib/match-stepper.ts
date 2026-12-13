import i18n from "../i18n.ts";
import { type KeyboardEvent, useState } from "react";

export type StepDirection = 1 | -1;

export function useMatchStepper(count: number) {
  const [current, setCurrent] = useState(0);
  const index = count === 0 ? 0 : Math.min(current, count - 1);
  return {
    index,
    reset: () => setCurrent(0),
    step: (direction: StepDirection) => {
      const next = (count + index + direction) % Math.max(count, 1);
      setCurrent(next);
      return next;
    },
  };
}

export const focusOnMount = (element: HTMLElement | null) => element?.focus();
export const focusPinned = (element: HTMLElement | null) => element?.focus({ preventScroll: true });

export const stepOnEnter =
  (step: (direction: StepDirection) => void) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
  };

export interface MatchCount {
  position: string;
  unit?: string;
}

export function matchCountLabel(
  {
    searching,
    previewCurrent,
    index,
    count,
  }: {
    searching: boolean;
    previewCurrent: boolean;
    index: number;
    count: number;
  },
  unit: "passage" | "match",
): MatchCount {
  if (!searching || !previewCurrent) return { position: "" };
  if (!count)
    return {
      position:
        unit === "passage" ? i18n.t("transcript:noPassages") : i18n.t("transcript:noMatches"),
    };
  return {
    position: i18n.t("transcript:position", { index: index + 1, count }),
    unit:
      unit === "passage"
        ? i18n.t("transcript:passageUnit", { count })
        : i18n.t("transcript:matchUnit", { count }),
  };
}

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

export const stepOnEnter =
  (step: (direction: StepDirection) => void) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
  };

export interface CountUnit {
  one: string;
  many: string;
}

export const counted = (count: number, unit: CountUnit) =>
  `${count} ${count === 1 ? unit.one : unit.many}`;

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
  unit: CountUnit,
): MatchCount {
  if (!searching || !previewCurrent) return { position: "" };
  return count > 0
    ? { position: `${index + 1} of ${count}`, unit: count === 1 ? unit.one : unit.many }
    : { position: `No ${unit.many}` };
}

import type { ReactNode } from "react";
import type { TextRange } from "../../shared/contracts/library.ts";
import { cn } from "../lib/utils.ts";

export function HighlightedText({
  text,
  ranges,
  onTarget,
}: {
  text: string;
  ranges: readonly (TextRange & { emphasis?: "current" | "target" })[];
  onTarget?: (element: HTMLElement | null) => void;
}) {
  const parts: ReactNode[] = [];
  let shown = 0;
  for (const [index, range] of ranges.entries()) {
    parts.push(
      text.slice(shown, range.start),
      <mark
        key={index}
        ref={range.emphasis === "target" ? onTarget : undefined}
        className={cn(
          "rounded-[3px] bg-highlight box-decoration-clone text-inherit shadow-[0_0_0_0.12em_var(--color-highlight)]",
          range.emphasis === "current" &&
            "bg-highlight-strong shadow-[0_0_0_0.12em_var(--color-highlight-strong)]",
          range.emphasis === "target" &&
            "bg-highlight-strong shadow-[0_0_0_0.12em_var(--color-highlight-strong),0_0_0_0.2em_var(--color-primary)]",
        )}
      >
        {text.slice(range.start, range.end)}
      </mark>,
    );
    shown = range.end;
  }
  parts.push(text.slice(shown));
  return parts;
}

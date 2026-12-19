import { useEffect, useState } from "react";

const copiedFeedbackMs = 2000;
export type CopyState = "idle" | "copying" | "copied" | "failed";

export function useCopyText<T>(source: T | null | undefined, text: (value: T) => string) {
  const [copy, setCopy] = useState<{ state: CopyState; source: T } | null>(null);
  const state: CopyState = source != null && copy?.source === source ? copy.state : "idle";

  useEffect(() => {
    if (copy?.state !== "copied") return undefined;
    const timer = setTimeout(() => setCopy(null), copiedFeedbackMs);
    return () => clearTimeout(timer);
  }, [copy]);

  function finishCopy(copied: T, next: "copied" | "failed") {
    setCopy((current) => (current?.source === copied ? { state: next, source: copied } : current));
  }

  async function copyText() {
    if (source == null) return;
    const copied = source;
    setCopy({ state: "copying", source: copied });
    try {
      await navigator.clipboard.writeText(text(copied));
      finishCopy(copied, "copied");
    } catch {
      finishCopy(copied, "failed");
    }
  }

  return { state, copyText };
}

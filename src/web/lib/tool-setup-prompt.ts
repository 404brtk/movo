import { useState } from "react";

export type ToolSetupPromptState = "hidden" | "shown" | "dismissed";

export function nextToolSetupPrompt(
  current: ToolSetupPromptState,
  options: { active: boolean; needed: boolean },
): ToolSetupPromptState {
  if (!options.active) return "hidden";
  if (options.needed && current === "hidden") return "shown";
  return current;
}

export function useToolSetupPrompt(options: { active: boolean; needed: boolean }) {
  const [state, setState] = useState<ToolSetupPromptState>("hidden");
  const next = nextToolSetupPrompt(state, options);
  if (next !== state) setState(next);
  return {
    visible: next === "shown",
    dismiss: () => setState("dismissed"),
  };
}

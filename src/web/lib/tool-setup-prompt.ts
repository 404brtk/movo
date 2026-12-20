import { useState } from "react";

export type ToolSetupPromptState = "hidden" | "shown" | "dismissed";
export type ToolSetupPromptContext = { active: boolean; needed: boolean };

export function nextToolSetupPrompt(
  current: ToolSetupPromptState,
  context: ToolSetupPromptContext,
): ToolSetupPromptState {
  if (!context.active) return "hidden";
  if (context.needed && current === "hidden") return "shown";
  return current;
}

export function useToolSetupPrompt(context: ToolSetupPromptContext) {
  const [state, setState] = useState<ToolSetupPromptState>("hidden");
  const next = nextToolSetupPrompt(state, context);
  if (next !== state) setState(next);
  return {
    visible: next === "shown",
    dismiss: () => setState("dismissed"),
  };
}

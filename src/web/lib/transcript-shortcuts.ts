import { isMac, type KeyPress, pressesModifier, primaryModifier } from "./platform.ts";

export interface Shortcut {
  keys: string;
  matches: (event: KeyPress) => boolean;
}

export const searchShortcut: Shortcut = {
  keys: `${primaryModifier}+KeyF`,
  matches: (event) =>
    event.code === "KeyF" && pressesModifier(event) && !event.shiftKey && !event.altKey,
};

export const replaceShortcut: Shortcut = {
  keys: isMac ? "Shift+Super+KeyH" : "Control+KeyH",
  matches: (event) =>
    event.code === "KeyH" && pressesModifier(event) && event.shiftKey === isMac && !event.altKey,
};

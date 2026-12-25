import { isMac } from "./platform.ts";

export const deleteShortcut = {
  keys: isMac ? "Super+Backspace" : "Delete",
  matches: (event: Pick<KeyboardEvent, "key" | "metaKey">) =>
    event.key === "Delete" || (event.key === "Backspace" && event.metaKey),
};

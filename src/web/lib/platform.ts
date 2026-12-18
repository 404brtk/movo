import { shortcutPlatform } from "./shortcut-keys.ts";

export const platform = shortcutPlatform(globalThis.navigator?.userAgent ?? "");
export const isMac = platform === "mac";
export const primaryModifier = isMac ? "Super" : "Control";

export type KeyPress = Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

export const pressesModifier = (event: KeyPress) => (isMac ? event.metaKey : event.ctrlKey);

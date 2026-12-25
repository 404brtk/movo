type ShortcutPress = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey"
>;
export type ShortcutPlatform = "mac" | "windows" | "linux";

const modifierCodes = /^(Control|Alt|Shift|Meta|OS)(Left|Right)$/u;

const modifiers = [
  { name: "Control", flag: "ctrlKey", mac: "⌃", windows: "Ctrl", linux: "Ctrl" },
  { name: "Alt", flag: "altKey", mac: "⌥", windows: "Alt", linux: "Alt" },
  { name: "Shift", flag: "shiftKey", mac: "⇧", windows: "Shift", linux: "Shift" },
  { name: "Super", flag: "metaKey", mac: "⌘", windows: "Win", linux: "Super" },
] as const;

const keyLabels: Record<string, string> = {
  Slash: "/",
  Escape: "Esc",
  Delete: "Del",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

export const shortcutPlatform = (userAgent: string): ShortcutPlatform =>
  /Mac|iPhone|iPad/u.test(userAgent) ? "mac" : /Windows/u.test(userAgent) ? "windows" : "linux";

export function shortcutKeys(press: ShortcutPress, platform: ShortcutPlatform) {
  if (modifierCodes.test(press.code) || !(press.ctrlKey || press.altKey || press.metaKey))
    return null;
  const key =
    platform !== "mac" && /^[a-z]$/iu.test(press.key)
      ? `Key${press.key.toUpperCase()}`
      : press.code;
  return [...modifiers.filter(({ flag }) => press[flag]).map(({ name }) => name), key].join("+");
}

export const modifierLabel = (
  name: (typeof modifiers)[number]["name"],
  platform: ShortcutPlatform,
) => modifiers.find((modifier) => modifier.name === name)?.[platform] ?? name;

const keyLabel = (code: string, platform: ShortcutPlatform) =>
  platform === "mac" && code === "Backspace"
    ? "⌫"
    : (keyLabels[code] ??
      code
        .replace(/^Key(?=[A-Z]$)/u, "")
        .replace(/^Digit(?=\d$)/u, "")
        .replace(/^Numpad/u, "Num "));

export function shortcutLabels(keys: string, platform: ShortcutPlatform) {
  const parts = keys.split("+");
  const code = parts.at(-1) ?? "";
  return [
    ...modifiers.filter(({ name }) => parts.includes(name)).map((modifier) => modifier[platform]),
    keyLabel(code, platform),
  ];
}

export const shortcutText = (keys: string, platform: ShortcutPlatform) =>
  shortcutLabels(keys, platform).join(platform === "mac" ? "" : "+");

export function ariaShortcut(keys: string) {
  return keys
    .replace("Super+", "Meta+")
    .replace(/Key([A-Z])$/u, "$1")
    .replace(/Slash$/u, "/");
}

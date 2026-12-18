type ShortcutPress = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;
export type ShortcutPlatform = "mac" | "windows" | "linux";

const modifierCodes = /^(Control|Alt|Shift|Meta|OS)(Left|Right)$/u;

const modifiers = [
  { name: "Control", flag: "ctrlKey", mac: "⌃", windows: "Ctrl", linux: "Ctrl" },
  { name: "Alt", flag: "altKey", mac: "⌥", windows: "Alt", linux: "Alt" },
  { name: "Shift", flag: "shiftKey", mac: "⇧", windows: "Shift", linux: "Shift" },
  { name: "Super", flag: "metaKey", mac: "⌘", windows: "Win", linux: "Super" },
] as const;

const arrows: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

export const shortcutPlatform = (userAgent: string): ShortcutPlatform =>
  /Mac|iPhone|iPad/u.test(userAgent) ? "mac" : /Windows/u.test(userAgent) ? "windows" : "linux";

export function shortcutKeys(press: ShortcutPress) {
  if (modifierCodes.test(press.code) || !(press.ctrlKey || press.altKey || press.metaKey))
    return null;
  return [...modifiers.filter(({ flag }) => press[flag]).map(({ name }) => name), press.code].join(
    "+",
  );
}

export function shortcutLabels(keys: string, platform: ShortcutPlatform) {
  const parts = keys.split("+");
  const code = parts.at(-1) ?? "";
  return [
    ...modifiers.filter(({ name }) => parts.includes(name)).map((modifier) => modifier[platform]),
    arrows[code] ??
      code
        .replace(/^Key(?=[A-Z]$)/u, "")
        .replace(/^Digit(?=\d$)/u, "")
        .replace(/^Numpad/u, "Num "),
  ];
}

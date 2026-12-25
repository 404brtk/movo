import { describe, expect, it } from "vitest";
import {
  ariaShortcut,
  shortcutKeys,
  shortcutLabels,
  shortcutPlatform,
  shortcutText,
} from "../../../../src/web/lib/shortcut-keys.ts";

const press = (
  code: string,
  held: Partial<Record<"ctrlKey" | "altKey" | "shiftKey" | "metaKey", boolean>> = {},
) => ({
  code,
  key: code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...held,
});

describe("capture shortcut keys", () => {
  it("records the physical key with its modifiers in a fixed order", () => {
    expect(
      shortcutKeys(press("KeyR", { shiftKey: true, altKey: true, ctrlKey: true }), "windows"),
    ).toBe("Control+Alt+Shift+KeyR");
    expect(shortcutKeys(press("Digit1", { metaKey: true }), "windows")).toBe("Super+Digit1");
  });

  it("registers the typed letter on Windows and X11 and the physical key on macOS", () => {
    const azerty = { ...press("KeyQ", { ctrlKey: true, altKey: true }), key: "a" };
    const qwertz = { ...press("KeyY", { ctrlKey: true, shiftKey: true }), key: "Z" };
    expect(shortcutKeys(azerty, "linux")).toBe("Control+Alt+KeyA");
    expect(shortcutKeys(qwertz, "windows")).toBe("Control+Shift+KeyZ");
    expect(shortcutKeys(azerty, "mac")).toBe("Control+Alt+KeyQ");
  });

  it("waits while only modifiers are held and ignores keys that would interrupt typing", () => {
    expect(shortcutKeys(press("ControlLeft", { ctrlKey: true }), "windows")).toBeNull();
    expect(
      shortcutKeys(press("ShiftRight", { ctrlKey: true, shiftKey: true }), "windows"),
    ).toBeNull();
    expect(shortcutKeys(press("KeyR"), "windows")).toBeNull();
    expect(shortcutKeys(press("KeyR", { shiftKey: true }), "windows")).toBeNull();
  });

  it("shows each platform's own names for the keys", () => {
    const keys = "Control+Alt+Shift+Super+KeyR";
    expect(shortcutLabels(keys, "mac")).toEqual(["⌃", "⌥", "⇧", "⌘", "R"]);
    expect(shortcutLabels(keys, "windows")).toEqual(["Ctrl", "Alt", "Shift", "Win", "R"]);
    expect(shortcutLabels(keys, "linux")).toEqual(["Ctrl", "Alt", "Shift", "Super", "R"]);
    expect(shortcutLabels("Alt+ArrowUp", "linux")).toEqual(["Alt", "↑"]);
    expect(shortcutLabels("Control+Numpad5", "windows")).toEqual(["Ctrl", "Num 5"]);
    expect(shortcutLabels("Control+F9", "windows")).toEqual(["Ctrl", "F9"]);
  });

  it("writes shortcuts as text the way each platform does", () => {
    expect(shortcutText("Control+KeyV", "windows")).toBe("Ctrl+V");
    expect(shortcutText("Super+KeyV", "mac")).toBe("⌘V");
    expect(shortcutText("Delete", "windows")).toBe("Del");
    expect(shortcutText("Super+Backspace", "mac")).toBe("⌘⌫");
    expect(shortcutText("Escape", "linux")).toBe("Esc");
    expect(shortcutText("KeyT", "linux")).toBe("T");
  });

  it("recognizes the platform from the browser identification", () => {
    expect(shortcutPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("mac");
    expect(shortcutPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("windows");
    expect(shortcutPlatform("Mozilla/5.0 (X11; Linux x86_64)")).toBe("linux");
  });
});

it("uses key values and Meta for accessible shortcuts", () => {
  expect(ariaShortcut("Control+KeyF")).toBe("Control+F");
  expect(ariaShortcut("Shift+Super+KeyH")).toBe("Shift+Meta+H");
  expect(ariaShortcut("Alt+Super+Slash")).toBe("Alt+Meta+/");
  expect(ariaShortcut("Control+Enter")).toBe("Control+Enter");
  expect(shortcutLabels("Alt+Super+Slash", "mac")).toEqual(["\u2325", "\u2318", "/"]);
});

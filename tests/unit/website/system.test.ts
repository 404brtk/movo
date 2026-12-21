import { expect, it } from "vitest";
import { detectSystem } from "../../../website/src/system.ts";

it.each([
  ["Windows NT 10.0; Win64; x64", 10, "windows"],
  ["Macintosh; Intel Mac OS X", 0, "mac"],
  ["X11; Linux x86_64", 0, "linux"],
  ["Macintosh; Intel Mac OS X", 5, "mobile"],
  ["iPhone; CPU iPhone OS like Mac OS X", 5, "mobile"],
  ["Linux; Android 15", 1, "mobile"],
  ["X11; CrOS x86_64", 0, undefined],
  ["", 0, undefined],
] as const)(
  "chooses a download for %s with %i touch points",
  (userAgent, maxTouchPoints, system) => {
    expect(detectSystem({ userAgent, maxTouchPoints })).toBe(system);
  },
);

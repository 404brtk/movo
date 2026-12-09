import { describe, expect, it } from "vitest";
import { windowsSystemDirectory } from "../../../../src/server/process/platform.ts";

describe("Windows system directory", () => {
  it("resolves System32 under an absolute SystemRoot", () => {
    expect(windowsSystemDirectory({ SystemRoot: "C:\\Windows" })).toBe("C:\\Windows\\System32");
  });

  it.each([undefined, "", "Windows", "System32\\..\\Windows"])(
    "refuses SystemRoot %j instead of resolving system tools relative to the working directory",
    (SystemRoot) => {
      expect(() => windowsSystemDirectory({ SystemRoot })).toThrow("SystemRoot is unavailable");
    },
  );
});

import { describe, expect, it } from "vitest";
import { nextToolSetupPrompt } from "../../../../src/web/lib/tool-setup-prompt.ts";

describe("tool setup prompt lifecycle", () => {
  it("stays hidden when the tool is already ready", () => {
    expect(nextToolSetupPrompt("hidden", { active: true, needed: false })).toBe("hidden");
  });

  it("opens when needed and stays open once the tool becomes ready until dismissed", () => {
    const shown = nextToolSetupPrompt("hidden", { active: true, needed: true });
    expect(shown).toBe("shown");
    expect(nextToolSetupPrompt(shown, { active: true, needed: false })).toBe("shown");
    expect(nextToolSetupPrompt("dismissed", { active: true, needed: false })).toBe("dismissed");
  });

  it("stays dismissed while active even if the tool is still missing, and resets when inactive", () => {
    expect(nextToolSetupPrompt("dismissed", { active: true, needed: true })).toBe("dismissed");
    const reset = nextToolSetupPrompt("dismissed", { active: false, needed: true });
    expect(reset).toBe("hidden");
    expect(nextToolSetupPrompt(reset, { active: true, needed: true })).toBe("shown");
  });

  it("resets a shown prompt when the dialog becomes inactive", () => {
    expect(nextToolSetupPrompt("shown", { active: false, needed: false })).toBe("hidden");
    expect(nextToolSetupPrompt("shown", { active: false, needed: true })).toBe("hidden");
  });
});

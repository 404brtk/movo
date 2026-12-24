import { expect, it } from "vitest";
import { originalText } from "../../../../src/web/lib/original-text.ts";

const passage = { startMs: 1000, endMs: 2000, speaker: 1 };

it("shows only what the same speaker said when people talk at the same time", () => {
  const originals = [
    { startMs: 0, endMs: 3000, speaker: 2, text: "Chodźmy już." },
    { startMs: 1000, endMs: 2000, speaker: 1, text: "Tak, jasne." },
  ];
  expect(originalText(originals, passage)).toBe("Tak, jasne.");
});

it("finds the original of a translation saved without speakers by its time", () => {
  const originals = [
    { startMs: 0, endMs: 900, text: "Dzień dobry." },
    { startMs: 1000, endMs: 2000, text: "Zaczynamy." },
  ];
  expect(originalText(originals, passage)).toBe("Zaczynamy.");
});

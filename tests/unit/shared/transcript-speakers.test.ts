import { describe, expect, it } from "vitest";
import { transcriptSpeakers } from "../../../src/shared/transcript-speakers.ts";

const spokenBy = (...speakers: number[]) => speakers.map((speaker) => ({ speaker }));
const labeled = (words: { speaker: number }[], known = {}) =>
  transcriptSpeakers({ words, ...known }).labeled;

describe("speaker labels", () => {
  it("follow the requested language without changing given names", () => {
    const transcript = {
      words: spokenBy(1, 2, 3, 4),
      speakers: [{ id: 1, name: "Speaker 7" }],
      self: 2,
      others: 3,
    };
    const labels = (style?: Parameters<typeof transcriptSpeakers>[1]) => {
      const speakers = transcriptSpeakers(transcript, style);
      return speakers.ids.map(speakers.label);
    };
    expect(labels()).toEqual(["Speaker 7", "You", "Others", "Speaker 4"]);
    expect(labels("pl")).toEqual(["Speaker 7", "Ty", "Rozmówcy", "Mówca 4"]);
    expect(labels("model")).toEqual([
      "Speaker 7",
      "Speaker 2 (made this recording)",
      "Others (one or more people)",
      "Speaker 4",
    ]);
  });

  it("prefer a given name and still tell what the speaker is called without it", () => {
    const speakers = transcriptSpeakers({
      words: spokenBy(1, 2),
      speakers: [{ id: 1, name: "Ann" }],
      self: 1,
    });
    expect(speakers.label(1)).toBe("Ann");
    expect(speakers.unnamedLabel(1)).toBe("You");
    expect(speakers.nameOf(2)).toBeNull();
  });

  it("show a single speaker only when it is known who speaks", () => {
    expect(labeled(spokenBy(1))).toBe(false);
    expect(labeled(spokenBy(1), { self: 2 })).toBe(false);
    expect(labeled(spokenBy(1), { self: 1 })).toBe(true);
    expect(labeled(spokenBy(1), { self: 2, others: 1 })).toBe(true);
    expect(labeled(spokenBy(1), { speakers: [{ id: 1, name: "Ann" }] })).toBe(true);
    expect(labeled(spokenBy(1, 2))).toBe(true);
  });

  it("never give the number of You or Others to a new speaker", () => {
    const merged = transcriptSpeakers({ words: spokenBy(1), self: 2, others: 3 });
    expect(merged.ids).toEqual([1]);
    expect([1, 2, 3, 4].map(merged.known)).toEqual([true, true, true, false]);
    expect(merged.nextId).toBe(4);
  });
});

import { describe, expect, it } from "vitest";
import { capturedRecording, heardLines } from "../../../website/src/demo/recordings/captured.ts";

const title = { en: "Video call", pl: "Rozmowa wideo" };
const wholeCall = 17;

const recordCall = (seconds: number, muted: { from: number; to: number }[] = []) =>
  capturedRecording("call", {
    title,
    seconds,
    lines: heardLines("call", { locale: "en", muted, until: seconds }),
  });
const written = (recording: ReturnType<typeof recordCall>) =>
  recording.lines.map(({ en }) => en).join(" ");

describe("captured recording", () => {
  it("ends at the word spoken when it was stopped", () => {
    const recording = recordCall(3.2);
    expect(written(recording)).toBe("Can you hear me? It’s blowing hard out here. I can. When…");
    const last = recording.lines.at(-1);
    expect((last?.time ?? 0) + (last?.lasts ?? Infinity)).toBeLessThanOrEqual(3.2);
  });

  it("leaves out what was said while the microphone was muted", () => {
    const text = written(recordCall(wholeCall, [{ from: 3, to: 5 }]));
    expect(text).toContain("I can. Tomorrow at seven");
    expect(text).not.toContain("When does");
    expect(text).toContain("Then I can change the lamp before that.");
  });

  it("is described only when everything was recorded", () => {
    expect(recordCall(wholeCall).summary?.en).toContain("The lamp has to be changed");
    const incomplete = [recordCall(3.2), recordCall(wholeCall, [{ from: 0, to: Infinity }])];
    for (const recording of incomplete) {
      expect(recording.summary).toBeUndefined();
      expect(recording.chapters[0]?.en).not.toBe("The morning boat");
    }
  });
});

import { expect, it } from "vitest";
import {
  maxWindowCharacters,
  maxWindowMs,
  textWindows,
} from "../../../../src/server/semantic/windows.ts";
import { timedWords } from "../../../helpers/timed-words.ts";

const sentence = (index: number) => `Sentence number ${index} ends here.`;
const sentences = (count: number, everyMs: number) =>
  Array.from({ length: count }, (_, index) =>
    timedWords(index * everyMs, index * everyMs + everyMs - 200, sentence(index)),
  ).flat();

it("keeps a short transcript in one window and leaves an empty one without windows", () => {
  expect(textWindows([])).toEqual([]);
  expect(textWindows(sentences(2, 3000))).toEqual([
    { startMs: 0, text: `${sentence(0)} ${sentence(1)}` },
  ]);
});

it("starts each window with the last passage of the previous one", () => {
  const windows = textWindows(sentences(30, 4000));
  expect(windows.length).toBeGreaterThan(2);
  windows.slice(1).forEach((window, index) => {
    const previous = windows[index];
    expect(previous?.text.endsWith(window.text.slice(0, window.text.indexOf(".") + 1))).toBe(true);
  });
  expect(windows.at(-1)?.text.endsWith(sentence(29))).toBe(true);
});

it("limits each window by duration and length", () => {
  const slow = textWindows(sentences(40, 6000));
  for (const window of slow) {
    const first = Number(/\d+/u.exec(window.text)?.[0]);
    const last = Number(/(\d+) ends here\.$/u.exec(window.text)?.[1]);
    expect((last + 1) * 6000 - 200 - first * 6000).toBeLessThanOrEqual(maxWindowMs);
  }
  const dense = textWindows(sentences(200, 400));
  for (const window of dense) expect(window.text.length).toBeLessThanOrEqual(maxWindowCharacters);
});

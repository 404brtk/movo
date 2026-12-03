import { describe, expect, it } from "vitest";
import {
  alignedRuns,
  changedRuns,
  maxAlignedEdits,
  maxAnchorDepth,
  type ChangedRun,
} from "../../../src/shared/sequence-diff.ts";

const words = (text: string) => text.split(" ").filter(Boolean);

const applyRuns = <T>(before: readonly T[], after: readonly T[], runs: readonly ChangedRun[]) => {
  const result: T[] = [];
  let copied = 0;
  for (const run of runs) {
    result.push(
      ...before.slice(copied, run.beforeStart),
      ...after.slice(run.afterStart, run.afterEnd),
    );
    copied = run.beforeEnd;
  }
  return [...result, ...before.slice(copied)];
};

const unchangedCount = (before: readonly unknown[], runs: readonly ChangedRun[]) =>
  before.length - runs.reduce((total, run) => total + run.beforeEnd - run.beforeStart, 0);

function longestCommonSubsequence(before: readonly number[], after: readonly number[]) {
  const width = after.length + 1;
  const lengths = new Int32Array((before.length + 1) * width);
  const at = (x: number, y: number) => lengths[x * width + y] ?? 0;
  for (let x = before.length - 1; x >= 0; x--)
    for (let y = after.length - 1; y >= 0; y--)
      lengths[x * width + y] =
        before[x] === after[y] ? at(x + 1, y + 1) + 1 : Math.max(at(x + 1, y), at(x, y + 1));
  return at(0, 0);
}

function seededSequences(seed: number) {
  let state = seed;
  const next = (limit: number) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return (state >>> 16) % limit;
  };
  const sequence = () => Array.from({ length: next(12) }, () => next(4));
  return [sequence(), sequence()] as const;
}

const level = (index: number) => `level ${index}`;

function nestedAnchors(levels: number) {
  const anchors = Array.from({ length: maxAlignedEdits }, (_, index) => `anchor ${index}`);
  const base = (changed: string) => anchors.flatMap((anchor) => [anchor, changed]);
  const before = [...base("old"), level(levels)];
  for (let index = levels - 1; index >= 1; index--) {
    if (index === levels - 1) before.push(...anchors);
    before.push(level(index), level(index + 1));
  }
  const after = [
    ...base("new"),
    ...Array.from({ length: levels }, (_, index) => level(levels - index)),
  ];
  return [before, after] as const;
}

describe("changed runs", () => {
  it("separates insertions and removals from the words around them", () => {
    expect(changedRuns(words("a b c d e"), words("a new b c e"))).toEqual([
      { beforeStart: 1, beforeEnd: 1, afterStart: 1, afterEnd: 2 },
      { beforeStart: 3, beforeEnd: 4, afterStart: 4, afterEnd: 4 },
    ]);
  });

  it("turns one sequence into the other while keeping a longest common subsequence", () => {
    let casesWithMatchesBetweenChanges = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const [before, after] = seededSequences(seed);
      const runs = changedRuns(before, after);
      expect(applyRuns(before, after, runs)).toEqual(after);
      expect(unchangedCount(before, runs)).toBe(longestCommonSubsequence(before, after));
      if (runs.length > 1) casesWithMatchesBetweenChanges++;
    }
    expect(casesWithMatchesBetweenChanges).toBeGreaterThan(100);
  });

  it("changes everything between the shared ends when the sequences differ too much to align", () => {
    const before = [
      "start",
      ...Array.from({ length: maxAlignedEdits }, (_, index) => `a${index}`),
      "end",
    ];
    const after = [
      "start",
      ...Array.from({ length: maxAlignedEdits }, (_, index) => `b${index}`),
      "end",
    ];
    expect(changedRuns(before, after)).toEqual([
      { beforeStart: 1, beforeEnd: before.length - 1, afterStart: 1, afterEnd: after.length - 1 },
    ]);
    expect(alignedRuns(before, after)).toBeNull();
    expect(alignedRuns(words("a b c"), words("a x c"))).toEqual(
      changedRuns(words("a b c"), words("a x c")),
    );
  });

  it("aligns more scattered changes than the limit around the items both sequences share once", () => {
    const before = Array.from({ length: 3 * maxAlignedEdits }, (_, index) => `w${index}`);
    const after = before.map((item, index) => (index % 5 === 0 ? `${item} changed` : item));
    after.splice(7, 0, "inserted", "w9");
    const runs = alignedRuns(before, after);
    expect(runs).toHaveLength(before.length / 5 + 1);
    expect(applyRuns(before, after, runs ?? [])).toEqual(after);
  });

  it("aligns one long insertion or removal however long it is", () => {
    const removed = Array.from({ length: 2 * maxAlignedEdits }, (_, index) => `removed ${index}`);
    const before = ["start", ...removed, "end"];
    const after = ["start", "end"];
    const removal = [{ beforeStart: 1, beforeEnd: before.length - 1, afterStart: 1, afterEnd: 1 }];
    expect(alignedRuns(before, after)).toEqual(removal);
    expect(alignedRuns(after, before)).toEqual([
      { beforeStart: 1, beforeEnd: 1, afterStart: 1, afterEnd: before.length - 1 },
    ]);
  });

  it("anchors on the rarest items shared evenly when none is shared once", () => {
    const before = Array.from({ length: maxAlignedEdits + 1 }, () => ["Acme.", "Next."]).flat();
    const after = before.map((item) => (item === "Acme." ? "Apex." : item));
    expect(alignedRuns(before, after)).toHaveLength(maxAlignedEdits + 1);
  });

  it("stops anchoring deeper than the limit", () => {
    expect(alignedRuns(...nestedAnchors(maxAnchorDepth))).not.toBeNull();
    expect(alignedRuns(...nestedAnchors(maxAnchorDepth + 2))).toBeNull();
  });
});

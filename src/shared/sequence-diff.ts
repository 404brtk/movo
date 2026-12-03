export interface ChangedRun {
  beforeStart: number;
  beforeEnd: number;
  afterStart: number;
  afterEnd: number;
}

type Match = readonly [before: number, after: number];

export const maxAlignedEdits = 1000;
export const maxAnchorDepth = 32;

function sharedEdges<T>(before: readonly T[], after: readonly T[]) {
  const shorter = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shorter && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < shorter - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  )
    suffix++;
  return { prefix, suffix };
}

class EditGraph {
  readonly limit: number;
  private readonly offset: number;

  constructor(limit: number) {
    this.limit = limit;
    this.offset = limit + 1;
  }

  emptyFrontier() {
    return new Int32Array(2 * this.limit + 3);
  }

  furthest(frontier: Int32Array, diagonal: number) {
    return frontier[this.offset + diagonal] ?? 0;
  }

  reach(frontier: Int32Array, diagonal: number, x: number) {
    frontier[this.offset + diagonal] = x;
  }

  previousDiagonal(frontier: Int32Array, diagonal: number, edits: number) {
    const fromInsertion =
      diagonal === -edits ||
      (diagonal !== edits &&
        this.furthest(frontier, diagonal - 1) < this.furthest(frontier, diagonal + 1));
    return fromInsertion ? diagonal + 1 : diagonal - 1;
  }
}

function tracedMatches(
  graph: EditGraph,
  frontiers: readonly Int32Array[],
  beforeLength: number,
  afterLength: number,
) {
  const matches: Match[] = [];
  let x = beforeLength;
  let y = afterLength;
  for (const [edits, frontier] of [...frontiers.entries()].toReversed()) {
    const previousDiagonal = graph.previousDiagonal(frontier, x - y, edits);
    const previousX = graph.furthest(frontier, previousDiagonal);
    const previousY = previousX - previousDiagonal;
    while (x > previousX && y > previousY) {
      x--;
      y--;
      matches.push([x, y]);
    }
    x = previousX;
    y = previousY;
  }
  return matches.toReversed();
}

function shortestEditMatches<T>(before: readonly T[], after: readonly T[]): Match[] | null {
  const graph = new EditGraph(Math.min(before.length + after.length, maxAlignedEdits));
  const frontier = graph.emptyFrontier();
  const frontiers: Int32Array[] = [];
  for (let edits = 0; edits <= graph.limit; edits++) {
    frontiers.push(frontier.slice());
    for (let diagonal = -edits; diagonal <= edits; diagonal += 2) {
      const previousDiagonal = graph.previousDiagonal(frontier, diagonal, edits);
      let x = graph.furthest(frontier, previousDiagonal) + (previousDiagonal < diagonal ? 1 : 0);
      let y = x - diagonal;
      while (x < before.length && y < after.length && before[x] === after[y]) {
        x++;
        y++;
      }
      graph.reach(frontier, diagonal, x);
      if (x >= before.length && y >= after.length)
        return tracedMatches(graph, frontiers, before.length, after.length);
    }
  }
  return null;
}

function alignment<T>(before: readonly T[], after: readonly T[]) {
  const { prefix, suffix } = sharedEdges(before, after);
  const middleBefore = before.slice(prefix, before.length - suffix);
  const middleAfter = after.slice(prefix, after.length - suffix);
  return {
    prefix,
    suffix,
    beforeLength: middleBefore.length,
    afterLength: middleAfter.length,
    matches:
      middleBefore.length === 0 || middleAfter.length === 0
        ? []
        : shortestEditMatches(middleBefore, middleAfter),
  };
}

function longestIncreasingChain(pairs: readonly Match[]) {
  const chainEnds: number[] = [];
  const previous: number[] = [];
  pairs.forEach(([, after], index) => {
    let low = 0;
    let high = chainEnds.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((pairs[chainEnds[middle] ?? 0]?.[1] ?? 0) < after) low = middle + 1;
      else high = middle;
    }
    previous[index] = chainEnds[low - 1] ?? -1;
    chainEnds[low] = index;
  });
  const chain: Match[] = [];
  for (let index = chainEnds.at(-1) ?? -1; index >= 0; index = previous[index] ?? -1) {
    const pair = pairs[index];
    if (pair) chain.push(pair);
  }
  return chain.toReversed();
}

function rarestSharedAnchors<T>(before: readonly T[], after: readonly T[]) {
  const positions = new Map<T, { before: number[]; after: number[] }>();
  before.forEach((item, index) => {
    const seen = positions.get(item);
    if (seen) seen.before.push(index);
    else positions.set(item, { before: [index], after: [] });
  });
  after.forEach((item, index) => positions.get(item)?.after.push(index));
  const evenlyShared = [...positions.values()].filter(
    (seen) => seen.before.length === seen.after.length,
  );
  const rarest = evenlyShared.reduce(
    (fewest, seen) => Math.min(fewest, seen.before.length),
    Number.POSITIVE_INFINITY,
  );
  return longestIncreasingChain(
    evenlyShared
      .filter((seen) => seen.before.length === rarest)
      .flatMap((seen) =>
        seen.before.map((beforeIndex, occurrence): Match => [
          beforeIndex,
          seen.after[occurrence] ?? 0,
        ]),
      )
      .toSorted((first, second) => first[0] - second[0]),
  );
}

function anchoredMatches<T>(before: readonly T[], after: readonly T[], depth = 0): Match[] | null {
  if (depth > maxAnchorDepth) return null;
  const anchors = rarestSharedAnchors(before, after);
  if (anchors.length === 0) return null;
  const matches: Match[] = [];
  let beforeStart = 0;
  let afterStart = 0;
  for (const anchor of [...anchors, [before.length, after.length] as const]) {
    const [beforeEnd, afterEnd] = anchor;
    const gap = sequenceMatches(
      before.slice(beforeStart, beforeEnd),
      after.slice(afterStart, afterEnd),
      depth,
    );
    if (!gap) return null;
    for (const [matchBefore, matchAfter] of gap)
      matches.push([beforeStart + matchBefore, afterStart + matchAfter]);
    if (beforeEnd < before.length) matches.push(anchor);
    beforeStart = beforeEnd + 1;
    afterStart = afterEnd + 1;
  }
  return matches;
}

function sequenceMatches<T>(
  before: readonly T[],
  after: readonly T[],
  depth: number,
): Match[] | null {
  const { prefix, suffix, beforeLength, afterLength, matches } = alignment(before, after);
  if (!matches) return anchoredMatches(before, after, depth + 1);
  return [
    ...Array.from({ length: prefix }, (_, index): Match => [index, index]),
    ...matches.map(([matchBefore, matchAfter]): Match => [
      prefix + matchBefore,
      prefix + matchAfter,
    ]),
    ...Array.from({ length: suffix }, (_, index): Match => [
      prefix + beforeLength + index,
      prefix + afterLength + index,
    ]),
  ];
}

export function changedRuns<T>(before: readonly T[], after: readonly T[]): ChangedRun[] {
  const aligned = alignment(before, after);
  return runsBetween({ ...aligned, matches: aligned.matches ?? [] });
}

export function alignedRuns<T>(before: readonly T[], after: readonly T[]): ChangedRun[] | null {
  const aligned = alignment(before, after);
  if (aligned.matches) return runsBetween({ ...aligned, matches: aligned.matches });
  const anchored = anchoredMatches(before, after);
  return (
    anchored &&
    runsBetween({
      prefix: 0,
      beforeLength: before.length,
      afterLength: after.length,
      matches: anchored,
    })
  );
}

function runsBetween({
  prefix,
  beforeLength,
  afterLength,
  matches,
}: {
  prefix: number;
  beforeLength: number;
  afterLength: number;
  matches: readonly Match[];
}) {
  const runs: ChangedRun[] = [];
  let beforeIndex = 0;
  let afterIndex = 0;
  for (const [matchBefore, matchAfter] of [...matches, [beforeLength, afterLength] as const]) {
    if (matchBefore > beforeIndex || matchAfter > afterIndex)
      runs.push({
        beforeStart: prefix + beforeIndex,
        beforeEnd: prefix + matchBefore,
        afterStart: prefix + afterIndex,
        afterEnd: prefix + matchAfter,
      });
    beforeIndex = matchBefore + 1;
    afterIndex = matchAfter + 1;
  }
  return runs;
}

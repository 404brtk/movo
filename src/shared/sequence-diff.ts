export interface ChangedRun {
  beforeStart: number;
  beforeEnd: number;
  afterStart: number;
  afterEnd: number;
}

type Match = readonly [before: number, after: number];

export const maxAlignedEdits = 1000;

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
    beforeLength: middleBefore.length,
    afterLength: middleAfter.length,
    matches: shortestEditMatches(middleBefore, middleAfter),
  };
}

export function changedRuns<T>(before: readonly T[], after: readonly T[]): ChangedRun[] {
  const aligned = alignment(before, after);
  return runsBetween({ ...aligned, matches: aligned.matches ?? [] });
}

export function alignedRuns<T>(before: readonly T[], after: readonly T[]): ChangedRun[] | null {
  const aligned = alignment(before, after);
  return aligned.matches && runsBetween({ ...aligned, matches: aligned.matches });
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

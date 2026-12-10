import { expect, it } from "vitest";
import { fuseRanks } from "../../../../src/server/media/search.ts";
import {
  maxMeaningMatches,
  minimumSimilarity,
  similarityMargin,
  strongestMatches,
  type MeaningMatch,
} from "../../../../src/server/semantic/semantic-search.ts";
import {
  createSimilarity,
  vectorBytes,
  vectorDimensions,
} from "../../../../src/server/semantic/vectors.ts";

const match = (score: number): MeaningMatch => ({ score, startMs: 0, text: "", language: null });

it("compares a query with stored vector bytes and rejects vectors of another size", () => {
  const query = new Float32Array(vectorDimensions);
  query[3] = 0.6;
  query[7] = 0.8;
  const stored = new Float32Array(vectorDimensions);
  stored[7] = 1;
  const similarity = createSimilarity(query);
  expect(similarity(vectorBytes(stored))).toBeCloseTo(0.8);
  const unaligned = new Uint8Array(vectorDimensions * 4 + 1);
  unaligned.set(vectorBytes(stored), 1);
  expect(similarity(unaligned.subarray(1))).toBeCloseTo(0.8);
  expect(() => similarity(new Uint8Array(12))).toThrow(/12 bytes/u);
  expect(() => vectorBytes(new Float32Array(3))).toThrow(/384 numbers/u);
});

it("keeps only recordings close to the best match and above the minimum", () => {
  const best = minimumSimilarity + similarityMargin + 0.05;
  const kept = strongestMatches(
    new Map([
      ["far", match(best - similarityMargin - 0.01)],
      ["best", match(best)],
      ["close", match(best - similarityMargin)],
    ]),
  );
  expect([...kept.keys()]).toEqual(["best", "close"]);
  expect(strongestMatches(new Map([["weak", match(minimumSimilarity - 0.01)]])).size).toBe(0);
  const many = new Map(
    Array.from({ length: maxMeaningMatches + 5 }, (_, index) => [`${index}`, match(0.95)]),
  );
  expect(strongestMatches(many).size).toBe(maxMeaningMatches);
});

it("ranks recordings found both ways first and leaves out filtered recordings", () => {
  const fused = fuseRanks(
    new Map([
      ["words-first", -9],
      ["both", -5],
      ["hidden", -20],
    ]),
    ["meaning-first", "both"],
    new Set(["words-first", "both", "meaning-first"]),
  );
  const order = [...fused.entries()].toSorted(([, first], [, second]) => first - second);
  expect(order.map(([id]) => id)).toEqual(["both", "words-first", "meaning-first"]);
  expect(fused.has("hidden")).toBe(false);
});

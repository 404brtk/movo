import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { searchModel } from "../../src/server/models/catalog.ts";
import { createModels } from "../../src/server/models/models.ts";
import { createProcessEncoder } from "../../src/server/semantic/encoder.ts";
import { documentPrompt, queryPrompt } from "../../src/server/semantic/semantic-search.ts";
import { vectorDimensions } from "../../src/server/semantic/vectors.ts";
import { openTestDatabase } from "../helpers/test-database.ts";

const similarity = (first: Float32Array, second: Float32Array) =>
  first.reduce((sum, value, index) => sum + value * (second[index] ?? 0), 0);

it("finds an English passage for a Polish question with the cached model", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-real-meaning-"));
  const { database, close } = await openTestDatabase(directory);
  const models = createModels({ database });
  try {
    const files = await Effect.runPromise(models.resolve(searchModel.id));
    if (!files.search || !files.searchData || !files.tokenizer || !files.tokenizerConfig)
      throw new Error("The search model is missing a file.");
    const encoder = createProcessEncoder({
      model: files.search,
      tokenizer: files.tokenizer,
      tokenizerConfig: files.tokenizerConfig,
    });
    try {
      const [question, budget, cooking, long] = await encoder.encode([
        `${queryPrompt}Ile pieniędzy wydamy w przyszłym roku?`,
        `${documentPrompt("Team meeting")}Next year we plan to spend two million on new equipment.`,
        `${documentPrompt("Team meeting")}We cooked pasta with tomatoes and basil for dinner.`,
        `${documentPrompt("Team meeting")}${"A very long transcript passage about the weather. ".repeat(400)}`,
      ]);
      if (!question || !budget || !cooking || !long) throw new Error("A vector is missing.");
      for (const vector of [question, budget, cooking, long]) {
        expect(vector).toHaveLength(vectorDimensions);
        expect(Math.hypot(...vector)).toBeCloseTo(1, 4);
      }
      expect(similarity(question, budget)).toBeGreaterThan(similarity(question, cooking));
    } finally {
      await encoder.close();
    }
  } finally {
    await Effect.runPromise(models.close());
    await close();
    await rm(directory, { recursive: true, force: true });
  }
});

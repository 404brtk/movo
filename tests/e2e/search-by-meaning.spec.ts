import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { expect, test as base } from "@playwright/test";
import { openDatabase } from "../../src/server/db/database.ts";
import { createApp } from "../../src/server/http/app.ts";
import { createMediaTools } from "../../src/server/media-tools/tools.ts";
import { createModels } from "../../src/server/models/models.ts";
import { createSemanticSearch } from "../../src/server/semantic/semantic-search.ts";
import { createTranscriptions } from "../../src/server/transcriptions/jobs.ts";
import type { MediaItem } from "../../src/shared/contracts/media.ts";
import type { SearchByMeaningStatus } from "../../src/shared/contracts/search-by-meaning.ts";
import type { TranscriptionJob } from "../../src/shared/contracts/transcriptions.ts";
import { serveBrowserApp } from "../helpers/browser-server.ts";
import { conceptVector } from "../helpers/concept-encoder.ts";
import { timedWords } from "../helpers/timed-words.ts";

const test = base.extend<{ library: { origin: string; meeting: MediaItem } }>({
  library: async ({ request }, use) => {
    const directory = await mkdtemp(join(tmpdir(), "movo-browser-meaning-"));
    try {
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const database = yield* openDatabase(join(directory, "app.sqlite"));
            const config = { dataDirectory: directory };
            const tools = createMediaTools(config);
            const models = createModels({ database, cacheDirectory: join(directory, "hf-cache") });
            yield* Effect.addFinalizer(() => models.close());
            const searchByMeaning = createSemanticSearch(
              database,
              {
                resolve: () =>
                  Effect.succeed({
                    search: "model",
                    searchData: "model data",
                    tokenizer: "tokenizer",
                    tokenizerConfig: "config",
                  }),
                install: () => Effect.void,
              },
              {
                createEncoder: () => ({
                  encode: (texts) => Promise.resolve(texts.map(conceptVector)),
                  close: () => Promise.resolve(),
                }),
                pollMs: 50,
              },
            );
            yield* searchByMeaning.start();
            const transcriptions = createTranscriptions(database, config, tools, {
              check: () => Effect.void,
              transcribe: () =>
                Effect.succeed({
                  language: "pl",
                  words: [
                    ...timedWords(0, 900, "Źródło budżetu jest jasne."),
                    ...timedWords(1000, 1900, "Plan spotkania na jutro."),
                  ],
                }),
            });
            yield* transcriptions.start();
            const app = createApp(database, config, resolve("dist/web"), {
              tools,
              models,
              transcriptions,
              searchByMeaning,
            });
            const origin = yield* serveBrowserApp(app);
            yield* Effect.promise(async () => {
              const uploaded = await request.post(`${origin}/api/media`, {
                data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
                headers: { "x-file-name": encodeURIComponent("Łódź meeting.wav") },
              });
              expect(uploaded.status()).toBe(201);
              const meeting: MediaItem = await uploaded.json();
              const statusUrl = `${origin}/api/media/${meeting.id}/transcription`;
              expect((await request.post(statusUrl)).status()).toBe(202);
              await expect
                .poll(async () => {
                  const job: TranscriptionJob = await (await request.get(statusUrl)).json();
                  return job.status;
                })
                .toBe("completed");
              const meaningUrl = `${origin}/api/search-by-meaning`;
              expect((await request.put(meaningUrl, { data: { enabled: true } })).status()).toBe(
                200,
              );
              await expect
                .poll(async () => {
                  const status: SearchByMeaningStatus = await (
                    await request.get(meaningUrl)
                  ).json();
                  return `${status.indexed}/${status.total}`;
                })
                .toBe("1/1");
              await use({ origin, meeting });
            });
          }),
        ),
      );
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  },
});

test("finds a recording by meaning and opens the passage at its time", async ({
  page,
  library,
}) => {
  await page.goto(library.origin);
  const search = page.getByRole("combobox", { name: "Search" });
  await search.fill("pieniądze");
  await expect(page.getByRole("status").filter({ hasText: "recording" })).toHaveText(
    "1 recording ·",
  );
  const matches = page.getByRole("list", { name: "Matches in Łódź meeting" });
  const passage = matches.getByRole("link", {
    name: "0:00 Similar in meaning: Źródło budżetu jest jasne. Plan spotkania na jutro.",
  });
  await expect(passage).toBeVisible();
  await expect(passage.locator("mark")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Search in this recording" })).toHaveCount(0);

  await search.fill("budżetu");
  const wordMatch = matches.getByRole("link", { name: /^0:00 ?Źródło budżetu jest jasne\.$/u });
  await expect(wordMatch.locator("mark")).toHaveText("budżetu");

  await search.fill("pieniądze");
  await passage.click();
  await expect(page).toHaveURL(`${library.origin}/media/${library.meeting.id}?startMs=0`);
});

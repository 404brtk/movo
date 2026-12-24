import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { expect, test as base, type Page } from "@playwright/test";
import { aiConnections, askSettings } from "../../src/server/ask/ask.schema.ts";
import { openDatabase } from "../../src/server/db/database.ts";
import { createApp } from "../../src/server/http/app.ts";
import { createMediaTools } from "../../src/server/media-tools/tools.ts";
import { createModels } from "../../src/server/models/models.ts";
import { createTranscriptions } from "../../src/server/transcriptions/jobs.ts";
import { createTranslations } from "../../src/server/translations/jobs.ts";
import type { TranscriptionJob } from "../../src/shared/contracts/transcriptions.ts";
import { serveBrowserApp } from "../helpers/browser-server.ts";
import { timedWords } from "../helpers/timed-words.ts";
import {
  isOverviewRequest,
  requestedPassages,
  translationModel,
} from "../helpers/translation-model.ts";

const english: Record<string, string> = {
  "Dzień dobry wszystkim.": "Good morning everyone.",
  "Zaczynamy spotkanie.": "We start the meeting.",
};

const test = base.extend<{ recording: { title: string; url: string; origin: string } }>({
  recording: async ({ request }, use) => {
    const directory = await mkdtemp(join(tmpdir(), "movo-browser-translation-"));
    try {
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const database = yield* openDatabase(join(directory, "app.sqlite"));
            const config = { dataDirectory: directory };
            const tools = createMediaTools(config);
            const models = createModels({ database, cacheDirectory: join(directory, "hf-cache") });
            yield* Effect.addFinalizer(() => models.close());
            const transcriptions = createTranscriptions(database, config, tools, {
              check: () => Effect.void,
              transcribe: () =>
                Effect.succeed({
                  language: "pl",
                  words: [
                    ...timedWords(100, 900, "Dzień dobry wszystkim."),
                    ...timedWords(1000, 1800, "Zaczynamy spotkanie."),
                  ],
                }),
            });
            yield* transcriptions.start();
            const connectionId = randomUUID();
            database
              .insert(aiConnections)
              .values({
                id: connectionId,
                kind: "openai",
                apiKey: "test-key",
                createdAt: 1,
                verifiedAt: 1,
              })
              .run();
            database
              .insert(askSettings)
              .values({
                id: 1,
                connectionId,
                modelId: "test-model",
                modelName: "Test model",
                contextTokens: 4096,
              })
              .run();
            const translations = createTranslations(database, () =>
              translationModel(async (options) => {
                await new Promise((resolveDelay) => setTimeout(resolveDelay, 400));
                if (isOverviewRequest(options))
                  return JSON.stringify({
                    summary: null,
                    keyPoints: [],
                    chapters: [[0, "Opening"]],
                  });
                return JSON.stringify(
                  requestedPassages(options).map(([id, text]) => [id, english[text] ?? text]),
                );
              }),
            );
            yield* translations.start();
            const app = createApp(database, config, resolve("dist/web"), {
              tools,
              models,
              transcriptions,
              translations,
            });
            const origin = yield* serveBrowserApp(app);
            yield* Effect.promise(async () => {
              const title = `Spotkanie ${randomUUID()}`;
              const uploaded = await request.post(`${origin}/api/media`, {
                data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
                headers: { "x-file-name": encodeURIComponent(`${title}.wav`) },
              });
              expect(uploaded.status()).toBe(201);
              const media: { id: string } = await uploaded.json();
              const statusUrl = `${origin}/api/media/${media.id}/transcription`;
              expect((await request.post(statusUrl)).status()).toBe(202);
              await expect
                .poll(async () => {
                  const job: TranscriptionJob = await (await request.get(statusUrl)).json();
                  return job.status;
                })
                .toBe("completed");
              await use({ title, url: `${origin}/media/${media.id}`, origin });
            });
          }),
        ),
      );
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  },
});

const panelOf = (page: Page) => page.getByRole("region", { name: "Transcription", exact: true });
const languageMenu = (page: Page) => panelOf(page).getByRole("button", { name: /^Language:/u });

test("translates the whole recording in the background and keeps the chosen language", async ({
  page,
  recording,
}, testInfo) => {
  await page.goto(recording.url);
  const panel = panelOf(page);
  await expect(panel.getByText("Dzień dobry wszystkim.", { exact: true })).toBeVisible();
  await expect(languageMenu(page)).toHaveAccessibleName("Language: Polish");

  await languageMenu(page).click();
  await page.getByRole("menuitem", { name: "Translate to another language…" }).click();
  const dialog = page.getByRole("dialog", { name: "Translate this recording" });
  await expect(dialog.getByText("Sends 2 passages to OpenAI.")).toBeVisible();
  await dialog.getByRole("combobox", { name: "Translate to" }).click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "Translate to" })).toHaveText("English");
  await dialog.getByRole("button", { name: "Translate", exact: true }).click();
  await expect(dialog).toBeHidden();

  await expect(panel.getByText(/^Translating to English…/u)).toBeVisible();
  await expect(panel.getByText("Dzień dobry wszystkim.", { exact: true })).toBeVisible();
  await expect(panel.getByText("English is ready", { exact: true })).toBeVisible();
  await expect(panel.getByText("Dzień dobry wszystkim.", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Show English", exact: true }).click();

  await expect(panel.getByText("Good morning everyone.", { exact: true })).toBeVisible();
  await expect(languageMenu(page)).toHaveAccessibleName("Language: English");
  await expect(page).toHaveURL(/language=en/u);
  await panel.getByRole("button", { name: "Export transcript", exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /^Download SRT/u }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`${recording.title}.en.srt`);
  const path = testInfo.outputPath("english.srt");
  await download.saveAs(path);
  expect(readFileSync(path, "utf8")).toContain("Good morning everyone.");

  const passage = panel.getByRole("listitem").filter({ hasText: "We start the meeting." });
  await passage.hover();
  await passage.getByRole("button", { name: /^Edit passage at/u }).click();
  const editor = panel.getByRole("form", { name: /^Edit passage at/u });
  await expect(editor.getByText("Polish original:")).toBeVisible();
  await expect(editor.getByText("Zaczynamy spotkanie.")).toBeVisible();
  await editor.getByLabel("Passage text").fill("Let us begin the meeting.");
  await editor.getByRole("button", { name: "Save passage" }).click();
  await expect(panel.getByText("Let us begin the meeting.", { exact: true })).toBeVisible();

  await page.goto(recording.url);
  await expect(panel.getByText("Let us begin the meeting.", { exact: true })).toBeVisible();
  await languageMenu(page).click();
  await page.getByRole("menuitemradio", { name: /^Polish/u }).click();
  await expect(panel.getByText("Zaczynamy spotkanie.", { exact: true })).toBeVisible();
  await page.goto(recording.url);
  await expect(panel.getByText("Zaczynamy spotkanie.", { exact: true })).toBeVisible();
});

test("fits the language menu and the English page on a narrow phone", async ({
  page,
  recording,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const api = recording.url.replace("/media/", "/api/media/");
  const job: TranscriptionJob = await (await page.request.get(`${api}/transcription`)).json();
  const started = await page.request.post(`${api}/translations`, {
    data: {
      sourceRevision: job.revision,
      language: "en",
      sourceLanguage: "pl",
      fresh: false,
      model: (await (
        await page.request.get(`${recording.origin}/api/ask/default`)
      ).json()) as unknown,
    },
  });
  expect(started.status()).toBe(202);
  await page.goto(`${recording.url}?language=en`);
  const panel = panelOf(page);
  await expect(panel.getByText("Good morning everyone.", { exact: true })).toBeVisible();
  await languageMenu(page).click();
  await expect(page.getByRole("menuitemradio", { name: /^English/u })).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("restores a chapter deleted while reading a translation in every language", async ({
  page,
  recording,
}) => {
  const api = recording.url.replace("/media/", "/api/media/");
  expect(
    (
      await page.request.post(`${api}/chapters`, { data: { startMs: 0, title: "Początek" } })
    ).status(),
  ).toBe(201);
  const job: TranscriptionJob = await (await page.request.get(`${api}/transcription`)).json();
  const started = await page.request.post(`${api}/translations`, {
    data: {
      sourceRevision: job.revision,
      language: "en",
      sourceLanguage: "pl",
      fresh: false,
      model: (await (
        await page.request.get(`${recording.origin}/api/ask/default`)
      ).json()) as unknown,
    },
  });
  expect(started.status()).toBe(202);
  await page.goto(`${recording.url}?language=en`);
  const chapters = page.getByRole("navigation", { name: "Chapters" });
  const opening = chapters.getByRole("button", { name: "0:00 Opening", exact: true });
  await expect(opening).toBeVisible();

  await opening.focus();
  await page.keyboard.press("Delete");
  await expect(opening).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(opening).toBeVisible();

  await page.goto(`${recording.url}?language=original`);
  await expect(chapters.getByRole("button", { name: "0:00 Początek", exact: true })).toBeVisible();
});

test("keeps the language menu and offers a retry when a translation fails to load", async ({
  page,
  recording,
}) => {
  const api = recording.url.replace("/media/", "/api/media/");
  const job: TranscriptionJob = await (await page.request.get(`${api}/transcription`)).json();
  const started = await page.request.post(`${api}/translations`, {
    data: {
      sourceRevision: job.revision,
      language: "en",
      sourceLanguage: "pl",
      fresh: false,
      model: (await (
        await page.request.get(`${recording.origin}/api/ask/default`)
      ).json()) as unknown,
    },
  });
  expect(started.status()).toBe(202);
  await expect
    .poll(async () => (await page.request.get(`${api}/translations/en`)).status())
    .toBe(200);
  let failing = true;
  await page.route("**/api/media/*/translations/en", (route) =>
    failing
      ? route.fulfill({ status: 503, json: { error: "The translation could not be read." } })
      : route.fallback(),
  );
  await page.goto(`${recording.url}?language=en`);
  const panel = panelOf(page);
  await expect(panel.getByText("The translation could not be read.")).toBeVisible();
  await expect(languageMenu(page)).toHaveAccessibleName("Language: English");

  failing = false;
  await panel.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(panel.getByText("Good morning everyone.", { exact: true })).toBeVisible();

  failing = true;
  await page.goto(`${recording.url}?language=en`);
  await languageMenu(page).click();
  await page.getByRole("menuitemradio", { name: /^Polish/u }).click();
  await expect(panel.getByText("Dzień dobry wszystkim.", { exact: true })).toBeVisible();

  failing = false;
  let release: (() => void) | undefined;
  const held = new Promise<void>((open) => {
    release = open;
  });
  await page.route("**/api/media/*/translations/en", async (route) => {
    await held;
    await route.fallback();
  });
  await page.setViewportSize({ width: 480, height: 800 });
  await page.goto(`${recording.url}?language=en`);
  await panel.getByRole("button", { name: "Ask", exact: true }).click();
  const ask = page.getByRole("complementary", { name: "Ask about this recording" });
  await ask.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("complementary", { name: "History" });
  await expect(history.getByText("Loading history…")).toBeVisible();
  await expect(history.getByRole("button", { name: "Close history" })).toBeVisible();
  release?.();
  await expect(history.getByRole("list", { name: "Transcript versions" })).toBeVisible();
});

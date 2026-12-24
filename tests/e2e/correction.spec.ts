import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { expect, test as base, type Page } from "@playwright/test";
import { aiConnections, askSettings } from "../../src/server/ask/ask.schema.ts";
import { createCorrections } from "../../src/server/corrections/corrections.ts";
import { openDatabase } from "../../src/server/db/database.ts";
import { createApp } from "../../src/server/http/app.ts";
import { createMediaTools } from "../../src/server/media-tools/tools.ts";
import { createModels } from "../../src/server/models/models.ts";
import { createTranscriptions } from "../../src/server/transcriptions/jobs.ts";
import type { CorrectionStatus } from "../../src/shared/contracts/corrections.ts";
import type { TranscriptionJob } from "../../src/shared/contracts/transcriptions.ts";
import { serveBrowserApp } from "../helpers/browser-server.ts";
import { timedWords } from "../helpers/timed-words.ts";
import {
  isTermRequest,
  requestedPassages,
  translationModel,
} from "../helpers/translation-model.ts";

function gate() {
  const opener = { open: () => undefined as void };
  const released = new Promise<void>((resolveGate) => {
    opener.open = resolveGate;
  });
  return { released, release: () => opener.open() };
}

const test = base.extend<{
  recording: { origin: string; url: string; title: string; release: () => void };
}>({
  recording: async ({ request }, use) => {
    const directory = await mkdtemp(join(tmpdir(), "movo-browser-correction-"));
    const { released, release } = gate();
    try {
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const database = yield* openDatabase(join(directory, "app.sqlite"));
            const config = { dataDirectory: directory };
            const tools = createMediaTools(config);
            const models = createModels({ database, cacheDirectory: join(directory, "hf-cache") });
            yield* Effect.addFinalizer(() => models.close());
            const transcriptions = createTranscriptions(
              database,
              config,
              tools,
              {
                check: () => Effect.void,
                transcribe: (_request, report) =>
                  Effect.sync(() => {
                    report.device({ backend: "cpu", name: "Test CPU" });
                    return {
                      language: "en",
                      words: [
                        ...timedWords(0, 900, "We deploy kubernetis daily."),
                        ...timedWords(1000, 1900, "Kubernetis keeps running."),
                      ],
                    };
                  }),
              },
              {
                wakeCorrections: () => corrections.wake(),
                abortCorrection: (attempt) => corrections.abort(attempt),
              },
            );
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
              .values({ id: 1, connectionId, modelId: "test-model", modelName: "Test model" })
              .run();
            const model = translationModel(async (options) => {
              await released;
              if (isTermRequest(options)) return '["Kubernetes"]';
              return JSON.stringify(
                requestedPassages(options).map(([id, text]) => [
                  id,
                  text.replace(/kubernetis/giu, "Kubernetes"),
                ]),
              );
            });
            const corrections = createCorrections(database, transcriptions, () => model);
            yield* transcriptions.start();
            yield* corrections.start();
            const app = createApp(database, config, resolve("dist/web"), {
              tools,
              models,
              transcriptions,
              corrections,
            });
            const origin = yield* serveBrowserApp(app);
            yield* Effect.promise(async () => {
              const uploaded = await request.post(`${origin}/api/media`, {
                data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
                headers: { "x-file-name": encodeURIComponent(`Correction ${randomUUID()}.wav`) },
              });
              expect(uploaded.status()).toBe(201);
              const media: { id: string; title: string } = await uploaded.json();
              const statusUrl = `${origin}/api/media/${media.id}/transcription`;
              expect((await request.post(statusUrl)).status()).toBe(202);
              await expect
                .poll(async () => {
                  const job: TranscriptionJob = await (await request.get(statusUrl)).json();
                  return job.status;
                })
                .toBe("completed");
              await use({
                origin,
                url: `${origin}/media/${media.id}`,
                title: media.title,
                release,
              });
            });
          }),
        ),
      );
    } finally {
      release();
      await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  },
});

const passages = (page: Page) =>
  page
    .getByRole("region", { name: "Transcription", exact: true })
    .getByRole("list", { name: "Timestamped passages" })
    .getByRole("listitem");

test("corrects the transcript from More actions and lists every correction in History", async ({
  page,
  recording,
}) => {
  await page.goto(recording.url);
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Correct with AI" }).click();
  await expect(page.getByText("Correcting the transcript…")).toBeVisible();
  await expect(page.getByText("Checking 2 passages. You can keep reading.")).toBeVisible();
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Correcting with AI…" })).toBeDisabled();
  await page.keyboard.press("Escape");

  recording.release();
  await expect(page.getByText("Corrected 2 places")).toBeVisible();
  await expect(page.getByText("By Test model.")).toBeVisible();
  await expect(passages(page)).toHaveText([
    /We deploy Kubernetes daily\./u,
    /Kubernetes keeps running\./u,
  ]);
  await expect(page.getByText(/ · corrected with AI$/u)).toBeVisible();
  await page.getByRole("button", { name: "Show changes" }).click();
  const history = page.getByRole("complementary", { name: "History" });
  await expect(
    history.getByRole("list", { name: "Transcript versions" }).getByRole("listitem").first(),
  ).toContainText(/^Corrected with AI2 corrections · .* · by Test model/u);
  await expect(
    history.getByRole("list", { name: "Changed places" }).getByRole("listitem"),
  ).toHaveText(["0:00kubernetis → Kubernetes", "0:01Kubernetis → Kubernetes"]);

  await history.getByRole("button", { name: "Close history" }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(passages(page)).toHaveText([
    /We deploy kubernetis daily\./u,
    /Kubernetis keeps running\./u,
  ]);
  await expect(page.getByText("Corrected 2 places")).toHaveCount(0);
  await expect(page.getByText(/ · edited$/u)).toBeVisible();
});

test("starts a correction from a library row and offers to open the recording", async ({
  page,
  recording,
}) => {
  await page.goto(recording.origin);
  await page
    .getByRole("button", { name: `More actions for ${recording.title}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Correct with AI" }).click();
  await expect(page.getByText(`Correcting “${recording.title}” with AI`)).toBeVisible();
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page).toHaveURL(recording.url);
  await expect(page.getByText("Checking 2 passages. You can keep reading.")).toBeVisible();
  recording.release();
  await expect(page.getByText("Corrected 2 places")).toBeVisible();
});

test("shows the corrected words when the page first sees a correction after it finished", async ({
  page,
  request,
  recording,
}) => {
  const correctionUrl = recording.url.replace("/media/", "/api/media/") + "/correction";
  expect((await request.post(correctionUrl)).ok()).toBe(true);
  await page.route(correctionUrl, async (route) => {
    recording.release();
    await expect
      .poll(async () => {
        const correction: CorrectionStatus | null = await (await request.get(correctionUrl)).json();
        return correction?.status;
      })
      .toBe("completed");
    await route.continue();
  });

  await page.goto(recording.url);
  await expect(passages(page)).toHaveText([
    /We deploy Kubernetes daily\./u,
    /Kubernetes keeps running\./u,
  ]);
});

test("corrects a new transcript automatically once Settings turn it on", async ({
  page,
  recording,
}) => {
  recording.release();
  await page.goto(`${recording.origin}/settings`);
  const toggle = page.getByRole("switch", { name: "Correct with AI" });
  await expect(
    page.getByText("After each transcription, Test model fixes misheard names"),
  ).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await page.reload();
  await expect(toggle).toBeChecked();

  await page.goto(recording.url);
  await expect(passages(page).first()).toContainText("We deploy kubernetis daily.");
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Transcribe again", exact: true }).click();
  await page.getByRole("menuitem", { name: "No speaker labels", exact: true }).click();
  await expect(passages(page).first()).toContainText("We deploy Kubernetes daily.");
  await page
    .getByRole("region", { name: "Transcription", exact: true })
    .getByRole("button", { name: "History" })
    .click();
  await expect(
    page.getByRole("list", { name: "Transcript versions" }).getByRole("listitem").first(),
  ).toContainText("Corrected with AI");
});

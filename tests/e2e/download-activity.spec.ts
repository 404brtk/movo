import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { Schema } from "effect";
import type { DownloadJob } from "../../src/shared/contracts/downloads.ts";
import { ModelCatalog } from "../../src/shared/contracts/models.ts";

const transcriptionModel = "parakeet-ultra-q8";

async function downloadingModel(page: Page) {
  const real = Schema.decodeUnknownSync(ModelCatalog)(
    await (await page.request.get("/api/models")).json(),
  );
  const catalog: ModelCatalog = {
    ...real,
    models: real.models.map((model) =>
      model.id === transcriptionModel
        ? {
            ...model,
            state: "missing",
            installation: {
              phase: "downloading",
              downloadedBytes: Math.round(model.bytes * 0.41),
              error: null,
            },
          }
        : model,
    ),
  };
  await page.route("**/api/models", (route) => route.fulfill({ json: catalog }));
}

const runningJob = (): DownloadJob => ({
  id: randomUUID(),
  url: "https://www.youtube.com/watch?v=activity",
  preset: "video-1080p",
  tagIds: [],
  transcribe: false,
  title: "An interview with a very long title that has to stay inside the popover",
  durationSeconds: null,
  status: "running",
  phase: "downloading",
  downloadedBytes: 1024,
  totalBytes: 4096,
  error: null,
  cleanupError: null,
  mediaId: null,
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

test("links a single model download to Settings", async ({ page }) => {
  await downloadingModel(page);
  await page.route("**/api/downloads", (route) => route.fulfill({ json: [] }));
  await page.goto("/");
  const activity = page.getByRole("link", { name: "Downloading · 41%" });
  await expect(activity).toBeVisible();
  await activity.click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("link", { name: /Downloading/ })).toHaveCount(0);
});

test("lists a model and a video downloading together and opens each one's page", async ({
  page,
}) => {
  await downloadingModel(page);
  await page.route("**/api/downloads", (route) => route.fulfill({ json: [runningJob()] }));
  await page.goto("/");
  await page.getByRole("button", { name: "Downloading · 2" }).click();
  const popover = page.getByRole("dialog", { name: "Active downloads" });
  await expect(popover.getByRole("progressbar")).toHaveCount(2);
  const title = popover.getByText(/An interview with a very long title/);
  const box = await popover.boundingBox();
  const titleBox = await title.boundingBox();
  expect(titleBox && box && titleBox.x + titleBox.width <= box.x + box.width).toBe(true);
  await popover.getByRole("link", { name: "Downloads" }).click();
  await expect(page).toHaveURL(/\/downloads$/);
  await expect(popover).toBeHidden();
});

test("scrolls a long list of downloads inside the window", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.route("**/api/downloads", (route) =>
    route.fulfill({
      json: [
        ...Array.from({ length: 11 }, runningJob),
        {
          ...runningJob(),
          status: "queued",
          phase: "queued",
          downloadedBytes: 0,
          totalBytes: null,
        },
      ] satisfies DownloadJob[],
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Downloading · 12" }).click();
  const popover = page.getByRole("dialog", { name: "Active downloads" });
  const box = await popover.boundingBox();
  expect(box && box.y + box.height <= 480).toBe(true);
  const last = popover.getByRole("link", { name: "Downloads" }).last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(popover.getByText("Waiting in queue")).toBeInViewport();
});

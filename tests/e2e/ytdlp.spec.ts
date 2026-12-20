import { expect, test } from "@playwright/test";
import type { YtdlpStatus } from "../../src/shared/contracts/media-tools.ts";

const url = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
const missing: YtdlpStatus = {
  ytdlp: { state: "missing" },
  download: {
    provider: "yt-dlp",
    sourceUrl: "https://github.com/yt-dlp/yt-dlp/releases/tag/2026.10.26",
    version: "2026.10.26",
    bytes: 23575744,
  },
  installation: { phase: "idle", downloadedBytes: 0, error: null },
};

test("installs yt-dlp before checking a link and returns focus after setup", async ({ page }) => {
  let status = missing;
  let previews = 0;
  await page.route("**/api/ytdlp", (route) => route.fulfill({ json: status }));
  await page.route("**/api/ytdlp/install", async (route) => {
    expect(route.request().method()).toBe("POST");
    status = {
      ...missing,
      installation: { phase: "downloading", downloadedBytes: 1024, error: null },
    };
    await route.fulfill({ status: 202, json: status });
  });
  await page.route("**/api/downloads/preview", async (route) => {
    previews++;
    await route.fulfill({
      json: { url, title: "A source recording", durationSeconds: 2, saved: [] },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Download from link", exact: true }).click();
  const links = page.getByRole("textbox", { name: "Add links" });
  await links.fill(url);
  await links.press("Enter");
  await expect(page.getByRole("heading", { name: "yt-dlp is needed", exact: true })).toBeVisible();
  expect(previews).toBe(0);
  await page.getByRole("button", { name: "Download yt-dlp", exact: true }).click();
  await expect(page.getByRole("progressbar", { name: "Downloading yt-dlp" })).toBeVisible();
  status = {
    ...missing,
    ytdlp: { state: "ready", source: "managed", version: "2026.10.26" },
    installation: { phase: "complete", downloadedBytes: missing.download?.bytes ?? 0, error: null },
  };
  await expect(page.getByRole("heading", { name: "yt-dlp is ready", exact: true })).toBeVisible();
  const readyRegion = page.getByRole("region", { name: "yt-dlp is ready" });
  await expect(readyRegion.getByRole("paragraph")).toHaveText(
    "You can download recordings from links.",
  );
  await readyRegion.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("region", { name: "yt-dlp is ready" })).toHaveCount(0);
  await expect(links).toBeFocused();
  await expect(page.getByText("A source recording", { exact: true })).toBeVisible();
  expect(previews).toBe(1);
});

test("does not show yt-dlp setup after installing yt-dlp from Settings earlier in the session", async ({
  page,
}) => {
  let status = missing;
  let previews = 0;
  await page.route("**/api/ytdlp", (route) => route.fulfill({ json: status }));
  await page.route("**/api/ytdlp/install", async (route) => {
    status = {
      ...missing,
      ytdlp: { state: "ready", source: "managed", version: "2026.10.26" },
      installation: {
        phase: "complete",
        downloadedBytes: missing.download?.bytes ?? 0,
        error: null,
      },
    };
    await route.fulfill({ status: 202, json: status });
  });
  await page.route("**/api/downloads/preview", async (route) => {
    previews++;
    await route.fulfill({
      json: { url, title: "Already ready source", durationSeconds: 2, saved: [] },
    });
  });

  await page.goto("/settings");
  await page.getByRole("button", { name: "Download yt-dlp", exact: true }).click();
  await expect(page.getByRole("heading", { name: "yt-dlp is needed", exact: true })).toBeVisible();
  await page
    .getByRole("region", { name: "yt-dlp is needed" })
    .getByRole("button", { name: "Download yt-dlp", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "yt-dlp is ready", exact: true })).toBeVisible();
  const readyRegion = page.getByRole("region", { name: "yt-dlp is ready" });
  await expect(readyRegion.getByRole("paragraph")).toHaveText(
    "You can download recordings from links.",
  );
  await readyRegion.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Download from link", exact: true }).click();
  const links = page.getByRole("textbox", { name: "Add links" });
  await links.fill(url);
  await links.press("Enter");
  await expect(page.getByText("Already ready source", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "yt-dlp is ready" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "yt-dlp is needed", exact: true })).toHaveCount(0);
  expect(previews).toBe(1);
});

test("does not show yt-dlp ready panel after installing from a collection view and returning", async ({
  page,
}) => {
  const playlistUrl = "https://www.youtube.com/playlist?list=PLabcdefghijk";
  const playlistVideoUrl = "https://www.youtube.com/watch?v=bbbbbbbbbbb";
  let status = missing;
  await page.route("**/api/ytdlp", (route) => route.fulfill({ json: status }));
  await page.route("**/api/ytdlp/install", async (route) => {
    status = {
      ...missing,
      ytdlp: { state: "ready", source: "managed", version: "2026.10.26" },
      installation: {
        phase: "complete",
        downloadedBytes: missing.download?.bytes ?? 0,
        error: null,
      },
    };
    await route.fulfill({ status: 202, json: status });
  });
  await page.route("**/api/downloads/collection", (route) =>
    route.fulfill({
      json: {
        title: "Sample playlist",
        videos: [{ url: playlistVideoUrl, title: "Playlist clip", durationSeconds: 12 }],
        nextCursor: null,
      },
    }),
  );
  await page.route("**/api/downloads/preview", (route) =>
    route.fulfill({
      json: { url, title: "Initial link", durationSeconds: 2, saved: [] },
    }),
  );

  await page.goto("/");
  await page.getByRole("button", { name: "Download from link", exact: true }).click();
  const links = page.getByRole("textbox", { name: "Add links" });
  await links.fill(url);
  await links.press("Enter");
  await expect(page.getByRole("heading", { name: "yt-dlp is needed", exact: true })).toBeVisible();

  await links.fill(playlistUrl);
  await links.press("Enter");
  await expect(page.getByRole("heading", { name: "Choose videos", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Download yt-dlp", exact: true }).click();
  await expect(page.getByText("Playlist clip", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to links", exact: true }).click();

  await expect(page.getByText("Initial link", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "yt-dlp is ready" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "yt-dlp is needed", exact: true })).toHaveCount(0);
});

test("offers yt-dlp setup again after reopening when dismissed while missing", async ({ page }) => {
  await page.route("**/api/ytdlp", (route) => route.fulfill({ json: missing }));
  await page.goto("/");
  await page.getByRole("button", { name: "Download from link", exact: true }).click();
  const links = page.getByRole("textbox", { name: "Add links" });
  await links.fill(url);
  await links.press("Enter");
  await expect(page.getByRole("heading", { name: "yt-dlp is needed", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Not now", exact: true }).click();
  await expect(page.getByRole("heading", { name: "yt-dlp is needed", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Download from link", exact: true }).click();
  await expect(page.getByRole("heading", { name: "yt-dlp is needed", exact: true })).toBeVisible();
});

test("hides stale installation failures once yt-dlp becomes ready", async ({ page }) => {
  let status: YtdlpStatus = {
    ...missing,
    installation: { phase: "failed", downloadedBytes: 0, error: "Temporary download error." },
  };
  await page.route("**/api/ytdlp", (route) => route.fulfill({ json: status }));
  await page.route("**/api/ytdlp/install", async (route) => {
    status = {
      ...missing,
      ytdlp: { state: "ready", source: "system", version: "2026.10.26" },
      installation: { phase: "failed", downloadedBytes: 0, error: "Temporary download error." },
    };
    await route.fulfill({ status: 202, json: status });
  });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Download yt-dlp", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Temporary download error.");
  await page.getByRole("button", { name: "Retry download", exact: true }).click();
  await expect(page.getByRole("heading", { name: "yt-dlp is ready", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("explains manual yt-dlp setup where automatic downloads are unavailable", async ({ page }) => {
  await page.route("**/api/ytdlp", (route) =>
    route.fulfill({ json: { ...missing, download: null } }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Download from link", exact: true }).click();
  const links = page.getByRole("textbox", { name: "Add links" });
  await links.fill(url);
  await links.press("Enter");
  await expect(page.getByText(/add it to PATH or set YTDLP_PATH/u)).toBeVisible();
  await expect(page.getByRole("button", { name: "Download yt-dlp", exact: true })).toHaveCount(0);
});

import { expect, test } from "@playwright/test";
import type { YtdlpStatus } from "../../src/shared/contracts/media-tools.ts";

const url = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
const missing: YtdlpStatus = {
  ytdlp: { state: "missing" },
  download: {
    provider: "yt-dlp",
    license: "GPL v3+",
    sourceUrl: "https://github.com/yt-dlp/yt-dlp/releases/tag/2026.10.26",
    version: "2026.10.26",
    bytes: 23575744,
  },
  managed: { installed: false, action: "install" },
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
  await expect(page.getByRole("heading", { name: "yt-dlp", exact: true })).toBeVisible();
  expect(previews).toBe(0);
  await page.getByRole("button", { name: "Download yt-dlp", exact: true }).click();
  await expect(page.getByRole("progressbar", { name: "Downloading yt-dlp" })).toBeVisible();
  const liveStatus = await page.getByText("Downloading yt-dlp…", { exact: true }).elementHandle();
  status = {
    ...missing,
    ytdlp: { state: "ready", source: "managed", version: "2026.10.26" },
    managed: { installed: true, action: null },
    installation: { phase: "complete", downloadedBytes: missing.download?.bytes ?? 0, error: null },
  };
  await expect(page.getByRole("region", { name: "yt-dlp", exact: true })).toHaveCount(0);
  await expect(page.getByText("yt-dlp is ready", { exact: true })).toHaveAttribute(
    "aria-live",
    "polite",
  );
  expect(await liveStatus?.textContent()).toBe("yt-dlp is ready");
  await expect(links).toBeFocused();
  await expect(page.getByText("A source recording", { exact: true })).toBeVisible();
  expect(previews).toBe(1);
});

test("explains manual yt-dlp setup where automatic downloads are unavailable", async ({ page }) => {
  await page.route("**/api/ytdlp", (route) =>
    route.fulfill({
      json: { ...missing, download: null, managed: { installed: false, action: null } },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Download from link", exact: true }).click();
  const links = page.getByRole("textbox", { name: "Add links" });
  await links.fill(url);
  await links.press("Enter");
  await expect(page.getByText(/add it to PATH or set YTDLP_PATH/u)).toBeVisible();
  await expect(page.getByRole("button", { name: "Download yt-dlp", exact: true })).toHaveCount(0);
  const instructions = page.getByText(/add it to PATH or set YTDLP_PATH/u);
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(instructions).toBeHidden();
  await expect(links).toBeFocused();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Download from link", exact: true }).click();
  await expect(instructions).toBeVisible();
});

test("replaces, updates and removes only Movo's own yt-dlp in Settings", async ({ page }) => {
  const system = { state: "ready", source: "system", version: "2026.09.30" } as const;
  const managed = { state: "ready", source: "managed", version: "2026.10.20" } as const;
  let status: YtdlpStatus = { ...missing, ytdlp: system };
  const requests: string[] = [];
  await page.route("**/api/ytdlp", (route) => {
    const method = route.request().method();
    if (method === "DELETE") {
      requests.push(method);
      status = { ...missing, ytdlp: system };
    }
    return route.fulfill({ json: status });
  });
  await page.route("**/api/ytdlp/install", (route) => {
    requests.push(route.request().method());
    expect(route.request().postData()).toBeNull();
    status = {
      ...status,
      installation: { phase: "downloading", downloadedBytes: 1024, error: null },
    };
    return route.fulfill({ status: 202, json: status });
  });
  await page.goto("/settings");
  const row = page.getByRole("region", { name: "yt-dlp", exact: true });
  const details = row.getByRole("button", { name: "yt-dlp details" });
  await expect(row.getByText(/2026\.09\.30 · system copy/u)).toBeVisible();
  await expect(row.getByRole("button", { name: "Download yt-dlp" })).toHaveCount(0);
  await details.click();
  await row.getByRole("button", { name: "Download yt-dlp" }).click();
  await expect(row.getByRole("progressbar", { name: "Downloading yt-dlp" })).toBeVisible();

  status = {
    ...missing,
    ytdlp: managed,
    managed: { installed: true, action: "update" },
    installation: { phase: "failed", downloadedBytes: 0, error: "The download was interrupted." },
  };
  await expect(row.getByText(/2026\.10\.20 · private copy/u)).toBeVisible();
  await expect(row.getByRole("alert")).toContainText("The download was interrupted.");
  await row.getByRole("button", { name: "Retry download" }).click();
  await expect(row.getByRole("progressbar", { name: "Downloading yt-dlp" })).toBeVisible();

  status = {
    ...missing,
    ytdlp: { ...managed, version: "2026.10.26" },
    managed: { installed: true, action: null },
    installation: { phase: "complete", downloadedBytes: 23575744, error: null },
  };
  await expect(row.getByText(/2026\.10\.26 · private copy/u)).toBeVisible();
  await row.getByRole("button", { name: "Remove private copy: yt-dlp" }).click();
  await expect(row.getByText(/2026\.09\.30 · system copy/u)).toBeVisible();
  await expect(row.getByRole("heading", { name: "yt-dlp", exact: true })).toBeFocused();
  expect(requests).toEqual(["POST", "POST", "DELETE"]);
});

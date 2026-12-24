import { expect, type Page, test } from "@playwright/test";
import { Schema } from "effect";
import type { MediaToolsStatus, YtdlpStatus } from "../../src/shared/contracts/media-tools.ts";
import { ModelCatalog } from "../../src/shared/contracts/models.ts";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const idle = { phase: "idle", downloadedBytes: 0, error: null } as const;
const downloading = { phase: "downloading", downloadedBytes: 1024, error: null } as const;
const download = {
  provider: "Example builds",
  license: "GPL v3" as const,
  sourceUrl: "https://example.com/builds",
  version: "1.0",
  bytes: 50_000_000,
};

async function firstStart(
  page: Page,
  {
    transcriptionState = "missing",
    ytdlpFails = false,
    speakersCached = false,
    speakersSaved = false,
  }: {
    transcriptionState?: "missing" | "ready";
    ytdlpFails?: boolean;
    speakersCached?: boolean;
    speakersSaved?: boolean;
  } = {},
) {
  const installs: string[] = [];
  let onboardingCompleted = false;
  let mediaTools: MediaToolsStatus = {
    ffprobe: { state: "missing" },
    ffmpeg: { state: "missing" },
    download,
    installation: idle,
  };
  let ytdlp: YtdlpStatus = { ytdlp: { state: "missing" }, download, installation: idle };
  const real = await page.request.get("/api/models");
  const realCatalog = Schema.decodeUnknownSync(ModelCatalog)(await real.json());
  let catalog: ModelCatalog = {
    ...realCatalog,
    speakerModelId: speakersSaved ? "pyannote-wespeaker" : null,
    models: realCatalog.models.map((model) => ({
      ...model,
      state:
        model.role === "transcription"
          ? transcriptionState
          : speakersCached && model.id === "pyannote-wespeaker"
            ? "ready"
            : "missing",
      installation: idle,
    })),
  };
  await page.route("**/api/onboarding", (route) =>
    route.fulfill({ json: { completed: onboardingCompleted } }),
  );
  await page.route("**/api/onboarding/complete", (route) => {
    installs.push(`${route.request().method()} onboarding/complete`);
    onboardingCompleted = true;
    return route.fulfill({ json: { completed: true } });
  });
  await page.route("**/api/models/speaker-labels", (route) => {
    installs.push(`${route.request().method()} speaker-labels ${route.request().postData()}`);
    return route.fulfill({ json: { speakerModelId: "pyannote-wespeaker" } });
  });
  await page.route(
    (url) => url.pathname === "/api/media",
    async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), items: [] } });
    },
  );
  await page.route("**/api/models", (route) => route.fulfill({ json: catalog }));
  await page.route("**/api/media-tools", (route) => route.fulfill({ json: mediaTools }));
  await page.route("**/api/ytdlp", (route) => route.fulfill({ json: ytdlp }));
  await page.route("**/api/media-tools/install", (route) => {
    installs.push(`${route.request().method()} media-tools`);
    mediaTools = { ...mediaTools, installation: downloading };
    return route.fulfill({ status: 202, json: mediaTools });
  });
  await page.route("**/api/ytdlp/install", (route) => {
    installs.push(`${route.request().method()} ytdlp`);
    if (ytdlpFails)
      return route.fulfill({ status: 503, json: { error: "The yt-dlp download failed." } });
    ytdlp = { ...ytdlp, installation: downloading };
    return route.fulfill({ status: 202, json: ytdlp });
  });
  await page.route("**/api/models/*/install", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    installs.push(`${route.request().method()} model:${id}`);
    catalog = {
      ...catalog,
      models: catalog.models.map((model) =>
        model.id === id ? { ...model, installation: downloading } : model,
      ),
    };
    return route.fulfill({
      status: 202,
      json: catalog.models.find((model) => model.id === id),
    });
  });
  return installs;
}

test("guides the first start from language to the library", async ({ page }) => {
  const installs = await firstStart(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "movo" })).toBeVisible();
  await page.getByRole("button", { name: "Polski", exact: true }).click();
  await page.getByRole("button", { name: "Dalej" }).click();

  await expect(page.getByRole("heading", { name: "Co chcesz robić z nagraniami?" })).toBeVisible();
  await expect(page.getByText("Krok 2 z 3")).toBeAttached();
  await expect(page.getByRole("checkbox", { name: /Pobierać z linków/ })).toBeChecked();
  const speakers = page.getByRole("checkbox", { name: /Rozpoznawać mówców/ });
  await expect(speakers).not.toBeChecked();
  await speakers.click();
  await expect(speakers).toBeChecked();
  await expect(page.getByRole("link", { name: "Example builds" })).toHaveCount(0);
  await expect(page.getByText("Wymagane", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pobierz" }).click();

  await expect(page.getByRole("heading", { name: "Podłącz model AI" })).toBeVisible();
  await expect(page.getByText(/Claude Code, Codex i Antigravity/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Kopiuj polecenie MCP" })).toHaveCount(0);
  await page.getByRole("button", { name: "Jak połączyć?" }).click();
  const endpoint = new URL("/mcp", page.url()).href;
  await expect(page.getByText(`claude mcp add --transport http movo ${endpoint}`)).toBeVisible();
  await page.getByRole("button", { name: "Ukryj instrukcję" }).click();
  expect(installs.toSorted()).toEqual([
    "POST media-tools",
    "POST model:parakeet-ultra-q8",
    "POST model:pyannote-wespeaker",
    "POST ytdlp",
  ]);
  await page.getByRole("button", { name: "Pomiń" }).click();

  await expect(page.getByRole("heading", { name: "Biblioteka", exact: true })).toBeVisible();
  expect(installs).toContain("POST onboarding/complete");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Biblioteka", exact: true })).toBeVisible();
});

test("downloads only the required parts when the extras are unchecked", async ({ page }) => {
  const installs = await firstStart(page);
  await page.goto("/");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("checkbox", { name: /Download from links/ }).click();
  await page.getByRole("button", { name: "Download" }).click();
  await expect(page.getByRole("heading", { name: "Connect an AI model" })).toBeVisible();
  expect(installs.toSorted()).toEqual(["POST media-tools", "POST model:parakeet-ultra-q8"]);
});

test("keeps the started downloads visible when one of them fails to start", async ({ page }) => {
  await firstStart(page, { ytdlpFails: true });
  await page.goto("/");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Download" }).click();

  await expect(page.getByRole("alert")).toHaveText("The yt-dlp download failed.");
  await expect(
    page.getByRole("heading", { name: "What do you want to do with recordings?" }),
  ).toBeVisible();
  await expect(page.getByText("Downloading · 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Back" })).toBeEnabled();
});

test("turns on speaker labels when their model is already downloaded", async ({ page }) => {
  const installs = await firstStart(page, { speakersCached: true });
  await page.goto("/");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("checkbox", { name: /Download from links/ }).click();
  await page.getByRole("checkbox", { name: /Tell speakers apart/ }).click();
  await page.getByRole("button", { name: "Download" }).click();
  await expect(page.getByRole("heading", { name: "Connect an AI model" })).toBeVisible();
  expect(installs.toSorted()).toEqual([
    "POST media-tools",
    "POST model:parakeet-ultra-q8",
    'PUT speaker-labels {"speakerModelId":"pyannote-wespeaker"}',
  ]);
});

test("downloads the saved speaker model again when its files are gone", async ({ page }) => {
  const installs = await firstStart(page, { speakersSaved: true });
  await page.goto("/");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("checkbox", { name: /Download from links/ }).click();
  await expect(page.getByRole("checkbox", { name: /Tell speakers apart/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Download" }).click();
  await expect(page.getByRole("heading", { name: "Connect an AI model" })).toBeVisible();
  expect(installs.toSorted()).toEqual([
    "POST media-tools",
    "POST model:parakeet-ultra-q8",
    "POST model:pyannote-wespeaker",
  ]);
});

test("retries when the onboarding check fails instead of skipping to the library", async ({
  page,
}) => {
  await firstStart(page);
  let reachable = false;
  await page.route("**/api/onboarding", (route) =>
    reachable
      ? route.fallback()
      : route.fulfill({ status: 503, json: { error: "Onboarding status is unavailable." } }),
  );
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Onboarding status is unavailable.");
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toHaveCount(0);

  reachable = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "movo" })).toBeVisible();
});

test("locks the choices while the downloads are starting", async ({ page }) => {
  const installs = await firstStart(page);
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/media-tools/install", async (route) => {
    await held;
    return route.fallback();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Download" }).click();

  await expect(page.getByRole("checkbox", { name: /Tell speakers apart/ })).toBeDisabled();
  await expect(page.getByRole("checkbox", { name: /Download from links/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Back" })).toBeDisabled();
  release?.();
  await expect(page.getByRole("heading", { name: "Connect an AI model" })).toBeVisible();
  expect(installs.toSorted()).toEqual([
    "POST media-tools",
    "POST model:parakeet-ultra-q8",
    "POST ytdlp",
  ]);
});

test("opens each step at its top with focus inside it", async ({ page }) => {
  await firstStart(page);
  await page.setViewportSize({ width: 400, height: 560 });
  await page.goto("/");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Download" }).click();

  const heading = page.getByRole("heading", { name: "Connect an AI model" });
  await expect(heading).toBeInViewport();
  expect(await page.evaluate(() => document.getElementById("app-content")?.scrollTop)).toBe(0);
  await expect(page.locator(":focus")).toContainText("Connect an AI model");
});

test("waits for the setup status, with a retry, before moving past the required downloads", async ({
  page,
}) => {
  const installs = await firstStart(page);
  let reachable = false;
  await page.route("**/api/ytdlp", (route) =>
    reachable
      ? route.fallback()
      : route.fulfill({ status: 503, json: { error: "The yt-dlp status is unavailable." } }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("alert")).toHaveText("The yt-dlp status is unavailable.");
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(installs).toEqual([]);

  reachable = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download" })).toBeEnabled();
});

test("still offers onboarding when the transcription model is already cached", async ({ page }) => {
  const installs = await firstStart(page, { transcriptionState: "ready" });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "movo" })).toBeVisible();
  await page.getByRole("button", { name: "English", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("checkbox", { name: /Download from links/ }).click();
  await page.getByRole("button", { name: "Download" }).click();
  await expect(page.getByRole("heading", { name: "Connect an AI model" })).toBeVisible();
  expect(installs).toEqual(["POST media-tools"]);
});

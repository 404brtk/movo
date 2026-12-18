import { expect, test } from "@playwright/test";

test("starts without model weights and connects to the local service", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const libraryResponse = page.waitForResponse(
    (response) => response.url().endsWith("/api/media") && response.request().method() === "GET",
  );
  await page.goto("/");
  expect((await libraryResponse).status()).toBe(200);
  await expect(page).toHaveTitle("movo");
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import files" })).toBeEnabled();
  expect(pageErrors).toEqual([]);
});

test("prevents stale app pages after an update", async ({ request }) => {
  for (const path of [
    "/",
    "/index.html",
    "/?version=0.3.1",
    "/capture?version=0.3.1",
    "/settings",
  ]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/html");
    expect(response.headers()["cache-control"]).toBe("no-store");
  }
});

test("keeps missing API routes separate from the single-page fallback", async ({ request }) => {
  const response = await request.get("/api/missing");
  expect(response.status()).toBe(404);
  expect(await response.json()).toEqual({ error: "Not found" });
});

test("serves the client router on a direct navigation to an unknown page", async ({ page }) => {
  await page.goto("/missing");
  await expect(page.getByRole("heading", { name: "This page doesn’t exist" })).toBeVisible();
  await page.getByRole("link", { name: "Back to library" }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
});

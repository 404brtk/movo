import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test.use({ locale: "pl-PL" });

test("detects Polish, remembers an override and restores browser language", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("lang", "pl");
  await expect(page.getByRole("heading", { name: "Biblioteka", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Ustawienia", exact: true }).first().click();
  await page.getByRole("button", { name: "English", exact: true }).click();
  await expect(html).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { name: "Interface language" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Desktop" })).toHaveCount(0);
  await page.reload();
  await expect(html).toHaveAttribute("lang", "en");
  await page.getByRole("button", { name: "Automatic", exact: true }).click();
  await expect(html).toHaveAttribute("lang", "pl");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Język interfejsu" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Aplikacja komputerowa" })).toHaveCount(0);
  await page.goto("/missing");
  await page.getByRole("link", { name: "Wróć do biblioteki" }).click();
  await expect(page.getByRole("heading", { name: "Biblioteka", exact: true })).toBeVisible();
});

test("imports a recording with the Polish controls on a narrow screen", async ({
  page,
}, testInfo) => {
  const title = "Zażółć " + randomUUID();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("button", { name: "Importuj pliki", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Importuj pliki" });
  await dialog.getByLabel("Wybierz pliki multimedialne").setInputFiles({
    name: title + ".wav",
    mimeType: "audio/wav",
    buffer: readFileSync("tests/fixtures/tone.wav"),
  });
  await dialog.getByRole("button", { name: "Importuj", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  await page.getByRole("link", { name: "Otwórz „" + title + "”", exact: true }).click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Odtwórz", exact: true })).toBeVisible();
  await expect(page.getByText("0:00 z 0:02", { exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await page.screenshot({ path: testInfo.outputPath("polish-player.png"), fullPage: true });
});

test("retranslates an existing Settings error without repeating the request", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/models", (route) => {
    requests++;
    return route.fulfill({
      status: 503,
      json: {
        error: "Download MovoTest from Settings before transcribing a recording.",
        code: "missingTranscription",
        parameters: { name: "MovoTest" },
      },
    });
  });
  await page.goto("/settings");
  const alert = page.getByRole("alert").filter({ hasText: "MovoTest" });
  await expect(alert).toContainText(
    "Przed transkrypcją nagrania pobierz model MovoTest w ustawieniach.",
  );
  const before = requests;
  await page.getByRole("button", { name: "English", exact: true }).click();
  await expect(alert).toContainText(
    "Download MovoTest from Settings before transcribing a recording.",
  );
  expect(requests).toBe(before);
});

test("shows the translated tag failure toast after an optimistic edit is rejected", async ({
  page,
  request,
}) => {
  const title = "Tag " + randomUUID();
  const name = "Test " + randomUUID().slice(0, 8);
  const upload = await request.post("/api/media", {
    data: readFileSync("tests/fixtures/tone.wav"),
    headers: { "x-file-name": title + ".wav" },
  });
  expect(upload.status()).toBe(201);
  await page.route("**/api/media/tags", (route) =>
    route.fulfill({
      status: 404,
      json: { error: "This tag no longer exists.", code: "tagMissing" },
    }),
  );
  await page.goto("/");
  await page.getByRole("link", { name: "Otwórz „" + title + "”", exact: true }).focus();
  await page.keyboard.press("t");
  await page.getByRole("combobox", { name: "Znajdź lub utwórz tag" }).fill(name);
  await page.getByRole("option", { name: "Utwórz „" + name + "”" }).click();
  const notices = page.getByRole("region", { name: "Powiadomienia" });
  await expect(notices.getByText("Nie udało się zmienić tagów", { exact: true })).toBeVisible();
  await expect(notices.getByText("Ten tag już nie istnieje.", { exact: true })).toBeVisible();
});

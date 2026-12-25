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
  await page.getByRole("button", { name: "Auto", exact: true }).click();
  await expect(html).toHaveAttribute("lang", "pl");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Język interfejsu" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Aplikacja komputerowa" })).toHaveCount(0);
  await page.goto("/missing");
  await page.getByRole("link", { name: "Wróć do biblioteki" }).click();
  await expect(page.getByRole("heading", { name: "Biblioteka", exact: true })).toBeVisible();
});

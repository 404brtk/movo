import { expect, test } from "@playwright/test";

test("settings copy the running server's MCP commands without an AI model", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/settings");
  const section = page.getByRole("region", { name: "Integrations" });
  const endpoint = new URL("/mcp", page.url()).href;
  await expect(section.getByText(`claude mcp add --transport http movo ${endpoint}`)).toBeVisible();
  await section.getByRole("button", { name: "Codex", exact: true }).click();
  await section.getByRole("button", { name: "Copy MCP command" }).click();
  await expect(section.getByText("Copied", { exact: true })).toBeAttached();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `codex mcp add movo --url ${endpoint}`,
  );
  await expect(section.getByText("Copied", { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 720 });
  await section.getByRole("button", { name: "Antigravity", exact: true }).click();
  await section.getByRole("button", { name: "Copy MCP command" }).click();
  await expect(section.getByText("Copied", { exact: true })).toBeAttached();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `agy mcp add movo ${endpoint}`,
  );
});

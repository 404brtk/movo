import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { desktop } from "../helpers/desktop.ts";

test("changes native preferences, restores the previous choice on failure and translates it", async ({
  page,
}) => {
  let writable = true;
  const bridge = await desktop(page, {
    window_preferences: () => ({ closeAction: "ask", rememberWindow: true }),
    set_window_preferences: () => {
      if (!writable) throw new Error("Write failed");
    },
  });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Desktop" })).toBeVisible();
  const close = page.getByRole("combobox", { name: "When closing the window" });
  await expect(close).toHaveText("Ask every time");
  await close.click();
  await page.getByRole("option", { name: "Minimize to tray" }).click();
  await expect(close).toHaveText("Minimize to tray");
  const remember = page.getByRole("switch", { name: "Remember window size and position" });
  await expect(remember).toBeEnabled();
  writable = false;
  await remember.click();
  await expect(page.getByText("Could not save window preferences.")).toBeVisible();
  await expect(remember).toBeChecked();
  expect(bridge.callsFor("set_window_preferences")).toEqual([
    { preferences: { closeAction: "minimize", rememberWindow: true } },
    { preferences: { closeAction: "minimize", rememberWindow: false } },
  ]);
  const notifications = page.getByRole("switch", { name: "System notifications" });
  await notifications.click();
  await expect(notifications).not.toBeChecked();
  await expect
    .poll(() => bridge.callsFor("enable_notifications").at(-1))
    .toEqual({ enabled: false });
  await page.getByRole("button", { name: "Polski" }).click();
  await expect(page.getByRole("combobox", { name: "Przy zamykaniu okna" })).toHaveText(
    "Minimalizuj do zasobnika",
  );
  await expect(page.getByText("Nie udało się zapisać ustawień okna.")).toBeVisible();
  await expect
    .poll(() => bridge.callsFor("set_desktop_language").at(-1))
    .toEqual({ language: "pl" });
  await page.reload();
  const restored = page.getByRole("switch", { name: "Powiadomienia systemowe" });
  await expect(restored).toBeVisible();
  await expect(restored).not.toBeChecked();
  await expect
    .poll(() => bridge.callsFor("enable_notifications"))
    .toEqual([{ enabled: true }, { enabled: false }, { enabled: false }]);
});

test("queues dropped and picked files, releases tokens and shows native import errors", async ({
  page,
}) => {
  const dropped = { token: randomUUID(), name: "dropped.wav", size: 1024 };
  const picked = { token: randomUUID(), name: "picked.wav", size: 123 };
  const bridge = await desktop(page, {
    take_drop: () => [dropped],
    choose_media: () => [picked],
    release_media: () => undefined,
    import_media: () => ({ error: "Unsupported file", code: "probeFailed", rejected: true }),
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Import files" })).toBeEnabled();
  await bridge.emit("media-drag", "drop");
  const dialog = page.getByRole("dialog", { name: "Import files" });
  await expect(dialog.getByText(dropped.name)).toBeVisible();
  await dialog.getByRole("button", { name: "Choose files" }).click();
  await expect(dialog.getByText(picked.name)).toBeVisible();
  await dialog.getByRole("button", { name: "Remove dropped.wav" }).click();
  await expect(dialog.getByText(dropped.name)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog.getByText(/Could not read this media file/u)).toBeVisible();
  expect(bridge.callsFor("import_media")).toEqual([
    { token: picked.token, transcribe: false, tagIds: [] },
  ]);
  await dialog.getByRole("button", { name: "Remove picked.wav" }).click();
  await expect
    .poll(() => bridge.callsFor("release_media"))
    .toEqual([{ tokens: [dropped.token] }, { tokens: [picked.token] }]);
});

test("opens notification destinations and reveals or saves the selected recording", async ({
  page,
  request,
}) => {
  const title = "Desktop " + randomUUID();
  const response = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
    headers: { "x-file-name": encodeURIComponent(title + ".wav") },
  });
  expect(response.status()).toBe(201);
  const { id }: { id: string } = await response.json();
  const bridge = await desktop(page, {
    reveal_recording: () => undefined,
    save_recording: () => true,
    window_preferences: () => ({ closeAction: "ask", rememberWindow: true }),
  });
  const click = (target: string, mediaId: string | null = null) =>
    bridge.emit("notification-click", { target, mediaId });
  await page.goto("/");
  await expect
    .poll(() => bridge.callsFor("enable_notifications"))
    .toContainEqual({ enabled: true });
  await click("downloads");
  await expect(page).toHaveURL(/\/downloads$/u);
  await click("settings");
  await expect(page.getByRole("heading", { name: "Desktop" })).toBeVisible();
  await click("library", id);
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  const more = page.getByRole("button", { name: "More actions", exact: true });
  await more.click();
  await page.getByRole("menuitem", { name: "Show in folder" }).click();
  await expect.poll(() => bridge.callsFor("reveal_recording")).toEqual([{ mediaId: id }]);
  await more.click();
  await page.getByRole("menuitem", { name: "Save a copy" }).click();
  await expect(page.getByText("Recording saved", { exact: true })).toBeVisible();
  expect(bridge.callsFor("save_recording")).toEqual([{ mediaId: id }]);
  await click("library");
  await expect(page).toHaveURL("/");
});

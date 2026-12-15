import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { desktop } from "../helpers/desktop.ts";

test("changes native preferences, restores the previous choice on failure and translates it", async ({
  page,
}) => {
  let writable = true;
  const bridge = await desktop(page, {
    window_preferences: () => ({
      closeAction: "ask",
      rememberWindow: true,
      checkUpdates: false,
    }),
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
  const remember = page.getByRole("switch", {
    name: "Remember window size and position",
  });
  await expect(remember).toBeEnabled();
  writable = false;
  await remember.click();
  await expect(page.getByText("Could not save window preferences.")).toBeVisible();
  await expect(remember).toBeChecked();
  expect(bridge.callsFor("set_window_preferences")).toEqual([
    {
      preferences: {
        closeAction: "minimize",
        rememberWindow: true,
        checkUpdates: false,
      },
    },
    {
      preferences: {
        closeAction: "minimize",
        rememberWindow: false,
        checkUpdates: false,
      },
    },
  ]);
  const notifications = page.getByRole("switch", {
    name: "System notifications",
  });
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
  const restored = page.getByRole("switch", {
    name: "Powiadomienia systemowe",
  });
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
    import_media: () => ({
      error: "Unsupported file",
      code: "probeFailed",
      rejected: true,
    }),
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
    window_preferences: () => ({
      closeAction: "ask",
      rememberWindow: true,
      checkUpdates: false,
    }),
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

test("reports a failed manual update check while offline", async ({ page }) => {
  const bridge = await desktop(page, {
    window_preferences: () => ({
      closeAction: "ask",
      rememberWindow: true,
      checkUpdates: false,
    }),
    "plugin:app|version": () => "0.1.0",
    check_update: () => {
      throw new Error("Network unreachable");
    },
  });
  await page.goto("/settings");
  await expect(page.getByRole("switch", { name: "Check for updates automatically" })).toBeEnabled();
  await page.context().setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  await page.getByRole("button", { name: "Check for updates", exact: true }).click();
  await expect(page.getByText("Could not check for updates. Try again later.")).toBeVisible();
  expect(bridge.callsFor("check_update")).toEqual([{}]);
});

test("restores a downloaded update after reload without checking for updates", async ({ page }) => {
  let ready = false;
  const bridge = await desktop(page, {
    window_preferences: () => ({
      closeAction: "ask",
      rememberWindow: true,
      checkUpdates: false,
    }),
    "plugin:app|version": () => "0.1.0",
    pending_update: () => (ready ? { version: "0.2.0", stage: "ready" } : null),
    check_update: () => ({ version: "0.2.0", stage: "available" }),
    download_update: () => {
      ready = true;
      return { version: "0.2.0", stage: "ready" };
    },
  });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Check for updates", exact: true }).click();
  await page.getByRole("button", { name: "Download update" }).click();
  const restart = page.getByRole("button", { name: "Restart to update" });
  await expect(restart).toBeEnabled();
  await page.reload();
  await expect(restart).toBeEnabled();
  expect(bridge.callsFor("check_update")).toEqual([{}]);
  expect(bridge.callsFor("download_update")).toEqual([{}]);
});

test("announces an update, retries a failed download and restarts offline only after confirmation", async ({
  page,
}) => {
  let finish: (() => void) | undefined;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let saved: (() => void) | undefined;
  const firstSave = new Promise<void>((resolve) => {
    saved = resolve;
  });
  let saves = 0;
  let downloads = 0;
  const bridge = await desktop(page, {
    window_preferences: () => ({
      closeAction: "ask",
      rememberWindow: true,
      checkUpdates: true,
    }),
    set_window_preferences: () => {
      saves += 1;
      return saves === 1 ? firstSave : undefined;
    },
    "plugin:app|version": () => "0.1.0",
    check_update: () => ({ version: "0.2.0", stage: "available" }),
    download_update: async () => {
      downloads += 1;
      if (downloads === 1) throw new Error("Network unreachable");
      await finished;
      return { version: "0.2.0", stage: "ready" };
    },
    install_update: () => undefined,
  });
  await page.goto("/");
  await page.getByRole("button", { name: "View" }).click();
  await expect(page).toHaveURL(/\/settings#updates$/u);
  await expect(page.getByText("movo 0.1.0")).toBeVisible();
  await expect(page.getByText("Version 0.2.0 is available.")).toBeVisible();
  await expect(page.getByRole("link", { name: "What's new" })).toHaveAttribute(
    "href",
    "https://github.com/404brtk/movo/releases/tag/v0.2.0",
  );
  await page.getByRole("switch", { name: "Check for updates automatically" }).click();
  await page.getByRole("combobox", { name: "When closing the window" }).click();
  await page.getByRole("option", { name: "Minimize to tray" }).click();
  saved?.();
  await expect
    .poll(() => bridge.callsFor("set_window_preferences"))
    .toEqual([
      { preferences: { closeAction: "ask", rememberWindow: true, checkUpdates: false } },
      { preferences: { closeAction: "minimize", rememberWindow: true, checkUpdates: false } },
    ]);
  await page.getByRole("button", { name: "Download update" }).click();
  await expect(page.getByText("Could not download the update. Try again.")).toBeVisible();
  await page.getByRole("button", { name: "Download update" }).click();
  await expect(page.getByRole("button", { name: "Downloading…" })).toBeDisabled();
  await bridge.emit("update-progress", 42);
  await expect(page.getByRole("progressbar", { name: "Downloading movo 0.2.0" })).toHaveAttribute(
    "aria-valuenow",
    "42",
  );
  finish?.();
  await page.getByRole("button", { name: "Restart to update" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Restart movo to update?",
  });
  await dialog.getByRole("button", { name: "Not now" }).click();
  await expect(dialog).toBeHidden();
  expect(bridge.callsFor("install_update")).toEqual([]);
  await page.getByRole("button", { name: "Restart to update" }).click();
  await page.context().setOffline(true);
  await dialog.getByRole("button", { name: "Restart to update" }).click();
  await expect.poll(() => bridge.callsFor("install_update")).toEqual([{}]);
  await expect(dialog.getByRole("button", { name: /Restarting…/u })).toBeDisabled();
});

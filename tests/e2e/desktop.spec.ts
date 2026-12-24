import { contentViewport, scrollPosition } from "../helpers/content-scroll.ts";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, type Route, test } from "@playwright/test";
import type { TranscriptionJob } from "../../src/shared/contracts/transcriptions.ts";
import { desktop, rejection } from "../helpers/desktop.ts";
import { timedWords } from "../helpers/timed-words.ts";

const recordingFrom = (application: string) => ({
  state: "recording",
  kind: "application",
  title: `${application}, now`,
  source: application,
  startedAt: Date.now(),
  pausesPlayback: false,
  microphone: null,
});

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

test("checks for a newer version when a pending offer loads before preferences", async ({
  page,
}) => {
  let releasePreferences: (() => void) | undefined;
  const preferencesReady = new Promise<void>((resolve) => {
    releasePreferences = resolve;
  });
  const bridge = await desktop(page, {
    window_preferences: async () => {
      await preferencesReady;
      return { closeAction: "ask", rememberWindow: true, checkUpdates: true };
    },
    "plugin:app|version": () => "0.1.0",
    pending_update: () => ({ version: "0.2.0", stage: "available" }),
    check_update: () => ({ version: "0.3.0", stage: "available" }),
  });
  await page.goto("/settings");
  await expect(page.getByText("Version 0.2.0 is available.")).toBeVisible();
  expect(bridge.callsFor("check_update")).toEqual([]);
  releasePreferences?.();
  await expect(page.getByText("Version 0.3.0 is available.")).toBeVisible();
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

async function expectCenteredNavigation(header: Locator) {
  const navigation = header.getByRole("navigation");
  await expect(navigation).toBeVisible();
  const bounds = await header.boundingBox();
  const tabs = await navigation.boundingBox();
  if (!bounds || !tabs) throw new Error("Missing header geometry");
  expect(Math.abs(tabs.x + tabs.width / 2 - (bounds.x + bounds.width / 2))).toBeLessThan(1);
}

for (const frame of ["controls", "inset"] as const) {
  test(`keeps navigation clear of window controls at narrow widths (${frame})`, async ({
    page,
  }) => {
    await desktop(
      page,
      {
        "plugin:window|is_fullscreen": () => false,
        "plugin:window|is_maximized": () => false,
        place_maximize_button: () => undefined,
      },
      frame,
    );
    await page.goto("/");
    const header = page.getByRole("banner");
    for (const width of [480, 320]) {
      await page.setViewportSize({ width, height: 600 });
      await expectCenteredNavigation(header);
      const home = await header.getByRole("link", { name: "movo home" }).boundingBox();
      const tabs = await header.getByRole("navigation").boundingBox();
      if (!home || !tabs) throw new Error("Missing navigation geometry");
      expect(tabs.y).toBeGreaterThanOrEqual(home.y + home.height);
      await expect(header.getByRole("link", { name: "Settings" })).toBeInViewport({ ratio: 1 });
    }
  });
}

test("draws Windows window buttons in the header and places the native maximize button over its own", async ({
  page,
}) => {
  let maximized = false;
  let focused = true;
  const bridge = await desktop(
    page,
    {
      "plugin:window|is_maximized": () => maximized,
      "plugin:window|minimize": () => undefined,
      "plugin:window|toggle_maximize": () => undefined,
      "plugin:window|close": () => undefined,
      place_maximize_button: () => undefined,
    },
    "controls",
  );
  await page.goto("/");
  const header = page.getByRole("banner");
  await expectCenteredNavigation(header);
  const controls = header;
  const maximize = controls.getByRole("button", { name: "Maximize" });
  await expect(header).toHaveCSS("app-region", "drag");
  await expect(controls.getByRole("button", { name: "Minimize" })).toHaveCSS(
    "app-region",
    "no-drag",
  );
  await expect(page.getByRole("link", { name: "movo home" })).toHaveCSS("app-region", "no-drag");
  const area = await maximize.boundingBox();
  if (!area) throw new Error("Missing maximize button");
  await expect
    .poll(() => bridge.callsFor("place_maximize_button").at(-1))
    .toEqual({
      bounds: {
        x: Math.round(area.x),
        y: Math.round(area.y),
        width: Math.round(area.x + area.width) - Math.round(area.x),
        height: Math.round(area.y + area.height) - Math.round(area.y),
      },
    });
  expect(area.y).toBe(0);
  await bridge.emit("maximize-button", "over");
  await expect(maximize).toHaveAttribute("data-pointer", "over");
  await bridge.emit("maximize-button", "pressed");
  await expect(maximize).toHaveAttribute("data-pointer", "pressed");
  await bridge.emit("maximize-button", "away");
  await maximize.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => bridge.callsFor("plugin:window|toggle_maximize")).toHaveLength(1);
  maximized = true;
  await bridge.emit("tauri://resize", { width: 1920, height: 1080 });
  await expect(controls.getByRole("button", { name: "Restore" })).toBeVisible();
  focused = false;
  await bridge.emit("tauri://blur", focused);
  await expect(controls.getByRole("button", { name: "Minimize" }).locator("svg")).toHaveCSS(
    "opacity",
    "0.55",
  );
  await controls.getByRole("button", { name: "Minimize" }).click();
  await controls.getByRole("button", { name: "Close" }).click();
  expect(bridge.callsFor("plugin:window|minimize")).toEqual([{ label: "main" }]);
  expect(bridge.callsFor("plugin:window|close")).toEqual([{ label: "main" }]);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Polski" }).click();
  await expect(header.getByRole("button", { name: "Przywróć" })).toBeVisible();
  const viewport = contentViewport(page);
  const track = page.locator("[data-content-scrollbar]");
  await expect(track).toBeVisible();
  const headerBottom = await header.evaluate((element) => element.getBoundingClientRect().bottom);
  expect(
    await track.evaluate((element) => element.getBoundingClientRect().top),
  ).toBeGreaterThanOrEqual(headerBottom);
  await viewport.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect.poll(() => scrollPosition(page)).toBeGreaterThan(0);
  await expect(header).toBeInViewport();
});

test("scrolls from a focused navigation link without an extra click", async ({ page }) => {
  await page.goto("/");
  const settings = page.getByRole("banner").getByRole("link", { name: "Settings" });
  await settings.press("Enter");
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(settings).toBeFocused();
  await page.keyboard.press("PageDown");
  await expect.poll(() => scrollPosition(page)).toBeGreaterThan(0);
});

test("scrolls below the header by keyboard and by dragging the thumb", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1000, height: 480 });
  await page.goto("/settings");
  const viewport = contentViewport(page);
  const position = () => scrollPosition(page);
  const scrollbar = page.locator("[data-content-scrollbar]");
  const thumb = scrollbar.locator("> div");
  await expect(thumb).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy MCP command" })).toBeVisible();
  const documentOverflow = await page
    .locator("html")
    .evaluate((root) => root.scrollHeight - root.clientHeight);
  expect(documentOverflow).toBe(0);
  const header = page.getByRole("banner");
  const bottom = await header.evaluate((element) => element.getBoundingClientRect().bottom);
  const box = await thumb.boundingBox();
  if (!box) throw new Error("Missing scroll thumb");
  expect(box.y).toBeGreaterThanOrEqual(bottom);
  for (const key of ["PageDown", "Space"]) {
    await page.keyboard.press(key);
    await expect.poll(position).toBeGreaterThan(0);
    await expect(scrollbar).toHaveCSS("opacity", "1");
    await page.keyboard.press("Home");
    await expect.poll(position).toBe(0);
    await expect(viewport).toHaveCSS("outline-style", "none");
    await viewport.blur();
  }
  await page.mouse.move(400, 200);
  await page.mouse.wheel(0, 100);
  await expect(scrollbar).toHaveCSS("opacity", "1");
  await expect(scrollbar).toHaveCSS("opacity", "0");
  await page.keyboard.press("Home");
  await expect.poll(position).toBe(0);
  await page.mouse.move(box.x + box.width - 6, box.y + 8);
  await expect(scrollbar).toHaveCSS("opacity", "1");
  await page.mouse.down();
  await page.mouse.move(box.x - 50, box.y + 100, { steps: 6 });
  await expect(scrollbar).toHaveCSS("opacity", "1");
  await page.clock.fastForward(1000);
  await page.mouse.up();
  await page.clock.fastForward(500);
  await expect(scrollbar).toHaveCSS("opacity", "1");
  await expect.poll(position).toBeGreaterThan(0);
  await expect(scrollbar).toHaveCSS("opacity", "0");
  await expect(header).toBeInViewport({ ratio: 1 });
  await header.getByRole("link", { name: "Library" }).click();
  await expect.poll(position).toBe(0);
});

test("leaves room for the macOS window buttons and drags the window by its header", async ({
  page,
}) => {
  let fullscreen = false;
  const bridge = await desktop(
    page,
    {
      "plugin:window|is_fullscreen": () => fullscreen,
      "plugin:window|start_dragging": () => undefined,
    },
    "inset",
  );
  await page.goto("/");
  const header = page.getByRole("banner");
  await expect(header).toHaveAttribute("data-tauri-drag-region", "deep");
  const home = header.getByRole("link", { name: "movo home" });
  await expectCenteredNavigation(header);
  const inset = await home.boundingBox();
  expect(inset?.x).toBeGreaterThanOrEqual(96);
  await expect(header.getByRole("button", { name: "Minimize" })).toHaveCount(0);
  fullscreen = true;
  await bridge.emit("tauri://resize", { width: 1440, height: 900 });
  await expect.poll(async () => (await home.boundingBox())?.x).toBe(24);
  await expectCenteredNavigation(header);
  expect(bridge.callsFor("place_maximize_button")).toEqual([]);
});

test("asks in the app before quitting, names the running work and remembers the choice", async ({
  page,
}) => {
  let saving = true;
  let activity = { transcriptions: 1, downloads: 2, translations: 0, corrections: 0 };
  const bridge = await desktop(page, {
    close_window: () => {
      if (!saving) throw new Error("Write failed");
    },
  });
  let stalled = false;
  const held: Route[] = [];
  await page.route("**/api/activity", async (route) => {
    if (stalled) held.push(route);
    else await route.fulfill({ json: activity });
  });
  await page.goto("/");
  await expect.poll(() => bridge.callsFor("answer_close_requests")).toHaveLength(1);
  await bridge.emit("close-requested", null);
  const dialog = page.getByRole("alertdialog", { name: "Quit movo?" });
  await expect(dialog).toContainText("In progress: 1 transcription and 2 downloads.");
  await dialog.getByRole("checkbox", { name: "Remember my choice" }).check();
  await dialog.getByRole("button", { name: "Keep running" }).click();
  await expect(dialog).toBeHidden();
  saving = false;
  activity = { transcriptions: 0, downloads: 0, translations: 0, corrections: 0 };
  await bridge.emit("close-requested", null);
  await expect(dialog.getByRole("checkbox", { name: "Remember my choice" })).not.toBeChecked();
  await expect(dialog.getByText(/In progress/u)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Quit" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Could not save your choice. Try again.");
  expect(bridge.callsFor("close_window")).toEqual([
    { choice: "keepRunning", remember: true },
    { choice: "quit", remember: false },
  ]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Polski" }).click();
  activity = { transcriptions: 5, downloads: 0, translations: 1, corrections: 2 };
  await bridge.emit("close-requested", null);
  await expect(page.getByRole("alertdialog", { name: "Zakończyć movo?" })).toContainText(
    "W toku: 5 transkrypcji, 1 tłumaczenie i 2 korekty z użyciem AI.",
  );
  await page.keyboard.press("Escape");
  stalled = true;
  await bridge.emit("close-requested", null);
  const waiting = page.getByRole("alertdialog", { name: "Zakończyć movo?" });
  await expect(waiting).toContainText(
    "Trwające zadania, takie jak pobierania i transkrypcje, zostaną przerwane po zakończeniu movo.",
  );
  await Promise.all(held.map((route) => route.fulfill({ json: activity })));
  await expect(waiting).toContainText("W toku: 5 transkrypcji");
});

test("replaces the browser menu with text commands in fields and selected text", async ({
  page,
  context,
  request,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const title = "Context " + randomUUID();
  const response = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
    headers: { "x-file-name": encodeURIComponent(title + ".wav") },
  });
  expect(response.status()).toBe(201);
  await desktop(page);
  await page.goto("/");
  const menu = page.getByRole("menu");
  const items = menu.getByRole("menuitem");
  await page.getByRole("heading", { name: "Library" }).click({ button: "right" });
  await expect(menu).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        !document.body.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
        ),
    ),
  ).toBe(true);
  await page.getByRole("button", { name: title }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Rename recording" }).click();
  const field = page.getByRole("textbox", { name: "Title", exact: true });
  await expect(field).toBeFocused();
  await field.click({ button: "right" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(field).toBeFocused();
  const renamed = "Pasted " + randomUUID();
  await page.evaluate((text) => navigator.clipboard.writeText(text), renamed);
  await field.selectText();
  await field.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Paste" }).click();
  await expect(field).toHaveValue(renamed);
  await expect(field).toBeFocused();
  await field.press("Enter");
  await expect(page.getByRole("button", { name: renamed })).toBeVisible();
  await page.getByRole("button", { name: "Download from link", exact: true }).click();
  const links = page.getByRole("textbox", { name: "Add links" });
  await links.fill("https://example.com/first");
  await links.selectText();
  await links.click({ button: "right" });
  await expect(items).toHaveCount(4);
  for (const [command, key] of Object.entries({
    Cut: "X",
    Copy: "C",
    Paste: "V",
    "Select all": "A",
  })) {
    const item = menu.getByRole("menuitem", { name: command, exact: true });
    await expect(item.locator("kbd")).toHaveText(["Ctrl", key]);
    await expect(item).toHaveAttribute("aria-keyshortcuts", `Control+${key}`);
  }

  await menu.getByRole("menuitem", { name: "Copy" }).click();
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "https://example.com/first",
  );
  await links.press("End");
  await links.click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: "Cut" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await menu.getByRole("menuitem", { name: "Paste" }).click();
  await expect(links).toHaveValue("https://example.com/firsthttps://example.com/first");
  await links.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Select all" }).click();
  await links.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Cut" }).click();
  await expect(links).toHaveValue("");
  await links.press("Control+z");
  await expect(links).toHaveValue("https://example.com/firsthttps://example.com/first");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const secret = document.createElement("input");
    secret.type = "password";
    secret.ariaLabel = "Secret";
    secret.value = "sk-secret";
    document.body.append(secret);
  });
  const secret = page.getByLabel("Secret");
  await secret.selectText();
  await secret.click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: "Copy" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(menu.getByRole("menuitem", { name: "Cut" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(menu.getByRole("menuitem", { name: "Paste" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await secret.evaluate((element) => element.remove());
  await page.getByRole("link", { name: "Ask" }).click();
  const hint = page.getByText(/^Questions across everything/u);
  await hint.evaluate((element) => getSelection()?.selectAllChildren(element));
  await hint.click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: "Copy" })).toBeEnabled();
  await expect(menu.getByRole("menuitem", { name: "Paste" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

test("keeps the window buttons uncovered while a side panel is open at any window size", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.wav` },
  });
  const media: { id: string } = await uploaded.json();
  const job: TranscriptionJob = {
    mediaId: media.id,
    modelId: "parakeet-ultra-q8",
    speakerModelId: null,
    resultSpeakerModelId: null,
    status: "completed",
    phase: "finished",
    phaseProgress: null,
    transcript: { language: "en", words: timedWords(0, 1500, "Anna presents the numbers.") },
    revision: 0,
    resultRevision: 0,
    device: null,
    speakerDevice: null,
    resultDevice: null,
    resultSpeakerDevice: null,
    error: null,
    cleanupError: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: job }),
  );
  const bridge = await desktop(page, { "plugin:window|close": () => undefined }, "controls");
  const closeWindow = page.getByRole("button", { name: "Close", exact: true });
  const panels = [
    { button: "History", panel: "History" },
    { button: "Ask", panel: "Ask about this recording" },
  ];

  await page.goto(`/media/${media.id}`);
  for (const [index, width] of [1180, 480].entries()) {
    await page.setViewportSize({ width, height: 800 });
    for (const { button, panel } of panels) {
      const opened = page.getByRole("complementary", { name: panel });
      await page.getByRole("button", { name: button, exact: true }).click();
      await expect(opened).toBeVisible();
      const header = await page.getByRole("banner").boundingBox();
      expect((await opened.boundingBox())?.y).toBeGreaterThanOrEqual(
        (header?.y ?? 0) + (header?.height ?? Infinity),
      );
      await closeWindow.click();
      await opened.getByRole("button", { name: /^Close/u }).click();
      await expect(opened).toHaveCount(0);
    }
    expect(bridge.callsFor("plugin:window|close")).toHaveLength((index + 1) * panels.length);
  }
});

const pixel =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

test("captures an application without pausing playback and saves the capture to the library", async ({
  page,
  request,
}) => {
  const title = "Capture " + randomUUID();
  const created = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
    headers: { "x-file-name": encodeURIComponent(title + ".wav") },
  });
  expect(created.status()).toBe(201);
  const item: { id: string } = await created.json();
  let status: Record<string, unknown> = { state: "idle" };
  let finishStarting: (() => void) | undefined;
  const starting = new Promise<void>((resolve) => {
    finishStarting = resolve;
  });
  let finishSaving: (() => void) | undefined;
  const saving = new Promise<void>((resolve) => {
    finishSaving = resolve;
  });
  const bridge = await desktop(page, {
    capture_status: () => status,
    capture_sources: () => [
      { id: "4242", name: "Spotify", icon: pixel },
      { id: "4343", name: "Teams", icon: null },
    ],
    start_capture: () => starting,
    stop_capture: () => saving,
    retry_capture: () => bridge.emit("capture-saved", item),
    discard_capture: () => undefined,
  });
  const announce = (next: Record<string, unknown>) => {
    status = next;
    return bridge.emit("capture-status", next);
  };
  await page.goto("/");
  await page.getByRole("button", { name: "Capture audio" }).click();
  const dialog = page.getByRole("dialog", { name: "Capture audio" });
  await expect(dialog.getByRole("radio", { name: /Whole system/u })).toBeChecked();
  await expect(dialog.locator(`img[src="${pixel}"]`)).toHaveCount(1);
  await dialog.getByRole("radio", { name: "Spotify" }).check();
  await dialog.getByRole("switch", { name: "Transcribe when saved" }).click();
  await dialog.getByRole("button", { name: "Start capturing" }).click();
  await expect.poll(() => bridge.callsFor("start_capture")).toHaveLength(1);
  await expect(dialog.getByRole("radio", { name: "Teams" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  finishStarting?.();
  await expect(dialog).toBeHidden();
  const [started] = bridge.callsFor("start_capture");
  expect(started).toEqual({
    source: { kind: "application", id: "4242", name: "Spotify" },
    microphone: null,
    title: expect.stringMatching(/^Spotify, \S/u),
    transcribe: true,
    tagIds: [],
  });
  await announce(recordingFrom("Spotify"));
  const indicator = page.getByRole("button", { name: /Capturing · \d+:\d\d/u });
  await expect(indicator).toBeVisible();
  await expect(page.getByRole("button", { name: "Capture audio" })).toBeDisabled();

  await page.goto(`/media/${item.id}`);
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeEnabled();
  await expect(page.getByText("Playback is paused while movo captures audio.")).toHaveCount(0);

  await page.route("**/api/activity", (route) => route.abort());
  await bridge.emit("close-requested", null);
  const quit = page.getByRole("alertdialog", { name: "Quit movo?" });
  await expect(quit).toContainText(
    "In progress: an audio capture. Quitting stops this work. Keep movo running to let it finish. Other work, such as downloads and transcriptions, may be running too.",
  );
  await page.keyboard.press("Escape");
  await expect(quit).toBeHidden();
  await page.unroute("**/api/activity");

  await indicator.click();
  await bridge.emit("capture-level", { computer: 0.5, microphone: null });
  await expect(page.getByRole("meter", { name: "Computer level" })).toHaveAttribute(
    "aria-valuenow",
    "50",
  );
  await page.getByRole("button", { name: "Stop and save" }).click();
  await expect.poll(() => bridge.callsFor("stop_capture")).toHaveLength(1);
  await announce({ state: "saving", title: "Spotify, now", pausesPlayback: false });
  await expect(page.getByText("Saving capture…")).toBeVisible();
  await bridge.emit("capture-saved", item);
  await announce({ state: "idle" });
  finishSaving?.();
  await expect(page.getByText(`Saved “${title}”`)).toBeVisible();
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeEnabled();

  const failure = { code: "captureFailed", error: "Could not capture the audio. Try again." };
  await announce({ state: "failed", title: "Spotify, now", error: failure, retryable: true });
  await page.getByRole("button", { name: "Capture not saved" }).click();
  await expect(page.getByRole("alert")).toHaveText("Could not capture the audio. Try again.");
  await expect(page.getByText(`Saved “${title}”`)).toHaveCount(0, { timeout: 10_000 });
  await page.getByRole("button", { name: "Save again" }).click();
  await expect.poll(() => bridge.callsFor("retry_capture")).toHaveLength(1);
  await expect(page.getByText(`Saved “${title}”`)).toBeVisible();
  await announce({ state: "idle" });
  await announce({ state: "failed", title: "Spotify, now", error: failure, retryable: false });
  await page.getByRole("button", { name: "Capture not saved" }).click();
  await expect(page.getByRole("alert")).toHaveText("Could not capture the audio. Try again.");
  await expect(page.getByRole("button", { name: "Save again" })).toHaveCount(0);
  await page.getByRole("button", { name: "Discard" }).click();
  await expect.poll(() => bridge.callsFor("discard_capture")).toHaveLength(1);
});

test("explains why audio capture is unavailable and reports failures", async ({ page }) => {
  const failure = { code: "captureFailed", error: "Could not capture the audio. Try again." };
  let support: unknown = { unavailable: "macos", systemPausesPlayback: true };
  let sources: unknown = [];
  const bridge = await desktop(page, {
    capture_support: () => support,
    capture_sources: () => sources,
    start_capture: () =>
      rejection({ code: "captureBusy", error: "Another audio capture is already running." }),
  });
  await page.goto("/");
  const capture = page.getByRole("button", { name: "Capture audio" });
  await expect(capture).toBeDisabled();
  const reason = "Capturing audio needs macOS 14.2 or newer.";
  await expect(capture).toHaveAccessibleDescription(reason);
  await capture.focus();
  await expect(page.locator("[data-slot=tooltip-content]")).toHaveText(reason);
  support = { unavailable: null, systemPausesPlayback: true };
  await page.reload();
  await capture.click();
  const dialog = page.getByRole("dialog", { name: "Capture audio" });
  await expect(
    dialog.getByRole("radio", { name: /Everything you hear\. The movo player stays paused\./u }),
  ).toBeChecked();
  await expect(dialog.getByText("Apps appear here while they play sound.")).toBeVisible();
  const longName = "a".repeat(119) + "🎧b";
  sources = [{ id: "4242", name: longName, icon: null }];
  const source = dialog.getByRole("radio", { name: longName });
  await source.check();
  await source.press("Enter");
  await expect(source).toBeChecked();
  expect(bridge.callsFor("start_capture")).toHaveLength(0);
  sources = rejection(failure);
  await expect(dialog.getByRole("alert")).toHaveText("Could not list the apps playing sound.");
  await expect(dialog.getByRole("radio", { name: longName })).toBeChecked();
  sources = [];
  await expect(dialog.getByText("Could not list the apps playing sound.")).toBeHidden();
  await dialog.getByRole("button", { name: "Start capturing" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Another audio capture is already running.");
  const [started] = bridge.callsFor("start_capture");
  expect(started?.title).toMatch(/^a{119}, \S/u);
});

test("warns in the header whenever a capture goes silent", async ({ page }) => {
  await page.clock.install();
  const bridge = await desktop(page, {
    capture_status: () => recordingFrom("Spotify"),
  });
  await page.goto("/");
  const sounding = page.getByRole("button", { name: /^Capturing · \d+:\d\d$/u });
  const silent = page.getByRole("button", { name: /^Capturing · \d+:\d\d · No sound$/u });
  await expect(sounding).toBeVisible();
  await bridge.emit("capture-level", { computer: 0, microphone: null });
  await page.clock.fastForward(6000);
  await expect(silent).toBeVisible();
  await bridge.emit("capture-level", { computer: 0.5, microphone: null });
  await expect(sounding).toBeVisible();
  await bridge.emit("capture-level", { computer: 0, microphone: null });
  await page.clock.fastForward(4000);
  await expect(sounding).toBeVisible();
  await page.clock.fastForward(2000);
  await expect(silent).toBeVisible();
  await silent.click();
  await expect(page.getByText("No sound from Spotify. Make sure it is playing.")).toBeVisible();
});

test("pauses playback only for a capture that would record movo, also while it saves or its state is unknown", async ({
  page,
  request,
}) => {
  const created = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
    headers: { "x-file-name": encodeURIComponent(`Capture ${randomUUID()}.wav`) },
  });
  expect(created.status()).toBe(201);
  const item: { id: string } = await created.json();
  let status: Promise<unknown> = new Promise(() => undefined);
  const bridge = await desktop(page, { capture_status: () => status });
  const play = page.getByRole("button", { name: "Play", exact: true });
  await page.goto(`/media/${item.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(play).toBeDisabled();
  status = Promise.resolve({ state: "idle" });
  await page.reload();
  await expect(play).toBeEnabled();
  await bridge.emit("capture-status", recordingFrom("Spotify"));
  await expect(page.getByRole("button", { name: /^Capturing/u })).toBeVisible();
  await expect(play).toBeEnabled();
  await bridge.emit("capture-status", { state: "starting", pausesPlayback: true });
  await expect(play).toBeDisabled();
  await bridge.emit("capture-status", {
    state: "saving",
    title: "Whole system, now",
    pausesPlayback: true,
  });
  await expect(page.getByText("Playback is paused while movo captures audio.")).toBeVisible();
  await expect(play).toBeDisabled();
  await bridge.emit("capture-status", { state: "idle" });
  await expect(play).toBeEnabled();

  status = Promise.resolve(
    rejection({ code: "captureFailed", error: "Could not capture the audio. Try again." }),
  );
  await page.reload();
  await expect(play).toBeDisabled();
  await page.getByRole("button", { name: "Capture status unknown" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Could not read the audio capture status, so playback stays paused. Try again.",
  );
  status = Promise.resolve({ state: "idle" });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Capture status unknown" })).toHaveCount(0);
  await expect(play).toBeEnabled();
});

test("checks again whether audio can be captured after a failed check", async ({ page }) => {
  await page.clock.install();
  let support: unknown = rejection({
    code: "captureFailed",
    error: "Could not capture the audio. Try again.",
  });
  await desktop(page, { capture_support: () => support, capture_sources: () => [] });
  await page.goto("/");
  const capture = page.getByRole("button", { name: "Capture audio" });
  await expect(capture).toHaveAccessibleDescription(
    "Could not check whether audio can be captured here. movo will check again shortly.",
  );
  await expect(capture).toBeDisabled();
  support = { unavailable: null, systemPausesPlayback: false };
  await page.clock.fastForward(10_000);
  await expect(capture).toBeEnabled();
});

test("focuses the remembered app by id when capture support arrives after the shortcut", async ({
  page,
}) => {
  let finishSupport: (() => void) | undefined;
  const support = new Promise<void>((resolve) => {
    finishSupport = resolve;
  });
  const bridge = await desktop(page, {
    capture_support: async () => {
      await support;
      return { unavailable: null, systemPausesPlayback: false };
    },
    capture_sources: () => [
      { id: "first", name: "Player", icon: null },
      { id: "second", name: "Player", icon: null },
    ],
    capture_panel_ready: () => undefined,
    start_capture: () => undefined,
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      "movo.capture.choices",
      JSON.stringify({
        source: { kind: "application", id: "second", name: "Player" },
        microphone: { on: false, device: null },
        transcribe: false,
        tagIds: [],
      }),
    ),
  );
  await page.goto("/capture");
  await expect.poll(() => bridge.callsFor("capture_panel_ready")).toHaveLength(1);
  await bridge.emit("capture-shortcut", false);
  await expect(page.getByRole("radio")).toHaveCount(0);
  finishSupport?.();
  const selected = page.getByRole("radio", { name: "Player" }).nth(1);
  await expect(selected).toBeChecked();
  await expect(selected).toBeFocused();
  await expect(page.getByRole("button", { name: "Start capturing" })).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect
    .poll(() => bridge.callsFor("start_capture")[0]?.source)
    .toEqual({ kind: "application", id: "second", name: "Player" });
});

test("shows why whole-system capture could not start when tags fail to load", async ({ page }) => {
  await page.route("**/api/tags", (route) =>
    route.fulfill({ status: 500, json: { error: "Failed to load tags" } }),
  );
  const bridge = await desktop(page, {
    capture_sources: () => [],
    capture_panel_ready: () => undefined,
    open_capture_picker: () => undefined,
  });
  await page.goto("/capture");
  await expect.poll(() => bridge.callsFor("capture_panel_ready")).toHaveLength(1);
  await bridge.emit("capture-shortcut", true);
  await expect.poll(() => bridge.callsFor("open_capture_picker")).toHaveLength(1);
  await expect(page.getByRole("alert")).toHaveText(
    "Could not load tags. Capture did not start. Try again.",
  );
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  expect(bridge.callsFor("start_capture")).toHaveLength(0);
  await bridge.emit("capture-shortcut", false);
  await expect(page.getByRole("alert")).toHaveText(
    "Could not load tags, so capture cannot start yet.",
  );
  const start = page.getByRole("button", { name: "Start capturing" });
  await expect(start).toBeDisabled();
  await page.unroute("**/api/tags");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(start).toBeEnabled();
});

test("does not preselect a remembered app that stopped playing since the picker last opened", async ({
  page,
}) => {
  let sources = [{ id: "4242", name: "Spotify", icon: null }];
  const bridge = await desktop(page, {
    capture_sources: () => sources,
    capture_panel_ready: () => undefined,
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      "movo.capture.choices",
      JSON.stringify({
        source: { kind: "application", id: "4242", name: "Spotify" },
        microphone: { on: false, device: null },
        transcribe: false,
        tagIds: [],
      }),
    ),
  );
  await page.goto("/capture");
  await expect.poll(() => bridge.callsFor("capture_panel_ready")).toHaveLength(1);
  await bridge.emit("capture-shortcut", false);
  await expect(page.getByRole("radio", { name: "Spotify" })).toBeChecked();

  sources = [];
  await bridge.emit("capture-shortcut", false);
  await expect(page.getByRole("radio", { name: "Whole system" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Spotify" })).toHaveCount(0);
});

const headset = { id: "headset", name: "Headset Microphone (Jabra Evolve2 65 Stereo)" };
const builtIn = { id: "built-in", name: "Microphone Array (Realtek Audio)" };

const rememberMicrophone = (page: Page, device: typeof headset | null) =>
  page.addInitScript(
    (microphone) =>
      localStorage.setItem(
        "movo.capture.choices",
        JSON.stringify({ source: { kind: "system" }, microphone, transcribe: false, tagIds: [] }),
      ),
    { on: true, device },
  );

test("checks the chosen microphone before the start and records it with the computer", async ({
  page,
}) => {
  const bridge = await desktop(page, {
    capture_sources: () => [],
    capture_microphones: () => [builtIn, headset],
    start_capture: () => undefined,
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Capture audio" }).click();
  const dialog = page.getByRole("dialog", { name: "Capture audio" });
  const microphone = dialog.getByRole("switch", { name: "Microphone" });
  const devices = dialog.getByRole("combobox", { name: "Microphone" });
  const meter = dialog.getByRole("meter", { name: "Microphone level" });
  await expect(microphone).not.toBeChecked();
  await expect(devices).toBeDisabled();
  await expect(dialog.getByText("Apps appear here while they play sound.")).toBeVisible();
  const height = await dialog.evaluate((element) => element.clientHeight);

  await microphone.press("Space");
  await expect(microphone).toBeFocused();
  await expect(dialog.getByText("Headphones give the cleanest recording.")).toBeVisible();
  await expect(
    dialog.getByRole("radio", { name: /Everything you hear\. The movo player stays paused\./u }),
  ).toBeChecked();
  await expect
    .poll(() => bridge.callsFor("preview_microphone"))
    .toEqual([{ microphone: { id: null } }]);
  await bridge.emit("microphone-preview-level", 0.4);
  await expect(meter).toHaveAttribute("aria-valuenow", "40");
  expect(await dialog.evaluate((element) => element.clientHeight)).toBe(height);

  await devices.click();
  await page.getByRole("option", { name: headset.name }).click();
  await expect(devices).toHaveText(headset.name);
  await expect
    .poll(() => bridge.callsFor("preview_microphone").at(-1))
    .toEqual({ microphone: { id: headset.id } });
  expect(bridge.callsFor("stop_microphone_preview")).toHaveLength(0);

  await microphone.click();
  await expect(meter).toHaveCount(0);
  await expect.poll(() => bridge.callsFor("stop_microphone_preview")).toHaveLength(1);
  await microphone.click();
  await expect.poll(() => bridge.callsFor("preview_microphone")).toHaveLength(3);

  await dialog.getByRole("button", { name: "Start capturing" }).click();
  await expect(dialog).toBeHidden();
  expect(bridge.callsFor("start_capture")).toEqual([
    {
      source: { kind: "system" },
      microphone: { id: headset.id },
      title: expect.stringMatching(/^Whole system, \S/u),
      transcribe: false,
      tagIds: [],
    },
  ]);
  await expect.poll(() => bridge.callsFor("stop_microphone_preview")).toHaveLength(2);

  await page.getByRole("button", { name: "Capture audio" }).click();
  await expect(microphone).toBeChecked();
  await expect(devices).toHaveText(headset.name);
  await dialog.getByRole("radio", { name: /Microphone only/u }).check();
  await expect.poll(() => bridge.callsFor("preview_microphone")).toHaveLength(4);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect.poll(() => bridge.callsFor("stop_microphone_preview")).toHaveLength(3);
});

test("starts a microphone-only capture from the shortcut window without changing the remembered switch", async ({
  page,
}) => {
  await page.clock.install();
  const bridge = await desktop(page, {
    capture_sources: () => [{ id: "4242", name: "Spotify", icon: null }],
    capture_microphones: () => [builtIn],
    capture_panel_ready: () => undefined,
    close_capture_panel: () => undefined,
    start_capture: () => undefined,
  });
  await page.goto("/capture");
  await expect.poll(() => bridge.callsFor("capture_panel_ready")).toHaveLength(1);
  await bridge.emit("capture-shortcut", false);
  await expect(page.getByRole("radio", { name: "Whole system" })).toBeFocused();
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Microphone only" })).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Spotify" })).toBeChecked();
  await page.clock.runFor(1000);
  await page.clock.resume();
  expect(bridge.callsFor("preview_microphone")).toHaveLength(0);

  await page.keyboard.press("ArrowUp");
  const only = page.getByRole("radio", { name: "Microphone only" });
  await expect(only).toBeFocused();
  await expect(page.getByRole("switch", { name: "Microphone" })).toHaveCount(0);
  await expect
    .poll(() => bridge.callsFor("preview_microphone"))
    .toEqual([{ microphone: { id: null } }]);
  const devices = page.getByRole("combobox", { name: "Microphone" });
  await devices.press("Enter");
  await expect(page.getByRole("option", { name: builtIn.name })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
  expect(bridge.callsFor("close_capture_panel")).toHaveLength(0);

  await expect(page.getByRole("button", { name: "Start capturing" })).toBeEnabled();
  await only.press("Enter");
  await expect
    .poll(() => bridge.callsFor("start_capture"))
    .toEqual([
      {
        source: { kind: "microphone" },
        microphone: { id: null },
        title: expect.stringMatching(/^Microphone, \S/u),
        transcribe: false,
        tagIds: [],
      },
    ]);
  await bridge.emit("capture-shortcut", false);
  await expect(page.getByRole("radio", { name: "Microphone only" })).toBeChecked();
  await page.getByRole("radio", { name: "Whole system" }).click();
  await expect(page.getByRole("switch", { name: "Microphone" })).not.toBeChecked();
});

test("keeps a remembered microphone closed until it is chosen again and waits for a missing one", async ({
  page,
}) => {
  let microphones: unknown = [builtIn];
  const bridge = await desktop(page, {
    capture_sources: () => [],
    capture_microphones: () => microphones,
    capture_panel_ready: () => undefined,
    start_capture: () => undefined,
  });
  await rememberMicrophone(page, headset);
  await page.goto("/capture");
  await expect.poll(() => bridge.callsFor("capture_panel_ready")).toHaveLength(1);
  await bridge.emit("capture-shortcut", false);
  const devices = page.getByRole("combobox", { name: "Microphone" });
  const start = page.getByRole("button", { name: "Start capturing" });
  await expect(devices).toContainText(headset.name);
  await expect(devices).toContainText("Not connected");
  await expect(page.getByRole("alert")).toHaveText("Connect it or choose another microphone.");
  await expect(start).toBeDisabled();

  microphones = [builtIn, headset];
  await expect(start).toBeEnabled();
  await expect(devices).toHaveText(headset.name);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("meter")).toHaveCount(0);
  expect(bridge.callsFor("preview_microphone")).toHaveLength(0);

  microphones = [];
  await expect(start).toBeDisabled();
  await devices.click();
  await page.getByRole("option", { name: "System default" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "No microphone found. Connect one to record it.",
  );
  microphones = rejection({ error: "Could not capture the audio. Try again." });
  await expect(start).toBeDisabled();
  microphones = [headset];
  await expect(start).toBeEnabled();
  expect(bridge.callsFor("preview_microphone")).toHaveLength(0);

  await bridge.emit("capture-shortcut", true);
  await expect
    .poll(() => bridge.callsFor("start_capture")[0])
    .toMatchObject({ source: { kind: "system" }, microphone: { id: headset.id } });
});

test("explains a microphone that cannot be opened or listed", async ({ page }) => {
  const denied = "movo cannot use the microphone. Allow it in the system settings.";
  let previewed: unknown = rejection({ error: denied });
  const bridge = await desktop(page, {
    capture_sources: () => [],
    capture_microphones: () => rejection({ error: "Could not capture the audio. Try again." }),
    preview_microphone: () => previewed,
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Capture audio" }).click();
  const microphone = page.getByRole("switch", { name: "Microphone" });
  await expect(microphone).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await microphone.click();
  await expect(page.getByRole("alert")).toHaveText(denied);
  await expect(page.getByRole("meter")).toHaveCount(0);
  previewed = undefined;
  await microphone.click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await microphone.click();
  await expect(page.getByRole("alert")).toHaveText("Could not list the microphones.");
  await expect(page.getByRole("meter", { name: "Microphone level" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start capturing" })).toBeEnabled();
  await expect.poll(() => bridge.callsFor("preview_microphone")).toHaveLength(2);
});

test("mutes the microphone and shows a silent or disconnected one in the header", async ({
  page,
}) => {
  await page.clock.install();
  const recording = {
    ...recordingFrom("Teams"),
    pausesPlayback: true,
    microphone: { muted: false, connected: true },
  };
  let muting: unknown;
  const bridge = await desktop(page, {
    capture_status: () => recording,
    mute_capture_microphone: () => muting,
  });
  await page.goto("/");
  const indicator = page.getByRole("button", { name: /^Capturing/u });
  await indicator.click();
  await bridge.emit("capture-level", { computer: 0.5, microphone: 0.2 });
  await expect(page.getByRole("meter", { name: "Computer level" })).toHaveAttribute(
    "aria-valuenow",
    "50",
  );
  await expect(page.getByRole("meter", { name: "Microphone level" })).toHaveAttribute(
    "aria-valuenow",
    "20",
  );

  await bridge.emit("capture-level", { computer: 0.5, microphone: 0 });
  await page.clock.fastForward(6000);
  const silentMicrophone = page.getByText(/^No sound from the microphone\./u);
  await expect(silentMicrophone).toBeVisible();
  await expect(indicator).toHaveAccessibleName(/^Capturing · \d+:\d\d$/u);

  const mute = page.getByRole("button", { name: "Mute microphone" });
  await expect(mute).toHaveAttribute("aria-pressed", "false");
  muting = rejection({ code: "captureMissing", error: "There is no audio capture to finish." });
  await mute.click();
  await expect(page.getByRole("alert")).toHaveText("There is no audio capture to finish.");
  muting = undefined;
  await mute.click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(bridge.callsFor("mute_capture_microphone")).toEqual([{ muted: true }, { muted: true }]);
  await bridge.emit("capture-status", {
    ...recording,
    microphone: { muted: true, connected: true },
  });
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await expect(mute).toBeFocused();
  await expect(silentMicrophone).toHaveCount(0);
  await expect(indicator).toHaveAccessibleName(/^Capturing · \d+:\d\d Microphone muted$/u);
  await bridge.emit("capture-level", { computer: 0, microphone: 0 });
  await page.clock.fastForward(6000);
  await expect(indicator).toHaveAccessibleName(/ · No sound Microphone muted$/u);
  await expect(silentMicrophone).toHaveCount(0);
  await mute.click();
  await expect
    .poll(() => bridge.callsFor("mute_capture_microphone").at(-1))
    .toEqual({ muted: false });
  await bridge.emit("capture-status", recording);
  await bridge.emit("capture-level", { computer: 0, microphone: 0 });
  await expect(indicator).toHaveAccessibleName(/^Capturing · \d+:\d\d$/u);

  await bridge.emit("capture-status", {
    ...recording,
    microphone: { muted: false, connected: false },
  });
  await expect(indicator).toHaveAccessibleName(/ · Microphone disconnected$/u);
  await expect(page.getByRole("status")).toHaveText("Microphone disconnected");
  await expect(
    page.getByText(
      "The microphone is disconnected. movo records silence in its place until it reconnects.",
    ),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 640, height: 700 });
  await expect(indicator).toHaveAccessibleName(/ · Microphone disconnected$/u);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(640);
});

test("mutes a microphone-only capture from the recording bar", async ({ page }) => {
  const recording = {
    state: "recording",
    kind: "microphone",
    title: "Microphone, now",
    source: null,
    startedAt: Date.now(),
    pausesPlayback: true,
    microphone: { muted: false, connected: true },
  };
  const bridge = await desktop(page, {
    capture_status: () => recording,
    capture_panel_ready: () => undefined,
    mute_capture_microphone: () => undefined,
  });
  await page.goto("/capture");
  await expect(page.getByText("Microphone", { exact: true })).toBeVisible();
  const mute = page.getByRole("button", { name: "Mute microphone" });
  await mute.click();
  await expect.poll(() => bridge.callsFor("mute_capture_microphone")).toEqual([{ muted: true }]);
  await bridge.emit("capture-status", {
    ...recording,
    microphone: { muted: true, connected: true },
  });
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await bridge.emit("capture-status", {
    ...recording,
    microphone: { muted: true, connected: false },
  });
  await expect(page.getByText("Microphone disconnected")).toBeVisible();
});

test("starts one whole-system capture when the shortcut repeats while tags load", async ({
  page,
}) => {
  let releaseTags: (() => void) | undefined;
  const tagsReady = new Promise<void>((resolve) => {
    releaseTags = resolve;
  });
  await page.route("**/api/tags", async (route) => {
    await tagsReady;
    await route.continue();
  });
  const bridge = await desktop(page, {
    capture_sources: () => [],
    capture_panel_ready: () => undefined,
    open_capture_picker: () => undefined,
    start_capture: () => undefined,
  });
  await page.goto("/capture");
  await expect.poll(() => bridge.callsFor("capture_panel_ready")).toHaveLength(1);
  await bridge.emit("capture-shortcut", true);
  await bridge.emit("capture-shortcut", true);
  releaseTags?.();
  await expect.poll(() => bridge.callsFor("start_capture")).toHaveLength(1);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(bridge.callsFor("start_capture")).toHaveLength(1);
  expect(bridge.callsFor("open_capture_picker")).toHaveLength(0);
});

test("opens the capture panel from the shortcut, starts by keyboard and stops from the recording pill", async ({
  page,
}) => {
  let status: Record<string, unknown> = { state: "idle" };
  let startResult: unknown;
  const bridge = await desktop(page, {
    capture_status: () => status,
    capture_sources: () => [
      { id: "4242", name: "Spotify", icon: null },
      { id: "4343", name: "Teams", icon: null },
    ],
    capture_panel_ready: () => undefined,
    open_capture_picker: () => undefined,
    close_capture_panel: () => undefined,
    start_capture: () => startResult,
    stop_capture: () => undefined,
  });
  const announce = (next: Record<string, unknown>) => {
    status = next;
    return bridge.emit("capture-status", next);
  };
  await page.addInitScript(() =>
    localStorage.setItem(
      "movo.capture.choices",
      JSON.stringify({
        source: { kind: "application", id: "4242", name: "Spotify" },
        microphone: { on: false, device: null },
        transcribe: true,
        tagIds: ["deleted-tag"],
      }),
    ),
  );
  await page.goto("/capture");
  await expect.poll(() => bridge.callsFor("capture_panel_ready")).toHaveLength(1);
  await expect
    .poll(() => bridge.callsFor("fit_capture_picker").at(-1)?.height)
    .toBeGreaterThan(300);
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);

  await bridge.emit("capture-shortcut", false);
  const spotify = page.getByRole("radio", { name: "Spotify" });
  await expect(spotify).toBeChecked();
  await expect(spotify).toBeFocused();
  await expect(page.getByRole("switch", { name: "Transcribe when saved" })).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Teams" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Start capturing" })).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect.poll(() => bridge.callsFor("start_capture")).toHaveLength(1);
  expect(bridge.callsFor("start_capture")[0]).toEqual({
    source: { kind: "application", id: "4343", name: "Teams" },
    microphone: null,
    title: expect.stringMatching(/^Teams, \S/u),
    transcribe: true,
    tagIds: [],
  });

  await bridge.emit("capture-shortcut", false);
  await expect(page.getByRole("radio", { name: "Teams" })).toBeChecked();
  await announce(recordingFrom("Teams"));
  await expect(page.getByText(/^\d+:\d\d$/u)).toBeVisible();
  await expect(page.getByText("Teams", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Stop and save" }).click();
  await expect.poll(() => bridge.callsFor("stop_capture")).toHaveLength(1);
  await announce({ state: "saving", title: "Teams, now", pausesPlayback: false });
  await expect(page.getByText("Saving capture…")).toBeVisible();

  await announce({ state: "idle" });
  startResult = rejection({
    code: "captureBusy",
    error: "Another audio capture is already running.",
  });
  await bridge.emit("capture-shortcut", true);
  await expect.poll(() => bridge.callsFor("start_capture")).toHaveLength(2);
  expect(bridge.callsFor("start_capture")[1]).toEqual({
    source: { kind: "system" },
    microphone: null,
    title: expect.stringMatching(/^Whole system, \S/u),
    transcribe: true,
    tagIds: [],
  });
  await expect.poll(() => bridge.callsFor("open_capture_picker")).toHaveLength(1);
  await expect(page.getByRole("alert")).toHaveText("Another audio capture is already running.");
  await page.keyboard.press("Escape");
  await expect.poll(() => bridge.callsFor("close_capture_panel")).toHaveLength(1);
});

test("records, replaces and removes the capture shortcut and explains a taken or unsupported one", async ({
  page,
}) => {
  let releaseFails = false;
  let shortcut: Record<string, unknown> = {
    keys: null,
    capturesSystem: false,
    availability: "ready",
    command: '"C:\\Program Files\\movo\\movo.exe" --toggle-capture',
  };
  const bridge = await desktop(page, {
    window_preferences: () => ({ closeAction: "ask", rememberWindow: true, checkUpdates: false }),
    capture_shortcut: () => shortcut,
    pause_capture_shortcut: ({ paused }) =>
      paused && releaseFails
        ? rejection({
            code: "captureShortcutRelease",
            error: "Could not release the previous shortcut. Try again.",
          })
        : shortcut,
    set_capture_shortcut: ({ shortcut: next }) => {
      if (typeof next !== "object" || next === null) throw new Error("Missing shortcut");
      if (Reflect.get(next, "keys") === "Control+Alt+KeyT")
        return rejection({
          code: "captureShortcutTaken",
          error: "Another app is already using this shortcut. Choose a different one.",
        });
      shortcut = { ...shortcut, ...next };
      return shortcut;
    },
  });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Click to set" }).click();
  await expect(
    page.getByText(/^Hold Ctrl, Alt or \S+ and press a key\. Esc cancels\.$/u),
  ).toBeVisible();
  await page.keyboard.press("Shift+KeyR");
  await page.keyboard.press("Control+Alt+Shift+KeyR");
  const change = page.getByRole("button", { name: "Change shortcut, now Ctrl Alt Shift R" });
  await expect(change).toBeVisible();
  await expect(change.locator("kbd")).toHaveText(["Ctrl", "Alt", "Shift", "R"]);
  await expect
    .poll(() => bridge.callsFor("pause_capture_shortcut"))
    .toEqual([{ paused: true }, { paused: false }]);
  expect(bridge.callsFor("set_capture_shortcut")).toEqual([
    { shortcut: { keys: "Control+Alt+Shift+KeyR", capturesSystem: false } },
  ]);

  releaseFails = true;
  await change.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Could not release the previous shortcut. Try again.",
  );
  await expect(change).toBeVisible();
  releaseFails = false;
  await change.click();
  await page.keyboard.press("Escape");
  await expect(change).toBeVisible();
  await change.click();
  await page.keyboard.press("Control+Alt+KeyT");
  await expect(page.getByRole("alert")).toHaveText(
    "Another app is already using this shortcut. Choose a different one.",
  );
  await expect(change).toBeVisible();

  const action = page.getByRole("combobox", { name: "When the shortcut is pressed" });
  await action.click();
  await page.getByRole("option", { name: "Capture the whole system" }).click();
  await expect(action).toHaveText("Capture the whole system");
  await expect(
    page.getByText(
      "Starts right away with the microphone, transcription and tags you chose last time.",
    ),
  ).toBeVisible();
  expect(bridge.callsFor("set_capture_shortcut").at(-1)).toEqual({
    shortcut: { keys: "Control+Alt+Shift+KeyR", capturesSystem: true },
  });

  await page.getByRole("button", { name: "Remove shortcut" }).click();
  await expect(page.getByRole("button", { name: "Click to set" })).toBeVisible();

  await page.getByRole("button", { name: "Click to set" }).click();
  await page.keyboard.press("Control+Alt+Shift+KeyR");
  await change.click();
  shortcut = { ...shortcut, availability: "taken" };
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alert")).toHaveText(
    "Another app is using this shortcut, so it does nothing now. Choose a different one.",
  );

  shortcut = { ...shortcut, availability: "unsupported" };
  await page.reload();
  await expect(
    page.getByText(
      "This desktop does not let apps set global shortcuts. In your system keyboard settings, add a shortcut that runs this command:",
    ),
  ).toBeVisible();
  await expect(
    page.getByText('"C:\\Program Files\\movo\\movo.exe" --toggle-capture'),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Click to set" })).toHaveCount(0);

  await page.evaluate(() => {
    Object.defineProperty(Clipboard.prototype, "writeText", {
      value: () => Promise.reject(new DOMException("Denied", "NotAllowedError")),
    });
  });
  await page.getByRole("button", { name: "Copy command" }).click();
  await expect(
    page.getByText("Could not copy the command. Select it and copy it yourself."),
  ).toBeVisible();
});

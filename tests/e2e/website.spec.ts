import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const distDirectory = resolve("website/dist");

const mimeTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".xml": "application/xml; charset=utf-8",
};

let server: Server | undefined;
let siteUrl = "";

test.beforeAll(async () => {
  if (!existsSync(join(distDirectory, "index.html"))) {
    throw new Error("Run bun run --cwd website build before running website browser tests");
  }
  const instance = createServer((request, response) => {
    const pathname = (request.url ?? "/").split("?")[0] ?? "/";
    const candidate = resolve(distDirectory, pathname.replace(/^\/+/, ""));
    if (!candidate.startsWith(distDirectory)) {
      response.writeHead(403);
      response.end();
      return;
    }
    const target =
      existsSync(candidate) && statSync(candidate).isDirectory()
        ? join(candidate, "index.html")
        : candidate;
    if (!existsSync(target) || statSync(target).isDirectory()) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": mimeTypes[extname(target)] ?? "application/octet-stream",
    });
    createReadStream(target).pipe(response);
  });
  await new Promise<void>((done) => {
    instance.listen(0, "127.0.0.1", () => done());
  });
  server = instance;
  const address = instance.address();
  if (!address || typeof address === "string") {
    throw new Error("Website test server did not bind a TCP port");
  }
  siteUrl = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  const active = server;
  if (!active) return;
  await new Promise<void>((done, fail) => {
    active.close((error) => (error ? fail(error) : done()));
  });
});

test("renders English and Polish builds without console errors and links latest installers", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto(`${siteUrl}/`);
  await expect(page).toHaveTitle("movo: turn recordings into text");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Turn recordings");

  await page.locator("#get").scrollIntoViewIfNeeded();
  const windowsLink = page.locator("#gets a", { hasText: "Windows" });
  const macLink = page.locator("#gets a", { hasText: "macOS" });
  const linuxLink = page.locator("#gets a", { hasText: "Linux" });
  await expect(windowsLink).toHaveAttribute("href", /_x64-setup\.exe$/);
  await expect(macLink).toHaveAttribute("href", /_aarch64\.dmg$/);
  await expect(linuxLink).toHaveAttribute("href", /_amd64\.AppImage$/);
  expect(await windowsLink.evaluate((element) => getComputedStyle(element).cursor)).toBe("pointer");

  await page.locator("footer").getByRole("link", { name: "Polski" }).click();
  await expect(page).toHaveURL(`${siteUrl}/pl/`);
  await expect(page).toHaveTitle("movo: zamień nagrania w tekst");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Zamień nagrania");

  await page.locator("footer").getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(`${siteUrl}/`);
  expect(errors).toEqual([]);
});

test("opens a matched passage from the hero before ReadDemo hydrates", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${siteUrl}/`);
  await expect(page.locator("#read")).not.toHaveAttribute("data-ready", "");

  await page.locator("#q").fill("third step");
  const jump = page.locator("#jump");
  await expect(jump).toBeVisible();
  await jump.click();

  await expect(page.locator("#read")).toHaveAttribute("data-ready", "");
  await expect(page.locator("#read h3").first()).toContainText("Walking the north pier");
  await expect(page.locator("#lines")).toContainText("Mind the third step, it moves.");
  await expect(page.locator("#lines .passage.now")).toBeFocused();
});

test("switches transcript language without width shift and copies the transcript", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let copied = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          copied = text;
        },
        readText: async () => copied,
      },
    });
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${siteUrl}/`);
  await page.locator("#read").scrollIntoViewIfNeeded();
  await expect(page.locator("#read")).toHaveAttribute("data-ready", "");

  const widthBefore = await page.evaluate(() => document.documentElement.clientWidth);
  const languageButton = page.locator("#lang").locator("..");
  await languageButton.click();
  await expect(page.locator("#m-lang")).toBeVisible();
  const widthOpen = await page.evaluate(() => document.documentElement.clientWidth);
  expect(widthOpen).toBe(widthBefore);

  await page.locator("#m-lang").getByRole("menuitemradio", { name: "Polski" }).click();
  await expect(page.locator("#lang")).toHaveText("Polski");
  await expect(page.locator("#lines")).toContainText("Uczysz się spać przy zapalonym świetle.");

  await page.getByRole("button", { name: "Copy transcript" }).click();
  const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboardText).toContain("Uczysz się spać przy zapalonym świetle.");
});

test("syncs PowerSwitch with an earlier unplug and toggles without shifting layout", async ({
  page,
}) => {
  let intercepted = false;
  let releaseSwitchIsland: (() => void) | undefined;
  const switchIslandHeld = new Promise<void>((resolveHold) => {
    releaseSwitchIsland = resolveHold;
  });

  await page.route("**/*PowerSwitch*.js", async (route) => {
    intercepted = true;
    await switchIslandHeld;
    await route.continue();
  });

  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto(`${siteUrl}/`);
  await page.locator("#local").scrollIntoViewIfNeeded();

  const plug = page.locator("#plug");
  await expect(plug).toHaveAttribute("aria-pressed", "true");
  await plug.click();
  await expect(plug).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("body")).toHaveClass(/offline/);

  await expect.poll(() => intercepted).toBe(true);
  releaseSwitchIsland?.();

  const offlineButton = page.locator("#net").getByRole("button", { name: "Offline" });
  const onlineButton = page.locator("#net").getByRole("button", { name: "Online" });
  await expect(offlineButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#netsay")).toHaveText("Unplugged. The transcript keeps coming.");

  const offlineHeight = await page
    .locator("#local")
    .evaluate((element) => Math.round(element.getBoundingClientRect().height));
  await onlineButton.click();
  await expect(onlineButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#netsay")).toHaveText("The cable is in.");
  await expect(plug).toHaveAttribute("aria-pressed", "true");
  const onlineHeight = await page
    .locator("#local")
    .evaluate((element) => Math.round(element.getBoundingClientRect().height));
  expect(onlineHeight).toBe(offlineHeight);
});

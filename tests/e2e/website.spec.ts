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

test("records a source and keeps its open transcript when it is recorded again", async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.clock.install();
  await page.goto(`${siteUrl}/`);
  const room = page.locator("#capture");
  await room.scrollIntoViewIfNeeded();
  const call = room.getByRole("button", { name: "Video call" });
  const lines = page.locator("#lines");

  await page.locator("#bell").dragTo(call);
  await expect(call).toHaveAttribute("aria-pressed", "true");
  await page.clock.fastForward(17_000);
  await expect(call).toHaveAttribute("aria-pressed", "false");
  await page.clock.fastForward(2000);
  await page
    .locator("#library")
    .getByRole("button", { name: /^Video call, / })
    .press("Enter");
  await lines.getByRole("button", { name: /See you tomorrow/ }).press("Enter");

  await call.press("Enter");
  await page.clock.fastForward(2500);
  await call.press("Enter");
  await page.clock.fastForward(2000);
  await expect(lines.locator(".now")).toContainText("See you tomorrow.");

  await room.getByRole("button", { name: "Open transcript" }).click();
  await expect(lines).not.toContainText("See you tomorrow.");
  await expect(lines.locator(".now")).toContainText("Can you hear me?");
  await page.clock.runFor(500);
  expect(errors).toEqual([]);
});

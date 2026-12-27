import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { LibraryItem } from "../../src/shared/contracts/library.ts";
import type { TranscriptionJob } from "../../src/shared/contracts/transcriptions.ts";
import { timedWords } from "../helpers/timed-words.ts";

const wave = readFileSync(resolve("tests/fixtures/tone.wav"));
const libraryList = /\/api\/media(\?.*)?$/u;

const listed = (
  title: string,
  transcription: LibraryItem["transcription"],
  overrides: Partial<LibraryItem> = {},
): LibraryItem => ({
  id: randomUUID(),
  title,
  originalName: `${title}.wav`,
  kind: "audio",
  contentType: "audio/wav",
  byteSize: 1000,
  durationSeconds: 2,
  importedAt: Date.now(),
  sourceUrl: null,
  tags: [],
  fileRemovedAt: null,
  pinnedAt: null,
  transcription,
  ...overrides,
});

const completedJob = (mediaId: string, text: string): TranscriptionJob => ({
  mediaId,
  modelId: "parakeet-ultra-q8",
  resultModelId: "parakeet-ultra-q8",
  speakerModelId: null,
  resultSpeakerModelId: null,
  status: "completed",
  phase: "finished",
  phaseProgress: null,
  transcript: { language: "en", words: timedWords(0, 1800, text) },
  revision: 0,
  resultRevision: 0,
  device: { backend: "cpu", name: "Test CPU" },
  speakerDevice: null,
  resultDevice: null,
  resultSpeakerDevice: null,
  error: null,
  cleanupError: null,
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

async function serveLibrary(page: Page, items: LibraryItem[], cleanupError?: string) {
  const library = { items };
  await page.route(libraryList, (route) => {
    if (route.request().method() !== "GET") return route.continue();
    return route.fulfill({ json: { items: library.items, transcribing: false } });
  });
  await page.route("**/api/media/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const item = library.items.find((entry) => entry.id === id);
    if (!item) return route.fulfill({ status: 404, json: { error: "Not found." } });
    if (route.request().method() !== "DELETE") return route.fulfill({ json: item });
    if (item.transcription === "active")
      return route.fulfill({
        status: 409,
        json: { error: "Cancel the transcription before deleting this recording." },
      });
    library.items = library.items.filter((entry) => entry.id !== id);
    return route.fulfill({ json: { ...item, cleanupError } });
  });
  await page.route("**/api/media/*/transcription", (route) =>
    route.fulfill({ status: 404, json: { error: "Not transcribed." } }),
  );
  return library;
}

const row = (page: Page, title: string) =>
  page.getByRole("link", { name: `Open ${title}`, exact: true });

test("renames a recording in place from its row, recovers from a rejected title and keeps it after reload", async ({
  page,
}) => {
  const title = `Inline ${randomUUID()}`;
  const renamed = `Rozmowa ${randomUUID()}`;
  const blurred = `Blurred ${randomUUID()}`;
  await page.goto("/");
  await page.getByRole("button", { name: "Import files", exact: true }).click();
  const importDialog = page.getByRole("dialog", { name: "Import files" });
  await importDialog
    .getByLabel("Choose media files")
    .setInputFiles({ name: `${title}.wav`, mimeType: "audio/wav", buffer: wave });
  await importDialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(row(page, title)).toBeVisible({ timeout: 15000 });
  await page.keyboard.press("Escape");

  await row(page, title).hover();
  await page.getByRole("button", { name: `More actions for ${title}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Rename recording" }).click();
  const field = page.getByRole("textbox", { name: "Title", exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(title);
  await field.fill("unsaved");
  await field.press("Escape");
  await expect(row(page, title)).toBeFocused();

  await page.keyboard.press("F2");
  await expect(field).toBeFocused();
  await field.fill(`  ${renamed}  `);
  let rejected = false;
  await page.route("**/api/media/*", async (route) => {
    if (route.request().method() !== "PATCH" || rejected) return route.fallback();
    rejected = true;
    expect(route.request().postDataJSON()).toEqual({ title: renamed });
    await route.fulfill({ status: 500, json: { error: "Could not save this title." } });
  });
  await field.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Could not save this title.");
  await expect(field).toHaveValue(`  ${renamed}  `);
  await expect(field).toBeFocused();
  await field.press("Enter");
  await expect(row(page, renamed)).toBeFocused();
  await expect(row(page, title)).toHaveCount(0);

  await page.keyboard.press("F2");
  await field.fill(blurred);
  await page.getByRole("heading", { name: "Library", exact: true }).click();
  await expect(row(page, blurred)).toBeVisible();
  await page.reload();
  await expect(row(page, blurred)).toBeVisible();
  await row(page, blurred).focus();
  await page.keyboard.press("F2");
  await field.fill("   ");
  await field.press("Enter");
  await expect(row(page, blurred)).toBeFocused();
  await page.keyboard.press("F2");
  await field.fill("");
  await field.press("Enter");
  await expect(field).toHaveCount(0);
  await expect(row(page, blurred)).toBeFocused();
});

test("opens the row menu with a right click, moves between rows with arrows and deletes with focus on the next row", async ({
  page,
}) => {
  const [first, second, third] = [
    listed("First notes", "none"),
    listed("Second notes", "none"),
    listed("Third notes", "none"),
  ];
  const library = await serveLibrary(page, [first, second, third]);
  await page.goto("/");

  await row(page, second.title).click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Delete recording…" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/u);

  await row(page, first.title).focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, second.title)).toBeFocused();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(`Delete “${second.title}”?`);
  await page.keyboard.press("Escape");
  await expect(row(page, second.title)).toBeFocused();

  await page.keyboard.press("Delete");
  await dialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(row(page, second.title)).toHaveCount(0);
  await expect(row(page, third.title)).toBeFocused();
  expect(library.items.map((item) => item.title)).toEqual([first.title, third.title]);
  await page.keyboard.press("ArrowUp");
  await expect(row(page, first.title)).toBeFocused();
});

test("selects a range, transcribes the eligible recordings and reports a partial deletion", async ({
  page,
}) => {
  const items = [
    listed("Alpha", "none"),
    listed("Bravo", "stopped"),
    listed("Charlie", "done"),
    listed("Delta", "active"),
  ];
  const [alpha, bravo, charlie, delta] = items;
  const library = await serveLibrary(page, items);
  const started: string[] = [];
  await page.route(/\/api\/media\/[^/]+\/transcription(\/retry)?$/u, (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({ status: 404, json: { error: "Not transcribed." } });
    const id = new URL(route.request().url()).pathname.split("/")[3] ?? "";
    started.push(`${id}:${route.request().url().endsWith("/retry") ? "retry" : "start"}`);
    return route.fulfill({
      status: 202,
      json: { ...completedJob(id, "queued"), status: "queued", phase: "queued", transcript: null },
    });
  });
  await page.goto("/");

  await row(page, alpha?.title ?? "").hover();
  await page.getByRole("checkbox", { name: `Select ${alpha?.title}` }).click();
  await page
    .getByRole("checkbox", { name: `Select ${charlie?.title}` })
    .click({ modifiers: ["Shift"] });
  const bar = page.getByRole("group", { name: "Selected recordings" });
  await expect(bar.getByRole("status")).toHaveText("3 of 4 selected");
  await expect(page.getByRole("group", { name: "Type" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: `Select ${bravo?.title}` })).toBeChecked();

  await bar.getByRole("button", { name: "Transcribe 2" }).click();
  await expect
    .poll(() => started.toSorted())
    .toEqual([`${alpha?.id}:start`, `${bravo?.id}:retry`].toSorted());
  await expect(bar.getByRole("status")).toHaveText("1 of 4 selected");
  await expect(page.getByRole("checkbox", { name: `Select ${charlie?.title}` })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: `Select ${alpha?.title}` })).not.toBeChecked();

  const selectAll = bar.getByRole("checkbox", { name: "Select all", exact: true });
  await selectAll.click();
  await expect(bar.getByRole("status")).toHaveText("4 of 4 selected");
  await expect(selectAll).toBeChecked();
  await bar.getByText("Select all", { exact: true }).click();
  await expect(bar).toHaveCount(0);
  await expect(page.locator("[data-row-link]").first()).toBeFocused();
  await row(page, delta?.title ?? "").hover();
  await page.getByRole("checkbox", { name: `Select ${delta?.title}` }).click();
  await selectAll.click();
  await expect(bar.getByRole("status")).toHaveText("4 of 4 selected");
  await bar.getByRole("button", { name: "Delete…" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Delete 4 recordings?");
  await dialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    `Deleted 3 of 4. “${delta?.title}” was not deleted: Cancel the transcription before deleting this recording.`,
  );
  await expect(dialog).toContainText("Delete 1 recording?");
  expect(library.items.map((item) => item.title)).toEqual([delta?.title]);
  await dialog.getByRole("button", { name: "Keep recording" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(bar.getByRole("status")).toHaveText("1 of 1 selected");
  await expect(bar.getByRole("button", { name: "Delete…" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Type" })).toBeVisible();

  await row(page, delta?.title ?? "").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Select" }).click();
  await expect(bar.getByRole("status")).toHaveText("1 of 1 selected");
  await expect(page.getByRole("checkbox", { name: `Select ${delta?.title}` })).toBeChecked();
});

test("clears the selection when the search changes instead of restoring it later", async ({
  page,
}) => {
  const morning = listed("Morning notes", "none");
  await serveLibrary(page, [morning, listed("Evening notes", "none")]);
  await page.goto("/");

  await row(page, morning.title).hover();
  await page.getByRole("checkbox", { name: `Select ${morning.title}` }).click();
  const bar = page.getByRole("group", { name: "Selected recordings" });
  await expect(bar.getByRole("status")).toHaveText("1 of 2 selected");

  const search = page.getByRole("combobox", { name: "Search" });
  await search.fill("notes");
  await expect(page).toHaveURL(/q=notes/u);
  await expect(bar).toHaveCount(0);
  await search.fill("");
  await expect(page).not.toHaveURL(/q=/u);
  await expect(row(page, morning.title)).toBeVisible();
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: `Select ${morning.title}` })).not.toBeChecked();
});

test("pins recordings from the row menu, the keyboard and the selection bar", async ({ page }) => {
  const items = [listed("Alpha", "none"), listed("Bravo", "none"), listed("Charlie", "none")];
  const [alpha, bravo, charlie] = items;
  const library = await serveLibrary(page, items);
  const pinRequests: string[] = [];
  let failingId: string | undefined;
  await page.route("**/api/media/*/pin", (route) => {
    const id = new URL(route.request().url()).pathname.split("/")[3];
    const pinned = route.request().method() === "PUT";
    pinRequests.push(`${pinned ? "pin" : "unpin"}:${id}`);
    if (id === failingId) {
      return route.fulfill({ status: 500, json: { error: "Could not save the change." } });
    }
    library.items = library.items
      .map((entry) =>
        entry.id === id ? { ...entry, pinnedAt: pinned ? Date.now() : null } : entry,
      )
      .toSorted(
        (first, second) => Number(second.pinnedAt !== null) - Number(first.pinnedAt !== null),
      );
    return route.fulfill({ json: library.items.find((entry) => entry.id === id) });
  });
  const pinnedRow = (title: string) =>
    page.getByRole("link", { name: `Open ${title}, pinned`, exact: true });
  const firstRow = page.locator("[data-row-link]").first();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Pinned" })).toHaveCount(0);

  await row(page, charlie?.title ?? "").hover();
  await page.getByRole("button", { name: `More actions for ${charlie?.title}` }).click();
  await page.getByRole("menuitem", { name: "Pin recording" }).click();
  await expect(page.getByRole("heading", { name: "Pinned", exact: true })).toBeVisible();
  await expect(firstRow).toHaveAccessibleName(`Open ${charlie?.title}, pinned`);
  await expect(firstRow).toBeFocused();

  await row(page, alpha?.title ?? "").focus();
  await page.keyboard.press("p");
  await expect(pinnedRow(alpha?.title ?? "")).toBeFocused();
  await page.keyboard.press("p");
  await expect(row(page, alpha?.title ?? "")).toBeFocused();
  expect(pinRequests).toEqual([`pin:${charlie?.id}`, `pin:${alpha?.id}`, `unpin:${alpha?.id}`]);

  await row(page, bravo?.title ?? "").hover();
  await page.getByRole("checkbox", { name: `Select ${bravo?.title}` }).click();
  await page.getByRole("checkbox", { name: `Select ${charlie?.title}` }).click();
  const bar = page.getByRole("group", { name: "Selected recordings" });
  await bar.getByRole("button", { name: "Pin 1" }).click();
  await expect(pinnedRow(bravo?.title ?? "")).toBeVisible();
  await expect(bar.getByRole("status")).toHaveText("2 of 3 selected");
  await bar.getByRole("button", { name: "Unpin 2" }).click();
  await expect(page.getByRole("heading", { name: "Pinned" })).toHaveCount(0);
  await bar.getByRole("button", { name: "Pin 2" }).click();
  await expect(pinnedRow(charlie?.title ?? "")).toBeVisible();

  failingId = charlie?.id;
  await bar.getByRole("button", { name: "Unpin 2" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Could not save" })).toHaveText(
    "Could not save the change.",
  );
  await expect(row(page, bravo?.title ?? "")).toBeVisible();
  await expect(bar.getByRole("status")).toHaveText("1 of 3 selected");
  await expect(bar.getByRole("button", { name: "Unpin 1" })).toBeVisible();

  const [pinnedFirst, failingSecond] = library.items.filter((entry) => entry.pinnedAt === null);
  failingId = failingSecond?.id;
  await row(page, alpha?.title ?? "").hover();
  await page.getByRole("checkbox", { name: `Select ${alpha?.title}` }).click();
  await page.getByRole("checkbox", { name: `Select ${bravo?.title}` }).click();
  await expect(bar.getByRole("status")).toHaveText("3 of 3 selected");
  await bar.getByRole("button", { name: "Pin 2" }).click();
  await expect(pinnedRow(pinnedFirst?.title ?? "")).toBeVisible();
  await expect(bar.getByRole("status")).toHaveText("1 of 3 selected");
  await expect(bar.getByRole("button", { name: "Pin 1" })).toBeVisible();
});

import { scrollPosition } from "../helpers/content-scroll.ts";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page, type Route } from "@playwright/test";
import type {
  AiConnection,
  AiModel,
  ChatDetail,
  ChatMessage,
  ChatPart,
  ChatSummary,
  ModelChoice,
} from "../../src/shared/contracts/ask.ts";
import type { CorrectionStatus } from "../../src/shared/contracts/corrections.ts";
import type { LibraryList } from "../../src/shared/contracts/library.ts";
import type { MediaItem } from "../../src/shared/contracts/media.ts";
import type { TranscriptionJob } from "../../src/shared/contracts/transcriptions.ts";
import { timedWords } from "../helpers/timed-words.ts";

const connection: AiConnection = {
  id: randomUUID(),
  kind: "anthropic",
  baseUrl: null,
  reach: null,
  keyHint: "1234",
  createdAt: Date.now(),
};
const models: AiModel[] = [
  { id: "model-a", name: "Model A", contextTokens: 200_000, tools: "yes" },
  { id: "model-b", name: "Model B", contextTokens: 200_000, tools: "yes" },
];
const choice: ModelChoice = {
  connectionId: connection.id,
  modelId: "model-a",
  modelName: "Model A",
  contextTokens: 200_000,
};
const rejection =
  "Anthropic didn't accept this key. Check that you copied it completely and try again.";

const completedJob = (mediaId: string, text: string): TranscriptionJob => ({
  mediaId,
  modelId: "parakeet-ultra-q8",
  speakerModelId: null,
  resultSpeakerModelId: null,
  status: "completed",
  phase: "finished",
  phaseProgress: null,
  transcript: { language: "en", words: timedWords(0, 1500, text) },
  revision: 3,
  resultRevision: 0,
  device: null,
  speakerDevice: null,
  resultDevice: null,
  resultSpeakerDevice: null,
  error: null,
  cleanupError: null,
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

const summaryOf = (id: string, mediaId: string | null, title: string): ChatSummary => ({
  id,
  mediaId,
  connectionId: connection.id,
  modelId: "model-a",
  modelName: "Model A",
  title,
  scope: null,
  recordingCount: 1,
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

const userMessage = (text: string): ChatMessage => ({
  seq: 1,
  role: "user",
  state: "done",
  modelName: null,
  error: null,
  errorKind: null,
  passage: null,
  transcriptReading: null,
  parts: [{ type: "text", text }],
  moments: [],
  createdAt: Date.now(),
});

type ToolPart = Extract<ChatPart, { type: "tool" }>;
const tool = (toolName: string, input: unknown, extra: Partial<ToolPart> = {}): ToolPart => ({
  type: "tool",
  toolName,
  input,
  state: "done",
  resultCount: null,
  revision: null,
  attempt: null,
  ...extra,
});

const answerMessage = (
  state: ChatMessage["state"],
  parts: ChatPart[],
  moments: ChatMessage["moments"] = [],
): ChatMessage => ({
  seq: 2,
  role: "assistant",
  state,
  modelName: "Model A",
  error: null,
  errorKind: null,
  passage: null,
  transcriptReading: null,
  parts: state === "answering" ? [] : parts,
  moments,
  createdAt: Date.now(),
});

const failedAnswer = (
  seq: number,
  error: string,
  errorKind: ChatMessage["errorKind"],
): ChatMessage => ({ ...answerMessage("failed", []), seq, error, errorKind });

async function connectedModel(page: Page) {
  await page.route("**/api/ask/local", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/ask/connections", (route) => route.fulfill({ json: [connection] }));
  await page.route(`**/api/ask/connections/${connection.id}/models`, (route) =>
    route.fulfill({ json: models }),
  );
  await page.route("**/api/ask/default", (route) => route.fulfill({ json: choice }));
}

const liveBody = (text: string) =>
  `event: snapshot\ndata: ${JSON.stringify({ text, activity: null })}\n\nevent: end\ndata: \n\n`;

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("connects an API key on the Settings page after a rejected key and picks the default model", async ({
  page,
}) => {
  let connected = false;
  let saved: ModelChoice | null = null;
  const keys: string[] = [];
  await page.route("**/api/ask/local", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/ask/connections", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: connected ? [connection] : [] });
    const body: { kind: string; apiKey: string } = route.request().postDataJSON();
    keys.push(body.apiKey);
    if (body.apiKey !== "sk-good-1234")
      return route.fulfill({ status: 400, json: { error: rejection } });
    connected = true;
    return route.fulfill({ status: 201, json: connection });
  });
  await page.route(`**/api/ask/connections/${connection.id}/models`, (route) =>
    route.fulfill({ json: models }),
  );
  await page.route("**/api/ask/default", async (route) => {
    if (route.request().method() === "PUT") saved = route.request().postDataJSON();
    return route.fulfill({ json: saved });
  });

  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Transcription", exact: true })).toBeVisible();
  await expect(page.getByText("No model server found")).toBeVisible();
  const gemini = page.getByRole("listitem").filter({ hasText: "Gemini" });
  await expect(gemini).toContainText("Gemini models from Google");
  await gemini.getByRole("button", { name: "Add key" }).click();
  await expect(page.getByLabel("Gemini API key")).toBeVisible();
  await expect(
    gemini.getByRole("link", { name: "Create a key on aistudio.google.com" }),
  ).toHaveAttribute("href", "https://aistudio.google.com/api-keys");
  await gemini.getByRole("button", { name: "Cancel", exact: true }).click();
  const anthropic = page.getByRole("listitem").filter({ hasText: "Claude models from Anthropic" });
  await anthropic.getByRole("button", { name: "Add key" }).click();
  const key = page.getByLabel("Anthropic API key");
  await key.fill("sk-wrong-0000");
  await key.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(rejection);
  await expect(key).toHaveValue("sk-wrong-0000");
  await key.fill("sk-good-1234");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Key ending 1234 · 2 models")).toBeVisible();
  expect(keys).toEqual(["sk-wrong-0000", "sk-good-1234"]);
  const defaultField = page.getByRole("button", { name: "New chats answer with: Model A" });
  await expect(defaultField).toContainText("Anthropic");
  expect(saved).toEqual(choice);
  await defaultField.click();
  await page.getByRole("dialog").getByRole("button", { name: "Model B" }).click();
  await expect.poll(() => saved?.modelId).toBe("model-b");
  await expect(page.getByRole("button", { name: "New chats answer with: Model B" })).toBeVisible();
  expect(await page.evaluate(() => document.body.innerText)).not.toContain("sk-good-1234");
  await page.getByRole("button", { name: "Add address" }).click();
  const serverAddress = page.getByLabel("Server address");
  await serverAddress.fill("192.168.1.20:11434");
  await expect(
    page.getByText("Your network · questions cross it unencrypted over http"),
  ).toBeVisible();
  await serverAddress.fill("http://localhost/?x=1");
  await expect(
    page.getByText("Enter only the server's address, without a login or query."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
  await serverAddress.fill("api.example.com");
  await expect(
    page.getByText(/^Only servers on this computer or your home network/u),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => noHorizontalScroll(page)).toBe(true);
});

test("adds a key again after removing it without asking to remove the new one", async ({
  page,
}) => {
  let connected = true;
  let finishServerScan: (() => void) | undefined;
  let serverScan = Promise.resolve();
  await connectedModel(page);
  await page.route("**/api/ask/local", async (route) => {
    await serverScan;
    return route.fulfill({ json: [] });
  });
  await page.route("**/api/ask/connections", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: connected ? [connection] : [] });
    connected = true;
    return route.fulfill({ status: 201, json: connection });
  });
  await page.route(`**/api/ask/connections/${connection.id}`, (route) => {
    expect(route.request().method()).toBe("DELETE");
    connected = false;
    serverScan = new Promise((finish) => {
      finishServerScan = finish;
    });
    return route.fulfill({ json: connection });
  });

  await page.goto("/settings");
  await expect(page.getByText("No model server found")).toBeVisible();
  await page.getByRole("button", { name: "More for Anthropic" }).click();
  await page.getByRole("menuitem", { name: "Remove key" }).click();
  const confirmation = page.getByRole("alertdialog");
  await confirmation.getByRole("button", { name: "Remove key" }).click();
  await expect(confirmation).toBeHidden();
  await page.getByRole("button", { name: "Add key for Anthropic" }).click();
  finishServerScan?.();
  await page.getByLabel("Anthropic API key").fill("sk-good-1234");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Key ending 1234 · 2 models")).toBeVisible();
  await expect(page.getByLabel("Anthropic API key")).toBeHidden();
  await expect(confirmation).toBeHidden();
});

test("asks about a recording in the side panel, streams the answer and shows the change it made", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  expect(uploaded.status()).toBe(201);
  const media: { id: string } = await uploaded.json();
  let revision = 3;
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: { ...completedJob(media.id, "Anna presents the numbers."), revision } }),
  );
  const chatId = randomUUID();
  const summary = summaryOf(chatId, media.id, "Who presents?");
  const question = userMessage("Who presents?");
  const answer = (state: ChatMessage["state"], change: Partial<ToolPart>): ChatMessage => ({
    ...answerMessage(
      state,
      [
        tool("read_transcript", { mediaId: media.id }),
        {
          type: "text",
          text: "Anna presents the numbers at [1000].",
        },
        tool(
          "replace_in_transcript",
          { mediaId: media.id, revision: 3, find: "Anna", replacement: "Hanna" },
          change,
        ),
      ],
      [{ startMs: 1000, mediaId: media.id }],
    ),
    transcriptReading: "whole",
  });
  let detail: ChatDetail = {
    chat: summary,
    messages: [],
    hiddenBeforeSeq: 0,
  };
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) =>
    route.fulfill({ json: detail.messages.length > 0 ? [summary] : [] }),
  );
  await page.route("**/api/ask/chats", (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ mediaId: media.id, scope: null });
    return route.fulfill({ status: 201, json: detail });
  });
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/ask/chats/${chatId}/messages`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ text: "Who presents?" });
    const changing: ChatMessage = { ...answer("done", { state: "running" }), state: "answering" };
    detail = { ...detail, messages: [question, changing] };
    return route.fulfill({ status: 202, json: detail });
  });
  let finishChange: (() => void) | undefined;
  const changeFinished = new Promise<void>((finish) => {
    finishChange = finish;
  });
  await page.route(`**/api/ask/chats/${chatId}/live`, async (route) => {
    await changeFinished;
    revision = 4;
    detail = { ...detail, messages: [question, answer("done", { resultCount: 1, revision: 4 })] };
    return route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: liveBody("Anna presents"),
    });
  });
  await page.route(`**/api/media/${media.id}/transcription/changes/4`, (route) =>
    route.fulfill({
      json: { places: [{ startMs: 1000, before: "Anna", after: "Hanna", speaker: null }] },
    }),
  );

  await page.goto(`/media/${media.id}`);
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Ask/u })).toBeVisible();
  await page.keyboard.press("/");
  const composer = panel.getByRole("textbox", { name: "Ask about this recording…" });
  await expect(composer).toBeFocused();
  await expect(panel.getByRole("button", { name: "Model A" })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Ask about this recording" })).toBeVisible();
  await expect(
    panel.getByText(
      "Answers use the whole transcript and can be wrong. Check them against the timestamps.",
    ),
  ).toBeVisible();
  await page.keyboard.press("Control+Alt+Slash");
  const findModel = page.getByRole("textbox", { name: "Find a model" });
  await expect(findModel).toBeFocused();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Model B" })).toBeVisible();
  await findModel.press("ArrowDown");
  await findModel.press("Enter");
  await expect(findModel).toHaveCount(0);
  await expect(panel).toBeVisible();
  await composer.fill("Who presents?");
  await composer.press("Enter");
  await expect(panel.getByText("Who presents?", { exact: true })).toBeVisible();
  const moment = panel.getByRole("link", { name: "0:01" });
  await expect(moment).toHaveAttribute("href", `/media/${media.id}?startMs=1000`);
  await expect(panel.getByText("Read the whole transcript")).toHaveCount(0);
  await expect(panel.getByText("Read the transcript")).toBeVisible();
  await expect(panel.getByText("Changing the transcript…")).toBeVisible();
  await expect(panel.getByText("Nothing matched, so nothing changed")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Undo" })).toHaveCount(0);
  finishChange?.();
  await expect(panel.getByText("Changing the transcript…")).toHaveCount(0);
  const place = panel.locator("div", { has: page.locator("del", { hasText: "Anna" }) }).last();
  await expect(place).toHaveText("0:01Anna → Hanna");
  await expect(panel.getByText("Replaced 1 place")).toHaveCount(0);
  await expect(place.getByRole("link", { name: "0:01" })).toHaveAttribute(
    "href",
    `/media/${media.id}?startMs=1000`,
  );
  const answerText = await panel.getByText("Anna presents the numbers at").boundingBox();
  const changeBox = await place.boundingBox();
  expect(changeBox?.y ?? 0).toBeGreaterThan(answerText?.y ?? Infinity);
  await expect(panel.getByRole("button", { name: "Undo" })).toBeEnabled();
  await expect(composer).toHaveAttribute("placeholder", "Ask a follow-up…");

  await composer.press("Escape");
  await expect(panel).toHaveCount(0);
  revision = 5;
  await page.reload();
  await expect(panel).toHaveCount(0);
  await page
    .getByRole("list", { name: "Timestamped passages" })
    .getByText("presents", { exact: false })
    .first()
    .click({ clickCount: 3 });
  await page
    .getByRole("toolbar", { name: "Selected text" })
    .getByRole("button", { name: "Ask about this" })
    .click();
  await expect(panel).toBeVisible();
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue("");
  await expect(place).toHaveText("0:01Anna → Hanna");
  await expect(panel.getByRole("button", { name: "Undo" })).toHaveCount(0);
  await expect(panel.getByText("Anna presents the numbers.", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Remove the passage" }).click();
  await expect(panel.getByRole("button", { name: "Remove the passage" })).toHaveCount(0);
  await composer.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: /^Ask/u }).click();
  await expect(panel).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => noHorizontalScroll(page)).toBe(true);
});

test("keeps the transcript toolbar on one row with Ask and its actions at the right edge", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  const media: { id: string } = await uploaded.json();
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: completedJob(media.id, "Anna presents the numbers.") }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/media/${media.id}`);
  await expect(page.getByText("Transcribed by Parakeet Ultra · edited")).toBeVisible();
  const top = async (name: string) => {
    const found = await page.getByRole("button", { name, exact: true }).boundingBox();
    if (!found) throw new Error(`${name} has no box.`);
    return found.y;
  };
  await expect(async () => {
    const heading = await page.getByRole("heading", { level: 1 }).boundingBox();
    const ask = await top("Ask");
    for (const name of ["Search", "Replace", "History", "Copy transcript", "Export transcript"])
      expect(await top(name)).toBe(ask);
    const exportIcon = await page
      .getByRole("button", { name: "Export transcript" })
      .locator("svg")
      .boundingBox();
    expect((exportIcon?.x ?? 0) + (exportIcon?.width ?? 0)).toBe(
      (heading?.x ?? 0) + (heading?.width ?? 0),
    );
  }).toPass();
  await expect.poll(() => noHorizontalScroll(page)).toBe(true);
});

test("keeps the recording in view and moves it only as far as the open panel needs", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  const media: { id: string } = await uploaded.json();
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: completedJob(media.id, "Anna presents the numbers.") }),
  );
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [] }));
  const title = page.getByRole("heading", { level: 1 });
  const player = page.getByRole("region", { name: "Video player", exact: true });
  const transcript = page.getByRole("list", { name: "Timestamped passages" });
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  const box = async (locator: typeof title) => {
    const found = await locator.boundingBox();
    if (!found) throw new Error("The element has no box.");
    return found;
  };

  await page.setViewportSize({ width: 2100, height: 900 });
  await page.goto(`/media/${media.id}`);
  await expect(transcript).toBeVisible();
  const closedLeft = (await box(title)).x;
  await page.keyboard.press("/");
  await expect(panel).toBeVisible();
  await expect.poll(async () => (await box(title)).x).toBe(closedLeft);

  await page.setViewportSize({ width: 1400, height: 900 });
  await expect
    .poll(async () => {
      const list = await box(transcript);
      return (await box(panel)).x - (list.x + list.width);
    })
    .toBe(40);
  await expect(player).toBeInViewport();
  expect((await box(player)).x + (await box(player)).width).toBeLessThan((await box(transcript)).x);

  await page.setViewportSize({ width: 1100, height: 900 });
  await expect(async () => {
    expect((await box(player)).y).toBeGreaterThan((await box(title)).y);
  }).toPass();
  expect((await box(transcript)).x).toBe((await box(title)).x);
  await expect.poll(() => noHorizontalScroll(page)).toBe(true);
});

test("shows Ask and History in the same place, one at a time, and keeps an unsent question", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  const media: { id: string } = await uploaded.json();
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: completedJob(media.id, "Anna presents the numbers.") }),
  );
  await page.route(`**/api/media/${media.id}/transcription/changes?*`, (route) =>
    route.fulfill({
      json: {
        changes: [
          {
            revision: 3,
            kind: "replace",
            startMs: null,
            before: "Ana",
            after: "Anna",
            modelName: null,
            replacementCount: 1,
            source: "app",
            createdAt: Date.now(),
          },
        ],
        total: 1,
      },
    }),
  );
  await page.route(`**/api/media/${media.id}/transcription/changes/3`, (route) =>
    route.fulfill({
      json: { places: [{ startMs: 0, before: "Ana", after: "Anna", speaker: null }] },
    }),
  );
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [] }));
  const ask = page.getByRole("complementary", { name: "Ask about this recording" });
  const history = page.getByRole("complementary", { name: "History" });
  const toolbar = page.getByRole("toolbar", { name: "Transcript", exact: true });
  const askButton = toolbar.getByRole("button", { name: "Ask", exact: true });
  const historyButton = toolbar.getByRole("button", { name: "History", exact: true });
  const composer = ask.getByRole("textbox", { name: "Ask about this recording…" });
  const transcript = page.getByRole("list", { name: "Timestamped passages" });
  const settledBox = async (locator: typeof ask) => {
    await expect(locator).toHaveCSS("opacity", "1");
    await locator.evaluate((element) =>
      Promise.all(document.getAnimations().map((animation) => animation.finished)).then(
        () => element.isConnected,
      ),
    );
    return locator.boundingBox();
  };

  await page.goto(`/media/${media.id}`);
  await askButton.click();
  await composer.fill("Who presents");
  const askBox = await settledBox(ask);
  const transcriptBox = await transcript.boundingBox();

  await historyButton.click();
  await expect(history).toBeVisible();
  await expect(ask).toBeHidden();
  await expect(askButton).toHaveAttribute("aria-expanded", "false");
  await expect(historyButton).toHaveAttribute("aria-expanded", "true");
  expect(await settledBox(history)).toEqual(askBox);
  expect(await transcript.boundingBox()).toEqual(transcriptBox);

  await history.getByRole("button", { name: "Close history" }).click();
  await expect(history).toHaveCount(0);
  await expect(ask).toBeFocused();
  await expect(composer).toHaveValue("Who presents");

  await historyButton.click();
  await expect(history).toBeVisible();
  await page.keyboard.press("/");
  await expect(history).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue("Who presents");
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);

  await historyButton.click();
  await expect(history).toBeVisible();
  await askButton.click();
  await expect(history).toHaveCount(0);
  await ask.getByRole("button", { name: "Close Ask" }).click();
  await expect(ask).toHaveCount(0);
  await expect(history).toHaveCount(0);

  for (const width of [800, 480]) {
    await page.setViewportSize({ width, height: 700 });
    await historyButton.click();
    const toAsk = history.getByRole("button", { name: "Ask", exact: true });
    const toHistory = ask.getByRole("button", { name: "History", exact: true });
    await toAsk.click();
    await expect(history).toHaveCount(0);
    await expect(toHistory).toBeVisible();
    await composer.fill("Who presents");
    await toHistory.click();
    await expect(ask).toBeHidden();
    await toAsk.click();
    await expect(composer).toHaveValue("Who presents");
    await expect(ask.getByRole("button", { name: "Ask", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(ask).toHaveCount(0);
    await expect(askButton).toBeFocused();

    await askButton.click();
    await toHistory.click();
    await page.keyboard.press("Escape");
    await expect(ask).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(ask).toHaveCount(0);

    await askButton.click();
    await toHistory.click();
    await history.getByRole("button", { name: "Show changes" }).click();
    await history.getByRole("button", { name: "Jump to 0:00" }).click();
    await expect(history).toHaveCount(0);
    await expect(ask).toHaveCount(0);
  }
});

test("keeps every audio control within reach beside the transcript and beside Ask", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.wav` },
  });
  const media: { id: string } = await uploaded.json();
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: completedJob(media.id, "Anna presents the numbers.") }),
  );
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [] }));
  const player = page.getByRole("region", { name: "Player", exact: true });
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  const audio = page.locator("audio");

  await page.setViewportSize({ width: 1280, height: 700 });
  await page.goto(`/media/${media.id}`);
  await expect(page.getByRole("list", { name: "Timestamped passages" })).toBeVisible();
  const duration = () => audio.evaluate((element: HTMLAudioElement) => element.duration);
  await expect.poll(duration).toBeGreaterThan(0);
  await player.getByRole("button", { name: "Forward 10 seconds" }).click();
  await expect
    .poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime))
    .toBe(await duration());
  await player.getByRole("button", { name: "Back 10 seconds" }).click();
  await expect
    .poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime))
    .toBe(0);

  await page.setViewportSize({ width: 1200, height: 700 });
  await page.keyboard.press("/");
  await expect(panel).toBeVisible();
  await expect
    .poll(async () => {
      const [bar, side] = await Promise.all([player.boundingBox(), panel.boundingBox()]);
      return bar && side ? side.x - (bar.x + bar.width) : null;
    })
    .toBeGreaterThanOrEqual(16);
  await player.getByRole("button", { name: "Playback speed 1×" }).click();
  await expect(page.getByRole("menuitemradio", { name: "1.5×" })).toBeVisible();
});

test("blocks questions about a transcript without words", async ({ page, request }) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.wav` },
  });
  const media: { id: string } = await uploaded.json();
  let job: TranscriptionJob = {
    ...completedJob(media.id, "Unused."),
    transcript: { language: null, words: [] },
    revision: 0,
  };
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [] }));
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: job }),
  );
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  await page.goto(`/media/${media.id}`);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(
    panel.getByPlaceholder("No speech was detected, so there is nothing to ask about"),
  ).toBeDisabled();

  job = { ...job, revision: 1 };
  await page.reload();
  await expect(
    panel.getByPlaceholder("Restore a version from History to ask about this recording"),
  ).toBeDisabled();
});

test("offers Try again only while the recording has words to ask about", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.wav` },
  });
  const media: { id: string } = await uploaded.json();
  let job = completedJob(media.id, "Anna presents the numbers.");
  const chatId = randomUUID();
  const summary = summaryOf(chatId, media.id, "Who presents?");
  const detail: ChatDetail = {
    chat: summary,
    messages: [userMessage("Who presents?"), failedAnswer(2, "Anthropic is busy.", "busy")],
    hiddenBeforeSeq: 0,
  };
  let sends = 0;
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [summary] }));
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/ask/chats/${chatId}/messages`, (route) => {
    sends += 1;
    return route.fulfill({ status: 202, json: detail });
  });
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: job }),
  );
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  const tryAgain = panel.getByRole("button", { name: "Try again", exact: true });
  await page.goto(`/media/${media.id}`);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(tryAgain).toBeEnabled();

  job = { ...job, transcript: { language: "en", words: [] } };
  await page.reload();
  await expect(panel.getByRole("alert")).toContainText("Anthropic is busy.");
  await expect(tryAgain).toBeDisabled();
  expect(sends).toBe(0);
});

test("keeps long steps, failures and model names inside the panel, one step per line", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  const media: { id: string } = await uploaded.json();
  const chatId = randomUUID();
  const summary = summaryOf(chatId, media.id, "Who presents?");
  const query = "who presents the quarterly numbers and the budget for next year ".repeat(3).trim();
  const failure = `OpenRouter didn't answer: Failed after 3 attempts. ${"The model is temporarily rate-limited upstream. ".repeat(4).trim()}`;
  const longModel = `Model ${"B".repeat(120)}`;
  const detail: ChatDetail = {
    chat: summary,
    messages: [
      userMessage("Who presents?"),
      failedAnswer(2, failure, "busy"),
      { ...userMessage("Who presents the numbers?"), seq: 3 },
      {
        ...answerMessage("done", [
          tool("search_library", { q: query }),
          tool("read_transcript", { mediaId: media.id }),
          { type: "text", text: "Anna presents the numbers." },
        ]),
        seq: 4,
        modelName: longModel,
        transcriptReading: "parts",
      },
    ],
    hiddenBeforeSeq: 0,
  };
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [summary] }));
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: completedJob(media.id, "Anna presents the numbers.") }),
  );
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  const box = async (locator: ReturnType<typeof page.getByText>) => {
    const found = await locator.boundingBox();
    if (!found) throw new Error("The element has no box.");
    return found;
  };

  await page.goto(`/media/${media.id}`);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const searched = panel.getByText(`Searched for “${query}”`, { exact: true });
  const read = panel.getByText("Read the transcript", { exact: true });
  const failed = panel.getByText(failure, { exact: true });
  const parts = panel.getByText(`The whole transcript didn't fit in ${longModel}'s context`, {
    exact: true,
  });
  await expect(searched).toBeVisible();
  await expect(read).toBeVisible();
  await expect(failed).toBeVisible();
  await expect(parts).toBeVisible();
  await expect(async () => {
    const panelBox = await box(panel);
    const panelRight = panelBox.x + panelBox.width;
    for (const line of [
      searched,
      read,
      failed,
      parts,
      panel.getByText(`${longModel} answers from here`, { exact: true }),
      panel.getByText("Who presents the numbers?", { exact: true }),
    ]) {
      const lineBox = await box(line);
      expect(lineBox.x + lineBox.width).toBeLessThanOrEqual(panelRight);
    }
    expect((await box(read)).y).toBeGreaterThan((await box(searched)).y);
    expect((await box(searched)).y).toBeGreaterThan((await box(parts)).y);
    expect((await box(failed)).x).toBe((await box(searched)).x);
    expect((await box(parts)).x).toBe((await box(searched)).x);
  }).toPass();
});

test("returns a queued question to the field when the transcript loses its words during the answer", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.wav` },
  });
  const media: { id: string } = await uploaded.json();
  let job = completedJob(media.id, "Anna presents the numbers.");
  const chatId = randomUUID();
  const summary = summaryOf(chatId, media.id, "Who presents?");
  const detail: ChatDetail = {
    chat: summary,
    messages: [userMessage("Who presents?"), answerMessage("answering", [])],
    hiddenBeforeSeq: 0,
  };
  let holdLive: (route: Route) => void;
  const liveRequested = new Promise<Route>((resolve) => {
    holdLive = resolve;
  });
  let sends = 0;
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [summary] }));
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/ask/chats/${chatId}/live`, (route) => holdLive(route));
  await page.route(`**/api/ask/chats/${chatId}/messages`, (route) => {
    sends += 1;
    return route.fulfill({ status: 202, json: detail });
  });
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: job }),
  );
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  const composer = panel.getByRole("textbox", { name: "Ask about this recording…" });
  const queuedNotice = panel.getByText("“And then?” is sent when this answer ends.");
  await page.goto(`/media/${media.id}`);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const stop = panel.getByRole("button", { name: "Stop answering", exact: true });
  await stop.hover();
  await expect(page.getByText("Stop answeringEsc", { exact: true })).toBeVisible();
  await expect(stop).toHaveAttribute("aria-keyshortcuts", "Escape");
  await composer.fill("And then?");
  await composer.press("Enter");
  await expect(queuedNotice).toBeVisible();

  const live = await liveRequested;
  job = { ...job, transcript: { language: "en", words: [] } };
  await live.fulfill({
    headers: { "content-type": "text/event-stream" },
    body: "event: end\ndata: \n\n",
  });
  await expect(queuedNotice).toHaveCount(0);
  await expect(composer).toHaveValue("And then?");
  await expect(composer).toBeDisabled();
  expect(sends).toBe(0);
});

test("names the latest failure once, beside its fix, and keeps earlier failures in the chat", async ({
  page,
}) => {
  const chatId = randomUUID();
  const busy = "Anthropic is busy right now.";
  const rejected = "Anthropic no longer accepts your key.";
  const detail: ChatDetail = {
    chat: summaryOf(chatId, null, "Who presents?"),
    messages: [
      userMessage("Who presents?"),
      failedAnswer(2, busy, "busy"),
      { ...userMessage("Who presents the numbers?"), seq: 3 },
      failedAnswer(4, rejected, "key"),
    ],
    hiddenBeforeSeq: 0,
  };
  await connectedModel(page);
  await page.route("**/api/media", (route) =>
    route.fulfill({ json: { items: [], transcribing: false } satisfies LibraryList }),
  );
  await page.route("**/api/ask/chats", (route) => route.fulfill({ json: [detail.chat] }));
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));

  await page.goto(`/ask?chat=${chatId}`);
  await expect(page.getByRole("alert")).toContainText(rejected);
  await expect(page.getByText(rejected)).toHaveCount(1);
  await expect(page.getByText(busy)).toHaveCount(1);
  await page.getByRole("button", { name: "Update key" }).click();
  await expect(page).toHaveURL(/\/settings$/u);
});

test("sends a queued question once and returns it to the field when sending fails", async ({
  page,
}) => {
  const chatId = randomUUID();
  const question = userMessage("Who presents?");
  let detail: ChatDetail = {
    chat: summaryOf(chatId, null, "Who presents?"),
    messages: [question, answerMessage("answering", [])],
    hiddenBeforeSeq: 0,
  };
  let sends = 0;
  await connectedModel(page);
  await page.route("**/api/media", (route) =>
    route.fulfill({ json: { items: [], transcribing: false } satisfies LibraryList }),
  );
  await page.route("**/api/ask/chats", (route) => route.fulfill({ json: [detail.chat] }));
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/ask/chats/${chatId}/live`, (route) =>
    route.fulfill({ headers: { "content-type": "text/event-stream" }, body: liveBody("Anna") }),
  );
  await page.route(`**/api/ask/chats/${chatId}/messages`, (route) => {
    sends += 1;
    return route.fulfill({ status: 503, json: { error: "Movo isn't reachable." } });
  });

  await page.goto(`/ask?chat=${chatId}`);
  const composer = page.getByRole("textbox", { name: "Ask across your library…" });
  await composer.fill("And then?");
  await composer.press("Enter");
  await expect(page.getByText("“And then?” is sent when this answer ends.")).toBeVisible();
  detail = { ...detail, messages: [question, answerMessage("done", [])] };
  await expect(page.getByText("Movo isn't reachable.")).toBeVisible();
  await expect(composer).toHaveValue("And then?");
  await expect(page.getByText("“And then?” is sent when this answer ends.")).toHaveCount(0);
  expect(sends).toBe(1);
});

for (const place of ["panel", "page"] as const)
  test(`stops the answer with one Escape on the stop button in the ${place}`, async ({
    page,
    request,
  }) => {
    const uploaded = await request.post("/api/media", {
      data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
      headers: { "x-file-name": `${randomUUID()}.wav` },
    });
    const media: { id: string } = await uploaded.json();
    const chatId = randomUUID();
    const summary = summaryOf(chatId, place === "panel" ? media.id : null, "Who presents?");
    const detail: ChatDetail = {
      chat: summary,
      messages: [userMessage("Who presents?"), answerMessage("answering", [])],
      hiddenBeforeSeq: 0,
    };
    let stops = 0;
    await connectedModel(page);
    await page.route(/\/api\/ask\/chats(\?.*)?$/u, (route) => route.fulfill({ json: [summary] }));
    await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));
    await page.route(`**/api/ask/chats/${chatId}/live`, () => undefined);
    await page.route(`**/api/ask/chats/${chatId}/stop`, (route) => {
      stops += 1;
      return route.fulfill({ json: detail });
    });
    await page.route(`**/api/media/${media.id}/transcription`, (route) =>
      route.fulfill({ json: completedJob(media.id, "Anna presents the numbers.") }),
    );
    if (place === "panel") {
      await page.goto(`/media/${media.id}`);
      await page.getByRole("button", { name: "Ask", exact: true }).click();
    } else await page.goto(`/ask?chat=${chatId}`);
    const stop = page.getByRole("button", { name: "Stop answering", exact: true });
    await expect(stop).toBeVisible();
    await page.keyboard.press("Tab");
    await stop.focus();
    await expect(page.getByText("Stop answeringEsc", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect.poll(() => stops).toBe(1);
  });

test("returns a queued question with its passage to the field when the panel switches to a new chat", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  expect(uploaded.status()).toBe(201);
  const media: { id: string } = await uploaded.json();
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: completedJob(media.id, "Anna presents the numbers.") }),
  );
  const chatId = randomUUID();
  const summary = summaryOf(chatId, media.id, "Who presents?");
  const detail: ChatDetail = {
    chat: summary,
    messages: [userMessage("Who presents?"), answerMessage("answering", [])],
    hiddenBeforeSeq: 0,
  };
  const requests: string[] = [];
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [summary] }));
  await page.route("**/api/ask/chats", (route) => {
    requests.push("created a chat");
    return route.abort();
  });
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/ask/chats/${chatId}/live`, (route) =>
    route.fulfill({ headers: { "content-type": "text/event-stream" }, body: liveBody("Anna") }),
  );
  await page.route(`**/api/ask/chats/${chatId}/messages`, (route) => {
    requests.push("sent");
    return route.abort();
  });

  await page.goto(`/media/${media.id}`);
  await expect(page.getByRole("button", { name: /^Ask/u })).toBeVisible();
  await page
    .getByRole("list", { name: "Timestamped passages" })
    .getByText("presents", { exact: false })
    .first()
    .click({ clickCount: 3 });
  await page
    .getByRole("toolbar", { name: "Selected text" })
    .getByRole("button", { name: "Ask about this" })
    .click();
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  const composer = panel.getByRole("textbox", { name: "Ask about this recording…" });
  const removePassage = panel.getByRole("button", { name: "Remove the passage" });
  await expect(removePassage).toBeVisible();
  await composer.fill("And then?");
  await composer.press("Enter");
  await expect(panel.getByText("“And then?” is sent when this answer ends.")).toBeVisible();
  await expect(removePassage).toHaveCount(0);
  await panel.getByRole("button", { name: "New chat" }).click();
  await expect(composer).toHaveValue("And then?");
  await expect(removePassage).toBeVisible();
  await expect(panel.getByText("“And then?” is sent when this answer ends.")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("returns a queued question once when its send fails after the panel switched chats", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  expect(uploaded.status()).toBe(201);
  const media: { id: string } = await uploaded.json();
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: completedJob(media.id, "Anna presents the numbers.") }),
  );
  const chatId = randomUUID();
  const summary = summaryOf(chatId, media.id, "Who presents?");
  const question = userMessage("Who presents?");
  let detail: ChatDetail = {
    chat: summary,
    messages: [question, answerMessage("answering", [])],
    hiddenBeforeSeq: 0,
  };
  const held: Route[] = [];
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [summary] }));
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/ask/chats/${chatId}/live`, (route) =>
    route.fulfill({ headers: { "content-type": "text/event-stream" }, body: liveBody("Anna") }),
  );
  await page.route(`**/api/ask/chats/${chatId}/messages`, (route) => {
    held.push(route);
  });

  await page.goto(`/media/${media.id}`);
  await expect(page.getByRole("button", { name: /^Ask/u })).toBeVisible();
  await page.keyboard.press("/");
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  const composer = panel.getByRole("textbox", { name: "Ask about this recording…" });
  await composer.fill("And then?");
  await composer.press("Enter");
  detail = { ...detail, messages: [question, answerMessage("done", [])] };
  await expect.poll(() => held.length).toBe(1);
  await panel.getByRole("button", { name: "New chat" }).click();
  await held[0]?.fulfill({ status: 503, json: { error: "Movo isn't reachable." } });
  await expect(panel.getByText("Movo isn't reachable.")).toBeVisible();
  await expect(composer).toHaveValue("And then?");
  expect(held).toHaveLength(1);
});

const passageStart = (index: number) => index * 4000;

function silentWav(seconds: number) {
  const rate = 8000;
  const samples = rate * seconds;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples, 40);
  return Buffer.concat([header, Buffer.alloc(samples, 0x80)]);
}

test("moves the open recording to each chosen moment, again on a repeated choice and while finding", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: silentWav(300),
    headers: { "x-file-name": `${randomUUID()}.wav` },
  });
  expect(uploaded.status()).toBe(201);
  const media: { id: string } = await uploaded.json();
  const cited = passageStart(50);
  const earlier = passageStart(20);
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({
      json: {
        ...completedJob(media.id, ""),
        transcript: {
          language: "en",
          words: Array.from({ length: 60 }, (_, index) =>
            timedWords(
              passageStart(index),
              passageStart(index) + 2000,
              `Passage ${index} says something worth hearing.`,
            ),
          ).flat(),
        },
      },
    }),
  );
  const chatId = randomUUID();
  const detail: ChatDetail = {
    chat: summaryOf(chatId, media.id, "Where is it?"),
    messages: [
      userMessage("Where is it?"),
      answerMessage(
        "done",
        [{ type: "text", text: `It is said here [${cited}] and first here [${earlier}].` }],
        [
          { startMs: cited, mediaId: media.id },
          { startMs: earlier, mediaId: media.id },
        ],
      ),
    ],
    hiddenBeforeSeq: 0,
  };
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [detail.chat] }));
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));

  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto(`/media/${media.id}`);
  await expect(page.getByRole("button", { name: /^Ask/u })).toBeVisible();
  const player = page.locator("audio");
  await player.evaluate((element) => {
    element.dataset.probe = "kept";
  });
  await page.keyboard.press("/");
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  const passage = (startMs: number) => page.locator(`li[data-start-ms="${startMs}"]`);
  const playerSeconds = () => player.evaluate((element: HTMLMediaElement) => element.currentTime);

  await panel.getByRole("link", { name: "3:20" }).click();
  await expect(page).toHaveURL(new RegExp(`startMs=${cited}`, "u"));
  await expect(passage(cited)).toBeInViewport();
  await expect.poll(playerSeconds).toBeCloseTo(cited / 1000, 0);

  let lastScroll = -1;
  await expect
    .poll(
      async () => {
        const scroll = await scrollPosition(page);
        const settled = scroll === lastScroll;
        lastScroll = scroll;
        return settled;
      },
      { intervals: [150] },
    )
    .toBe(true);
  await page.mouse.move(640, 400);
  for (let step = 0; step < 6; step += 1) await page.mouse.wheel(0, -500);
  await expect(passage(cited)).not.toBeInViewport();
  const entries = await page.evaluate(() => history.length);
  await panel.getByRole("link", { name: "3:20" }).click();
  await expect(passage(cited)).toBeInViewport();
  expect(await page.evaluate(() => history.length)).toBe(entries);

  await panel.getByRole("link", { name: "1:20" }).click();
  await expect(page).toHaveURL(new RegExp(`startMs=${earlier}`, "u"));
  await expect(passage(earlier)).toBeInViewport();
  await expect.poll(playerSeconds).toBeCloseTo(earlier / 1000, 0);
  expect(await player.evaluate((element) => element.dataset.probe)).toBe("kept");

  await page.getByRole("button", { name: "Replace", exact: true }).click();
  const form = page.getByRole("form", { name: "Find and replace" });
  await page.getByLabel("Find", { exact: true }).fill("worth");
  await panel.getByRole("link", { name: "3:20" }).click();
  await expect(page).toHaveURL(new RegExp(`startMs=${cited}`, "u"));
  await expect(passage(cited)).toBeInViewport();
  await expect(form).toBeInViewport();
  await expect(page.getByLabel("Find", { exact: true })).toHaveValue("worth");
});

test("keeps the speaker filter and opens the cited turn on every choice of a moment", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: silentWav(60),
    headers: { "x-file-name": `${randomUUID()}.wav` },
  });
  expect(uploaded.status()).toBe(201);
  const media: { id: string } = await uploaded.json();
  const cited = passageStart(5);
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({
      json: {
        ...completedJob(media.id, ""),
        transcript: {
          language: "en",
          words: Array.from({ length: 8 }, (_, index) =>
            timedWords(passageStart(index), passageStart(index) + 2000, `Passage ${index}.`).map(
              (word) => ({ ...word, speaker: (index % 2) + 1 }),
            ),
          ).flat(),
        },
      },
    }),
  );
  const chatId = randomUUID();
  const detail: ChatDetail = {
    chat: summaryOf(chatId, media.id, "Where is it?"),
    messages: [
      userMessage("Where is it?"),
      answerMessage(
        "done",
        [{ type: "text", text: `Speaker 2 says it here [${cited}].` }],
        [{ startMs: cited, mediaId: media.id }],
      ),
    ],
    hiddenBeforeSeq: 0,
  };
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [detail.chat] }));
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));

  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto(`/media/${media.id}?speakers=%5B1%5D`);
  const transcript = page.getByRole("region", { name: "Transcription", exact: true });
  const passage = page.locator(`li[data-start-ms="${cited}"]`);
  await expect(transcript.getByRole("button", { name: "Speaker 1", exact: true })).toBeVisible();
  await expect(passage).toHaveCount(0);
  await page.keyboard.press("/");
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  const moment = panel.getByRole("link", { name: "0:20" });

  await moment.click();
  await expect(page).toHaveURL(new RegExp(`startMs=${cited}`, "u"));
  await expect(page).toHaveURL(/[?&]speakers=/u);
  await expect(passage).toBeInViewport();
  await transcript.getByRole("button", { name: /^Hide: Speaker 2/u }).click();
  await expect(passage).toHaveCount(0);

  const entries = await page.evaluate(() => history.length);
  await moment.click();
  await expect(passage).toBeInViewport();
  expect(await page.evaluate(() => history.length)).toBe(entries);
  await expect(transcript.getByRole("button", { name: "Speaker 1", exact: true })).toBeVisible();

  await transcript.getByRole("button", { name: "Search", exact: true }).click();
  await transcript.getByRole("searchbox", { name: "Search this transcript" }).fill("passage");
  await expect(page).toHaveURL(/[?&]q=passage(?:&|$)/u);
  await moment.click();
  await expect(page).not.toHaveURL(/[?&]q=/u);
  expect(await page.evaluate(() => history.length)).toBe(entries + 1);
  await page.goBack();
  await expect(page).toHaveURL(/[?&]q=passage(?:&|$)/u);
});

test("opens an earlier chat about the recording from the panel's history", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  const media: { id: string } = await uploaded.json();
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: completedJob(media.id, "Anna presents the numbers.") }),
  );
  const chat = (title: string, answer: string): ChatDetail => ({
    chat: summaryOf(randomUUID(), media.id, title),
    messages: [userMessage(title), answerMessage("done", [{ type: "text", text: answer }])],
    hiddenBeforeSeq: 0,
  });
  const latest = chat("Who presents?", "Anna presents.");
  const earlier = chat("What is shown?", "The numbers are shown.");
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) =>
    route.fulfill({ json: [latest.chat, earlier.chat] }),
  );
  for (const detail of [latest, earlier])
    await page.route(`**/api/ask/chats/${detail.chat.id}`, (route) =>
      route.fulfill({ json: detail }),
    );

  await page.goto(`/media/${media.id}`);
  await expect(page.getByRole("button", { name: /^Ask/u })).toBeVisible();
  await page.keyboard.press("/");
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  await expect(panel.getByText("Anna presents.")).toBeVisible();
  await panel.getByRole("button", { name: "Earlier chats" }).click();
  await expect(page.getByRole("group").getByText("Earlier chats")).toBeVisible();
  await page.getByRole("menuitem", { name: "What is shown?" }).click();
  await expect(panel.getByText("The numbers are shown.")).toBeVisible();
  await expect(panel.getByText("Anna presents.")).toHaveCount(0);
});

test("follows the correction an answer started below its text and keeps its outcome after later ones", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  const media: { id: string } = await uploaded.json();
  let revision = 3;
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: { ...completedJob(media.id, "Anna presents the numbers."), revision } }),
  );
  const attempt = randomUUID();
  const detail: ChatDetail = {
    chat: summaryOf(randomUUID(), media.id, "Fix the whole transcript"),
    messages: [
      userMessage("Fix the whole transcript"),
      answerMessage("done", [
        tool("correct_transcript", { mediaId: media.id }, { attempt }),
        { type: "text", text: "Correct with AI is checking the transcript." },
      ]),
    ],
    hiddenBeforeSeq: 0,
  };
  const running: CorrectionStatus = {
    status: "running",
    attempt,
    modelName: "Model A",
    notes: null,
    done: 3,
    total: 13,
    error: null,
    noModel: false,
    correctedCount: null,
    resultRevision: null,
  };
  let correction = running;
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [detail.chat] }));
  await page.route(`**/api/ask/chats/${detail.chat.id}`, (route) =>
    route.fulfill({ json: detail }),
  );
  let latest: CorrectionStatus = running;
  await page.route(`**/api/media/${media.id}/correction`, (route) =>
    route.fulfill({ json: latest }),
  );
  await page.route(`**/api/media/${media.id}/correction/attempts/${attempt}`, (route) =>
    route.fulfill({ json: correction }),
  );
  await page.route(`**/api/media/${media.id}/transcription/changes/4`, (route) =>
    route.fulfill({
      json: { places: [{ startMs: 0, before: "Anna", after: "Hanna", speaker: null }] },
    }),
  );

  await page.goto(`/media/${media.id}`);
  await expect(page.getByRole("button", { name: /^Ask/u })).toBeVisible();
  await page.keyboard.press("/");
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  await expect(panel.getByText("Correcting the transcript…")).toBeVisible();
  await expect(panel.getByText("3 of 13 passages checked")).toBeVisible();

  revision = 4;
  correction = { ...running, status: "completed", done: 13, correctedCount: 1, resultRevision: 4 };
  latest = correction;
  await expect(panel.getByText("Corrected 1 place")).toBeVisible();
  await expect(panel.getByText("By Model A")).toBeVisible();
  const places = panel.getByRole("list", { name: "Changed places" }).getByRole("listitem");
  await expect(places).toHaveText("0:00Anna → Hanna");
  await expect(panel.getByRole("button", { name: "Undo" })).toBeEnabled();
  const answerText = await panel.getByText("Correct with AI is checking").boundingBox();
  expect((await places.boundingBox())?.y ?? 0).toBeGreaterThan(answerText?.y ?? Infinity);

  revision = 5;
  latest = { ...correction, attempt: randomUUID(), correctedCount: 0, resultRevision: null };
  await page.reload();
  await page.keyboard.press("/");
  await expect(panel.getByText("Corrected 1 place")).toBeVisible();
  await expect(places).toHaveText("0:00Anna → Hanna");
  await expect(panel.getByRole("button", { name: "Undo" })).toHaveCount(0);

  correction = { ...correction, correctedCount: 0, resultRevision: null };
  await page.reload();
  await page.keyboard.press("/");
  await expect(panel.getByText("Model A found nothing to correct")).toBeVisible();
});

test("undoes a speaker name an answer gave while it is still the speaker's name", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  const media: { id: string } = await uploaded.json();
  const named = (name: string): TranscriptionJob => {
    const job = completedJob(media.id, "Anna presents the numbers.");
    const words = (job.transcript?.words ?? []).map((word) => ({ ...word, speaker: 2 }));
    return { ...job, transcript: { language: "en", words, speakers: [{ id: 2, name }] } };
  };
  let job = named("Ann");
  await page.route(`**/api/media/${media.id}/transcription`, (route) =>
    route.fulfill({ json: job }),
  );
  const renamed: unknown[] = [];
  await page.route(`**/api/media/${media.id}/transcription/speakers/rename`, (route) => {
    renamed.push(route.request().postDataJSON());
    job = named("Anna");
    return route.fulfill({ json: job });
  });
  const detail: ChatDetail = {
    chat: summaryOf(randomUUID(), media.id, "Who is speaker 2?"),
    messages: [
      userMessage("Who is speaker 2?"),
      answerMessage("done", [
        { type: "text", text: "Speaker 2 is Ann." },
        tool(
          "rename_speaker",
          { mediaId: media.id, speaker: 2, name: "Ann" },
          { previousName: "Anna", resultRevision: 0 },
        ),
      ]),
    ],
    hiddenBeforeSeq: 0,
  };
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [detail.chat] }));
  await page.route(`**/api/ask/chats/${detail.chat.id}`, (route) =>
    route.fulfill({ json: detail }),
  );

  await page.goto(`/media/${media.id}`);
  await expect(page.getByRole("button", { name: /^Ask/u })).toBeVisible();
  await page.keyboard.press("/");
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  await expect(panel.getByText("Named Speaker 2 “Ann”")).toBeVisible();
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect(panel.getByText("Name change undone")).toBeVisible();
  expect(renamed).toEqual([
    { speaker: 2, name: "Anna", expectedName: "Ann", expectedResultRevision: 0 },
  ]);
  await page.reload();
  await page.keyboard.press("/");
  await expect(panel.getByText("Named Speaker 2 “Ann”")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("keeps long recording titles inside the Choose recordings dialog", async ({ page }) => {
  const titles = [
    "Short",
    "weekend z życia programisty - software factory, jesień i nowe projekty, które zaczynam",
    "Bardzodługitytułbezspacjiktórysięniełamieanizawijawcalenawetwąskimoknie",
  ];
  const library: LibraryList = {
    items: titles.map((title) => ({
      id: randomUUID(),
      title,
      originalName: "recording.wav",
      kind: "audio",
      contentType: "audio/wav",
      byteSize: 1000,
      durationSeconds: 2,
      importedAt: Date.now(),
      sourceUrl: null,
      tags: [],
      fileRemovedAt: null,
      pinnedAt: null,
      transcription: "done",
    })),
    transcribing: false,
  };
  await connectedModel(page);
  await page.route("**/api/ask/chats", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/media*", (route) => route.fulfill({ json: library }));

  for (const width of [900, 360]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto("/ask");
    await page.getByRole("button", { name: "Scope: All recordings" }).click();
    await page.getByRole("menuitem", { name: "Choose recordings…" }).click();
    const dialog = page.getByRole("dialog");
    const boxes = dialog.getByRole("checkbox");
    await expect(boxes).toHaveCount(titles.length);
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    const placed = await boxes.evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return `${box.left}:${box.width}`;
      }),
    );
    expect(new Set(placed).size).toBe(1);
  }
});

test("connects a detected local server with a model confirmed to use tools", async ({ page }) => {
  const server: AiConnection = {
    id: randomUUID(),
    kind: "server",
    baseUrl: "http://127.0.0.1:8080",
    reach: "this-computer",
    keyHint: null,
    createdAt: Date.now(),
  };
  const served: AiModel[] = [
    { id: "gemma-small", name: "gemma-small", contextTokens: 131_072, tools: "unknown" },
    { id: "gemma-large", name: "gemma-large", contextTokens: 131_072, tools: "yes" },
  ];
  let connected = false;
  let saved: ModelChoice | null = null;
  await page.route("**/api/ask/local", (route) =>
    route.fulfill({
      json: connected
        ? []
        : [
            {
              name: "llama-server",
              baseUrl: server.baseUrl,
              modelIds: served.map((model) => model.id),
            },
          ],
    }),
  );
  await page.route("**/api/ask/connections", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: connected ? [server] : [] });
    connected = true;
    return route.fulfill({ status: 201, json: server });
  });
  await page.route(`**/api/ask/connections/${server.id}/models`, (route) =>
    route.fulfill({ json: served }),
  );
  await page.route("**/api/ask/default", (route) => {
    if (route.request().method() === "PUT") saved = route.request().postDataJSON();
    return route.fulfill({ json: saved });
  });
  await page.route("**/api/ask/chats", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/media", (route) =>
    route.fulfill({ json: { items: [], transcribing: false } satisfies LibraryList }),
  );

  await page.goto("/ask");
  const row = page.getByRole("listitem").filter({ hasText: "llama-server" });
  await expect(row).toContainText("gemma-small, gemma-large");
  await row.getByRole("button", { name: "Use it" }).click();
  await expect.poll(() => saved?.modelId).toBe("gemma-large");
  await expect(page.getByRole("textbox", { name: "Ask across your library…" })).toBeVisible();
});

test("keeps the chosen model visible in a folded group and starts the keyboard on it", async ({
  page,
}) => {
  const many = Array.from({ length: 12 }, (_, index) => ({
    id: `model-${index + 1}`,
    name: `Model ${index + 1}`,
    contextTokens: 200_000,
    tools: "yes" as const,
  }));
  let saved: ModelChoice = { ...choice, modelId: "model-9", modelName: "Model 9" };
  await page.route("**/api/ask/local", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/ask/connections", (route) => route.fulfill({ json: [connection] }));
  await page.route(`**/api/ask/connections/${connection.id}/models`, (route) =>
    route.fulfill({ json: many }),
  );
  await page.route("**/api/ask/default", (route) => {
    if (route.request().method() === "PUT") saved = route.request().postDataJSON();
    return route.fulfill({ json: saved });
  });
  await page.route("**/api/ask/chats", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/media", (route) =>
    route.fulfill({ json: { items: [], transcribing: false } satisfies LibraryList }),
  );

  await page.goto("/ask");
  await page.getByRole("button", { name: "Model 9" }).click();
  const findModel = page.getByRole("textbox", { name: "Find a model" });
  await expect(findModel).toBeFocused();
  const picker = page.getByRole("dialog");
  await expect(picker.getByRole("button", { name: "Model 9", pressed: true })).toBeVisible();
  await expect(picker.getByRole("button", { name: /^Model \d+$/u })).toHaveCount(1);
  await expect(picker.getByText("11 more — type to find one")).toBeVisible();
  await findModel.press("Enter");
  await expect(findModel).toHaveCount(0);
  expect(saved.modelId).toBe("model-9");
  await page.getByRole("button", { name: "Model 9" }).click();
  await findModel.fill("model 1");
  await findModel.press("ArrowDown");
  await findModel.press("Enter");
  await expect.poll(() => saved.modelId).toBe("model-10");
});

test("asks across the library within a chosen scope and shows the sources grouped by recording", async ({
  page,
}) => {
  const mediaId = randomUUID();
  const recording: MediaItem = {
    id: mediaId,
    title: "Weekly sync",
    originalName: "weekly-sync.wav",
    kind: "audio",
    contentType: "audio/wav",
    byteSize: 1000,
    durationSeconds: 2,
    importedAt: Date.now(),
    sourceUrl: null,
    tags: [],
    fileRemovedAt: null,
    pinnedAt: null,
  };
  const library: LibraryList = {
    items: [{ ...recording, transcription: "done" }],
    transcribing: false,
  };
  const chatId = randomUUID();
  const summary = summaryOf(chatId, null, "Who presents the numbers?");
  const question = userMessage("Who presents the numbers?");
  const answer = (state: ChatMessage["state"]) =>
    answerMessage(state, [
      tool("search_library", { q: "numbers" }, { resultCount: 1 }),
      tool("read_transcript", { mediaId }),
      {
        type: "text",
        text: `Anna does, in [Weekly sync 0:00](/media/${mediaId}?startMs=0).`,
      },
    ]);
  let detail: ChatDetail = {
    chat: { ...summary, scope: { kind: "audio" } },
    messages: [],
    hiddenBeforeSeq: 0,
  };
  const created: unknown[] = [];
  await connectedModel(page);
  await page.route("**/api/media", (route) => route.fulfill({ json: library }));
  await page.route(`**/api/media/${mediaId}/transcription`, (route) =>
    route.fulfill({ json: completedJob(mediaId, "Anna presents the numbers.") }),
  );
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/ask/chats", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: detail.messages.length > 0 ? [detail.chat] : [] });
    created.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: detail });
  });
  await page.route(`**/api/ask/chats/${chatId}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/ask/chats/${chatId}/messages`, (route) => {
    detail = { ...detail, messages: [question, answer("answering")] };
    return route.fulfill({ status: 202, json: detail });
  });
  await page.route(`**/api/ask/chats/${chatId}/live`, (route) => {
    detail = { ...detail, messages: [question, answer("done")] };
    return route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: liveBody("Anna"),
    });
  });

  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Ask", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Ask", exact: true, level: 1 })).toBeVisible();
  await expect(page.getByText("All 1 recording has a transcript.")).toBeVisible();
  await page.getByRole("button", { name: "Scope: All recordings" }).click();
  await page.getByRole("menuitemradio", { name: "Audio" }).click();
  await expect(page.getByRole("button", { name: "Scope: Audio" })).toBeVisible();
  const composer = page.getByRole("textbox", { name: "Ask across your library…" });
  await composer.fill("Who presents the numbers?");
  await composer.press("Enter");
  expect(created).toEqual([{ mediaId: null, scope: { kind: "audio" } }]);
  await expect(page).toHaveURL(new RegExp(`chat=${chatId}`, "u"));
  await expect(
    page.getByRole("heading", { name: "Who presents the numbers?", level: 1 }),
  ).toBeVisible();
  const heading = await page
    .getByRole("heading", { name: "Who presents the numbers?", level: 1 })
    .boundingBox();
  const bubble = await page
    .getByText("Who presents the numbers?", { exact: true })
    .last()
    .boundingBox();
  expect((bubble?.y ?? 0) - ((heading?.y ?? 0) + (heading?.height ?? 0))).toBeLessThan(48);
  await expect(page.getByText("Searched the library · read 1")).toBeVisible();
  const sources = page.getByRole("list", { name: "Sources" });
  await expect(sources.getByText("Weekly sync", { exact: true }).first()).toBeVisible();
  await expect(sources.getByRole("link", { name: "Open Weekly sync" })).toBeVisible();
  await expect(sources.getByRole("link", { name: "0:00" })).toHaveAttribute(
    "href",
    `/media/${mediaId}?startMs=0`,
  );
  await expect(sources.locator("mark", { hasText: "numbers" })).toBeVisible();
  await page.getByRole("link", { name: "Ask", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Recent" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Who presents the numbers\?.*1 recording · Today/u }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => noHorizontalScroll(page)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("link", { name: /Who presents the numbers\?/u }).click();
  const arrow = await page
    .getByRole("list", { name: "Sources" })
    .getByRole("listitem")
    .first()
    .locator("svg")
    .boundingBox();
  await page.mouse.click((arrow?.x ?? 0) + (arrow?.width ?? 0) / 2, (arrow?.y ?? 0) + 4);
  await expect(page).toHaveURL(new RegExp(`/media/${mediaId}$`, "u"));
});

test("selects a dynamic library scope by tag name", async ({ page, request }) => {
  const name = `Research ${randomUUID().slice(0, 8)}`;
  const response = await request.post("/api/tags", { data: { name } });
  expect(response.status()).toBe(201);
  await connectedModel(page);
  await page.goto("/ask");
  await page.getByRole("button", { name: "Scope: All recordings" }).click();
  await page.getByRole("menuitem", { name: "With tags" }).hover();
  await page.getByRole("menuitemcheckbox", { name, exact: true }).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: `Scope: ${name}` })).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: `Ask about recordings tagged ${name}…` }),
  ).toBeVisible();
});

const fulfillGet = (json: unknown) => (route: Route) => {
  expect(route.request().method()).toBe("GET");
  return route.fulfill({ json });
};

async function toggleMcp(scope: Pick<Page, "getByRole" | "getByText">, endpoint: string) {
  await expect(scope.getByRole("button", { name: "Copy MCP command" })).toHaveCount(0);
  await scope.getByRole("button", { name: "How to connect" }).click();
  await expect(scope.getByText(`claude mcp add --transport http movo ${endpoint}`)).toBeVisible();
  await scope.getByRole("button", { name: "Codex", exact: true }).click();
  await expect(scope.getByText(`codex mcp add movo --url ${endpoint}`)).toBeVisible();
  await scope.getByRole("button", { name: "Hide instructions" }).click();
  await expect(scope.getByRole("button", { name: "Copy MCP command" })).toHaveCount(0);
}

test("shows the open Ask connect layout with collapsible MCP on Ask and in the panel, without MCP in translation", async ({
  page,
  request,
}) => {
  await page.route("**/api/ask/local", fulfillGet([]));
  await page.route("**/api/ask/connections", fulfillGet([]));
  await page.route("**/api/ask/default", fulfillGet(null));
  await page.route("**/api/ask/chats", fulfillGet([]));
  await page.route(
    "**/api/media",
    fulfillGet({ items: [], transcribing: false } satisfies LibraryList),
  );

  await page.goto("/ask");
  const title = page.getByRole("heading", { name: "Ask", exact: true, level: 1 });
  const localModels = page.getByRole("heading", { name: "Local models", exact: true, level: 2 });
  await expect(title).toBeVisible();
  await expect(localModels).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connect a model" })).toHaveCount(0);
  await expect(page.getByText("Another server", { exact: true })).toBeVisible();
  await expect(page.getByText("Gemini models from Google", { exact: true })).toBeVisible();
  await expect(async () => {
    const [titleBox, localBox] = await Promise.all([
      title.boundingBox(),
      localModels.boundingBox(),
    ]);
    expect(titleBox).not.toBeNull();
    expect(localBox).not.toBeNull();
    expect(localBox?.x).toBe(titleBox?.x);
  }).toPass();

  const endpoint = new URL("/mcp", page.url()).href;
  await toggleMcp(page, endpoint);

  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/sample.webm", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.webm` },
  });
  expect(uploaded.status()).toBe(201);
  const media: { id: string } = await uploaded.json();
  await page.route(
    `**/api/media/${media.id}/transcription`,
    fulfillGet(completedJob(media.id, "Anna presents the numbers.")),
  );
  await page.route("**/api/ask/chats?*", fulfillGet([]));

  await page.goto(`/media/${media.id}`);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Ask about this recording" });
  await expect(panel.getByRole("heading", { name: "Connect a model", level: 3 })).toBeVisible();
  await expect(panel.getByText("Another server", { exact: true })).toBeVisible();
  await toggleMcp(panel, endpoint);
  await panel.getByRole("button", { name: "Close Ask" }).click();

  await page.getByRole("button", { name: /Language:/u }).click();
  await page.getByRole("menuitem", { name: "Translate to another language…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Connect a model" })).toBeVisible();
  await expect(dialog.getByText("Connect an agent via MCP")).toHaveCount(0);
});

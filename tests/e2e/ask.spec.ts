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
  resultModelId: "parakeet-ultra-q8",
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
    route.fulfill({ json: { changes: [], total: 0 } }),
  );
  await connectedModel(page);
  await page.route("**/api/ask/chats?*", (route) => route.fulfill({ json: [] }));
  const ask = page.getByRole("complementary", { name: "Ask about this recording" });
  const history = page.getByRole("complementary", { name: "History" });
  const toolbar = page.getByRole("toolbar", { name: "Transcript", exact: true });
  const askButton = toolbar.getByRole("button", { name: "Ask", exact: true });
  const historyButton = toolbar.getByRole("button", { name: "History", exact: true });
  const composer = ask.getByRole("textbox", { name: "Ask about this recording…" });

  await page.goto(`/media/${media.id}`);
  await askButton.click();
  await composer.fill("Who presents");

  await historyButton.click();
  await expect(history).toBeVisible();
  await expect(ask).toBeHidden();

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
  await expect(page.getByRole("button", { name: "Stop answering", exact: true })).toBeVisible();
  await composer.fill("And then?");
  await composer.press("Enter");
  await expect(page.getByText("“And then?” is sent when this answer ends.")).toBeVisible();
  detail = { ...detail, messages: [question, answerMessage("done", [])] };
  await expect(page.getByText("Movo isn't reachable.")).toBeVisible();
  await expect(composer).toHaveValue("And then?");
  await expect(page.getByText("“And then?” is sent when this answer ends.")).toHaveCount(0);
  expect(sends).toBe(1);
});

test("stops the answer with one Escape on the stop button", async ({ page, request }) => {
  const uploaded = await request.post("/api/media", {
    data: readFileSync(new URL("../fixtures/tone.wav", import.meta.url)),
    headers: { "x-file-name": `${randomUUID()}.wav` },
  });
  const media: { id: string } = await uploaded.json();
  const chatId = randomUUID();
  const summary = summaryOf(chatId, media.id, "Who presents?");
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
  await page.goto(`/media/${media.id}`);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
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
  await expect(panel.getByRole("button", { name: "Stop answering", exact: true })).toBeVisible();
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
  await expect(panel.getByRole("button", { name: "Stop answering", exact: true })).toBeVisible();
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

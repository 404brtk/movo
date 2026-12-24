import { describe, expect, it } from "vitest";
import type { AiConnection, ChatMessage, ChatPart } from "../../../../src/shared/contracts/ask.ts";
import type { CorrectionStatus } from "../../../../src/shared/contracts/corrections.ts";
import i18n from "../../../../src/web/i18n.ts";
import {
  connectionLabel,
  changedRevision,
  correctionEffect,
  editEffect,
  speakerNameUndo,
  editRevision,
  isEditTool,
  mediaLink,
  modelChanges,
  revealHiddenCharacters,
  stepReceipt,
  toolLabel,
  transcriptReceipt,
} from "../../../../src/web/lib/ask-view.ts";

const id = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";

describe("mediaLink", () => {
  it("opens recordings at a moment and ignores every other link", () => {
    expect(mediaLink(`/media/${id}?startMs=754000`)).toEqual({ mediaId: id, startMs: 754000 });
    expect(mediaLink(`/media/${id}`)).toEqual({ mediaId: id, startMs: undefined });
    expect(mediaLink(`https://example.com/media/${id}`)).toBeNull();
    expect(mediaLink(`/media/${id}?startMs=-1`)).toBeNull();
    expect(mediaLink("javascript:alert(1)")).toBeNull();
    expect(mediaLink(undefined)).toBeNull();
  });
});

it("shows zero-width and bidirectional control characters", () => {
  const rightToLeftOverride = String.fromCodePoint(0x202e);
  const zeroWidthSpace = String.fromCodePoint(0x200b);
  expect(revealHiddenCharacters(`pay${rightToLeftOverride}exe.txt${zeroWidthSpace}`)).toBe(
    "pay[U+202E]exe.txt[U+200B]",
  );
  expect(revealHiddenCharacters("Zażółć 🎙")).toBe("Zażółć 🎙");
});

const message = (seq: number, modelName: string | null): ChatMessage => ({
  seq,
  role: modelName ? "assistant" : "user",
  state: "done",
  modelName,
  error: null,
  errorKind: null,
  passage: null,
  transcriptReading: null,
  parts: [],
  moments: [],
  createdAt: 1,
});

it("marks where another model starts answering", () => {
  expect(
    modelChanges([
      message(1, null),
      message(2, "Model A"),
      message(3, null),
      message(4, "Model A"),
      message(5, null),
      message(6, "qwen3:8b"),
    ]),
  ).toEqual(new Map([[6, "qwen3:8b"]]));
});

it("names connections by provider or by local server", () => {
  const base: AiConnection = {
    id,
    kind: "server",
    baseUrl: "http://127.0.0.1:11434",
    reach: "this-computer",
    keyHint: null,
    createdAt: 1,
  };
  expect(connectionLabel(base)).toBe("Ollama on this computer");
  expect(connectionLabel({ ...base, baseUrl: "http://192.168.1.20:8080", reach: "network" })).toBe(
    "llama-server on 192.168.1.20",
  );
  expect(connectionLabel({ ...base, baseUrl: "http://192.168.1.20:8000", reach: "network" })).toBe(
    "Server at 192.168.1.20:8000",
  );
  expect(connectionLabel({ ...base, kind: "openrouter", baseUrl: null, reach: null })).toBe(
    "OpenRouter",
  );
  expect(connectionLabel({ ...base, kind: "gemini", baseUrl: null, reach: null })).toBe("Gemini");
});

type ToolPart = Extract<ChatPart, { type: "tool" }>;
const named = (name: string, resultRevision = 4) => ({
  resultRevision,
  transcript: { language: "en", words: [], speakers: [{ id: 2, name }] },
});
const unnamed = { resultRevision: 4, transcript: { language: "en", words: [] } };
const label = (speaker: number) => (speaker === 1 ? "Bob" : `Speaker ${speaker}`);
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

const replace = (resultCount: number, revision: number) =>
  tool("replace_in_transcript", { revision: 4 }, { resultCount, revision });
const edit = (revision: number | null) => tool("edit_transcript", { revision: 4 }, { revision });

const correction = (change: Partial<CorrectionStatus>): CorrectionStatus => ({
  status: "running",
  attempt: "a",
  modelName: "Model",
  notes: null,
  done: 3,
  total: 13,
  error: null,
  noModel: false,
  correctedCount: null,
  resultRevision: null,
  ...change,
});

const scan = (progress: { done: number; total: number } | null) =>
  toolLabel({ toolName: "scan_transcript", input: {}, progress }, "now");

describe("answer receipts", () => {
  it("uses the current interface language for saved changes and keeps the original query", async () => {
    const previous = i18n.language;
    const changes = [1, 2, 12, 22].map((count) => replace(count, 5));
    try {
      await i18n.changeLanguage("pl");
      expect(changes.map((part) => editEffect(part, label).text)).toEqual([
        "Zmieniono 1 miejsce",
        "Zmieniono 2 miejsca",
        "Zmieniono 12 miejsc",
        "Zmieniono 22 miejsca",
      ]);
      expect(toolLabel(tool("search_library", { q: "Q&A <2026>" }), "done")).toBe(
        "Wyszukano „Q&A <2026>”",
      );
      await i18n.changeLanguage("en");
      expect(changes.map((part) => editEffect(part, label).text)).toEqual([
        "Replaced 1 place",
        "Replaced 2 places",
        "Replaced 12 places",
        "Replaced 22 places",
      ]);
    } finally {
      await i18n.changeLanguage(previous);
    }
  });

  it("follows the parts of a whole-transcript reading and names how many it took", () => {
    expect(scan(null)).toBe("Reading the whole transcript");
    expect(scan({ done: 0, total: 1 })).toBe("Reading the whole transcript");
    expect(scan({ done: 2, total: 12 })).toBe("Reading the whole transcript, part 3 of 12");
    expect(scan({ done: 12, total: 12 })).toBe("Bringing the notes together");
    expect(stepReceipt([tool("scan_transcript", {}, { resultCount: 12 })], false)).toEqual([
      "Read the whole transcript in 12 parts",
    ]);
    expect(stepReceipt([tool("scan_transcript", {}, { resultCount: 1 })], false)).toEqual([
      "Read the whole transcript",
    ]);
    expect(stepReceipt([tool("scan_transcript", {}, { state: "failed" })], false)).toEqual([]);
  });

  it("names the step in progress and the finished steps", () => {
    const titles = new Map([[id, "Weekly sync"]]);
    expect(toolLabel({ toolName: "read_transcript", input: { mediaId: id } }, "now")).toBe(
      "Reading the transcript",
    );
    expect(toolLabel({ toolName: "read_transcript", input: { mediaId: id } }, "now", titles)).toBe(
      "Reading Weekly sync",
    );
    expect(toolLabel({ toolName: "search_library", input: { q: " budget " } }, "done")).toBe(
      "Searched for “budget”",
    );
    expect(
      stepReceipt(
        [
          tool("search_library", { q: "budget" }),
          tool("read_transcript", { mediaId: id }),
          tool("read_transcript", { mediaId: id, fromMs: 60000 }),
          { type: "text", text: "Answer" },
        ],
        false,
      ),
    ).toEqual(["Searched for “budget”", "Read the transcript"]);
    expect(
      stepReceipt(
        [
          tool("search_library", { q: "budget" }),
          tool("read_transcript", { mediaId: id }),
          tool("read_transcript", { mediaId: "other" }),
        ],
        true,
      ),
    ).toEqual(["Searched the library · read 2"]);
    expect(
      stepReceipt([tool("get_recording", {}), tool("list_transcript_changes", {})], true),
    ).toEqual([]);
    expect(stepReceipt([tool("read_transcript", {}, { state: "running" })], false)).toEqual([]);
  });

  it("notes only an answer whose transcript didn't fit, once it has text", () => {
    const parts: ChatMessage = {
      ...message(2, "Model A"),
      transcriptReading: "parts",
      parts: [{ type: "text", text: "An answer." }],
    };
    expect(transcriptReceipt(parts)).toBe("The whole transcript didn't fit in Model A's context");
    expect(transcriptReceipt({ ...parts, transcriptReading: "whole" })).toBeNull();
    expect(transcriptReceipt({ ...parts, transcriptReading: null })).toBeNull();
    expect(transcriptReceipt({ ...parts, state: "stopped", parts: [] })).toBeNull();
    expect(transcriptReceipt({ ...parts, state: "answering", parts: [] }, "Live text")).toBe(
      "The whole transcript didn't fit in Model A's context",
    );
  });

  it("shows a change that changed something and only notes one that didn't", () => {
    expect(
      [replace(3, 5), replace(1, 5), replace(0, 4)].map((part) => editEffect(part, label)),
    ).toEqual([
      { tone: "done", text: "Replaced 3 places" },
      { tone: "done", text: "Replaced 1 place" },
      { tone: "note", text: "Nothing matched, so nothing changed" },
    ]);
    expect([edit(5), edit(4), edit(null)].map((part) => editEffect(part, label))).toEqual([
      { tone: "done", text: "Changed a passage" },
      { tone: "note", text: "Nothing changed" },
      { tone: "note", text: "Nothing changed" },
    ]);
    expect([edit(5), edit(4)].map(changedRevision)).toEqual([5, null]);
    expect(changedRevision({ ...edit(5), state: "running" })).toBeNull();
    expect(editEffect({ ...edit(null), state: "running" }, label)).toEqual({
      tone: "working",
      text: "Changing the transcript…",
    });
    expect(editEffect({ ...edit(null), state: "failed" }, label)).toEqual({
      tone: "problem",
      text: "The change couldn't be made",
    });
  });

  it("follows the correction its tool started to the end and notes what changed nothing", () => {
    const started = tool("correct_transcript", {}, { attempt: "a" });
    expect(isEditTool(started)).toBe(true);
    expect(
      [
        correction({ status: "queued", done: 0, total: 0 }),
        correction({ done: 0 }),
        correction({}),
        correction({ done: 13 }),
        correction({ status: "completed", correctedCount: 2, resultRevision: 5 }),
        correction({ status: "completed", correctedCount: 0 }),
        correction({ status: "failed", error: "The model provider is busy." }),
        correction({ status: "cancelled" }),
        null,
        undefined,
      ].map((status) => correctionEffect(started, status)),
    ).toEqual([
      { tone: "working", text: "Waiting to correct the transcript…" },
      { tone: "working", text: "Correcting the transcript…", detail: "Checking 13 passages" },
      { tone: "working", text: "Correcting the transcript…", detail: "3 of 13 passages checked" },
      { tone: "working", text: "Saving the corrections…" },
      { tone: "done", text: "Corrected 2 places", detail: "By Model" },
      { tone: "note", text: "Model found nothing to correct" },
      {
        tone: "problem",
        text: "Couldn't correct the transcript. The model provider is busy.",
      },
      { tone: "note", text: "Correct with AI stopped before it changed anything" },
      { tone: "note", text: "Correct with AI ran on an earlier transcript" },
      null,
    ]);
    expect(correctionEffect({ ...started, state: "running" }, undefined)).toEqual({
      tone: "working",
      text: "Starting Correct with AI…",
    });
    expect(correctionEffect({ ...started, state: "failed" }, undefined)).toEqual({
      tone: "problem",
      text: "Couldn't start Correct with AI",
    });
  });

  it("treats speaker tools as changes and names the speakers they changed", () => {
    const assign = tool(
      "assign_speaker",
      { revision: 4, firstWord: 1, wordCount: 2, speaker: 3 },
      { revision: 5 },
    );
    const merge = tool("merge_speakers", { revision: 4, speaker: 2, into: 1 }, { revision: 5 });
    const rename = tool("rename_speaker", { speaker: 2, name: " Ann " });
    expect([assign, merge, rename].every(isEditTool)).toBe(true);
    expect([assign, merge, rename].map((part) => editEffect(part, label).text)).toEqual([
      "Changed the speaker to Speaker 3",
      "Merged Speaker 2 into Bob",
      "Named Speaker 2 “Ann”",
    ]);
    expect(editEffect(tool("rename_speaker", { speaker: 2, name: "" }), label).text).toBe(
      "Removed the name (Speaker 2)",
    );
    expect([assign, merge, rename].map(editRevision)).toEqual([4, 4, null]);
    expect(stepReceipt([assign, merge, rename], false)).toEqual([]);
  });

  it("undoes a speaker name back to the previous one while it is still the speaker's name", () => {
    const rename = tool(
      "rename_speaker",
      { speaker: 2, name: " Ann " },
      { previousName: "Anna", resultRevision: 4 },
    );
    expect(speakerNameUndo(rename, named("Ann"))).toEqual({
      speaker: 2,
      name: "Anna",
      expectedName: "Ann",
      expectedResultRevision: 4,
    });
    expect(speakerNameUndo(rename, named("Hanna"))).toBeNull();
    expect(speakerNameUndo(rename, named("Ann", 9))).toBeNull();
    expect(speakerNameUndo({ ...rename, state: "failed" }, named("Ann"))).toBeNull();
    const first = tool(
      "rename_speaker",
      { speaker: 2, name: "Ann" },
      { previousName: null, resultRevision: 4 },
    );
    expect(speakerNameUndo(first, named("Ann"))).toEqual({
      speaker: 2,
      name: "",
      expectedName: "Ann",
      expectedResultRevision: 4,
    });
    const cleared = tool(
      "rename_speaker",
      { speaker: 2, name: "" },
      { previousName: "Ann", resultRevision: 4 },
    );
    expect(speakerNameUndo(cleared, unnamed)).toEqual({
      speaker: 2,
      name: "Ann",
      expectedName: "",
      expectedResultRevision: 4,
    });
    expect(speakerNameUndo(cleared, { ...unnamed, resultRevision: 9 })).toBeNull();
    expect(
      speakerNameUndo(
        tool("rename_speaker", { speaker: 2, name: "" }, { previousName: "Ann" }),
        unnamed,
      ),
    ).toBeNull();
    expect(
      speakerNameUndo(
        tool("rename_speaker", { speaker: 2, name: "" }, { previousName: null, resultRevision: 4 }),
        unnamed,
      ),
    ).toBeNull();
    expect(
      speakerNameUndo(tool("rename_speaker", { speaker: 2, name: "Ann" }), named("Ann")),
    ).toBeNull();
  });
});

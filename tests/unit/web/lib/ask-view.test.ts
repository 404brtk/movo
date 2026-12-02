import { describe, expect, it } from "vitest";
import type { AiConnection, ChatMessage, ChatPart } from "../../../../src/shared/contracts/ask.ts";
import type { CorrectionStatus } from "../../../../src/shared/contracts/corrections.ts";
import {
  connectionLabel,
  changedRevision,
  correctionReceipt,
  editReceipt,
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
});

type ToolPart = Extract<ChatPart, { type: "tool" }>;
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

const correction = (change: Partial<CorrectionStatus>): CorrectionStatus => ({
  status: "running",
  attempt: "a",
  modelName: "Model",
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

  it("describes the model's transcript context when there is answer text", () => {
    const whole: ChatMessage = {
      ...message(2, "Model A"),
      transcriptReading: "whole",
      parts: [{ type: "text", text: "An answer." }],
    };
    expect(transcriptReceipt(whole)).toBe("Read the whole transcript");
    expect(transcriptReceipt({ ...whole, transcriptReading: "parts" })).toBe(
      "The whole transcript didn't fit in Model A's context",
    );
    expect(transcriptReceipt({ ...whole, transcriptReading: null })).toBeNull();
    expect(transcriptReceipt({ ...whole, state: "stopped", parts: [] })).toBeNull();
    expect(transcriptReceipt({ ...whole, state: "answering", parts: [] }, "Live text")).toBe(
      "Read the whole transcript",
    );
  });

  it("describes what a change did once it applied", () => {
    expect(editReceipt(tool("replace_in_transcript", {}, { resultCount: 3 }))).toBe(
      "Replaced 3 places",
    );
    expect(editReceipt(tool("replace_in_transcript", {}, { resultCount: 1 }))).toBe(
      "Replaced 1 place",
    );
    expect(editReceipt(tool("replace_in_transcript", {}, { resultCount: 0 }))).toBe(
      "Nothing matched, so nothing changed",
    );
    const edit = (revision: number | null) =>
      tool("edit_transcript", { revision: 4 }, { revision });
    expect([edit(5), edit(4), edit(null)].map((part) => editReceipt(part))).toEqual([
      "Changed a passage",
      "Nothing changed",
      "Nothing changed",
    ]);
    expect([edit(5), edit(4)].map(changedRevision)).toEqual([5, null]);
    expect(changedRevision({ ...edit(5), state: "running" })).toBeNull();
    expect(editReceipt({ ...edit(null), state: "running" })).toBe("Changing the transcript…");
  });

  it("follows the correction the tool started and nothing that came after it", () => {
    const started = tool("correct_transcript", {}, { attempt: "a" });
    expect(isEditTool(started)).toBe(true);
    expect(
      [
        correction({ status: "queued", done: 0, total: 0 }),
        correction({}),
        correction({ done: 13 }),
        correction({ status: "completed", correctedCount: 2, resultRevision: 5 }),
        correction({ status: "completed", correctedCount: 0 }),
        correction({ status: "failed", error: "No key." }),
        correction({ status: "cancelled" }),
        correction({ status: "completed", attempt: "b", correctedCount: 1 }),
        null,
      ].map((status) => correctionReceipt(started, status)),
    ).toEqual([
      { marker: "working", text: "Waiting to correct the transcript…" },
      { marker: "working", text: "Correcting the transcript…", detail: "3 of 13 passages checked" },
      { marker: "working", text: "Saving the corrections…" },
      { marker: "done", text: "Corrected 2 places" },
      { marker: "done", text: "No corrections needed" },
      { marker: "failed", text: "Couldn't correct the transcript", detail: "No key." },
      { marker: "stopped", text: "Correction stopped", detail: "3 of 13 passages checked" },
      { marker: "done", text: "Started Correct with AI" },
      { marker: "done", text: "Started Correct with AI" },
    ]);
    expect(correctionReceipt({ ...started, state: "failed" }, null)).toEqual({
      marker: "failed",
      text: "Couldn't start Correct with AI",
    });
  });

  it("treats speaker tools as changes and names the speakers they changed", () => {
    const assign = tool("assign_speaker", { revision: 4, firstWord: 1, wordCount: 2, speaker: 3 });
    const merge = tool("merge_speakers", { revision: 4, speaker: 2, into: 1 });
    const rename = tool("rename_speaker", { speaker: 2, name: " Ann " });
    expect([assign, merge, rename].every(isEditTool)).toBe(true);
    expect([assign, merge, rename].map((part) => editReceipt(part, label))).toEqual([
      "Changed the speaker to Speaker 3",
      "Merged Speaker 2 into Bob",
      "Named Speaker 2 “Ann”",
    ]);
    expect(editReceipt(tool("rename_speaker", { speaker: 2, name: "" }))).toBe(
      "Removed the name of Speaker 2",
    );
    expect([assign, merge, rename].map(editRevision)).toEqual([4, 4, null]);
    expect(stepReceipt([assign, merge, rename], false)).toEqual([]);
  });
});

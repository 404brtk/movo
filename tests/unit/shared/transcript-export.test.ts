import { describe, expect, it } from "vitest";
import type { Transcript } from "../../../src/shared/contracts/transcriptions.ts";
import { exportTranscript, transcriptText } from "../../../src/shared/transcript-export.ts";

const transcript: Transcript = {
  language: "pl",
  words: [
    { startMs: 125, endMs: 59999, text: "Zażółć." },
    { startMs: 3600001, endMs: 3601000, text: "Second" },
    { startMs: 3601000, endMs: 3602345, text: "passage." },
  ],
};

describe("transcript export", () => {
  it("uses the same plain text for copying and TXT, one passage per line with literal markup", () => {
    const value: Transcript = {
      language: null,
      words: [
        { startMs: 0, endMs: 300, text: "A" },
        { startMs: 300, endMs: 600, text: "&" },
        { startMs: 600, endMs: 1000, text: "<b>B</b>." },
        { startMs: 1000, endMs: 2000, text: "Zażółć." },
      ],
    };
    const expected = "A & <b>B</b>.\nZażółć.";
    expect(transcriptText(value)).toBe(expected);
    expect(exportTranscript(value, "txt")).toBe(expected);
  });

  it("writes numbered SRT cues with millisecond precision and hour boundaries", () => {
    expect(exportTranscript(transcript, "srt")).toBe(
      "1\n00:00:00,125 --> 00:00:59,999\nZażółć.\n\n" +
        "2\n01:00:00,001 --> 01:00:02,345\nSecond passage.\n\n",
    );
  });

  it("writes a WebVTT header and dot-separated milliseconds", () => {
    expect(exportTranscript(transcript, "vtt")).toBe(
      "WEBVTT\n\n" +
        "1\n00:00:00.125 --> 00:00:59.999\nZażółć.\n\n" +
        "2\n01:00:00.001 --> 01:00:02.345\nSecond passage.\n\n",
    );
  });

  it.each(["srt", "vtt"] as const)("escapes subtitle markup in %s", (format) => {
    const value: Transcript = {
      language: null,
      words: [
        { startMs: 0, endMs: 200, text: "A" },
        { startMs: 200, endMs: 400, text: "&" },
        { startMs: 400, endMs: 600, text: "<b>B</b>" },
        { startMs: 600, endMs: 800, text: "-->" },
        { startMs: 800, endMs: 1000, text: "C." },
      ],
    };
    expect(exportTranscript(value, format)).toContain("A &amp; &lt;b&gt;B&lt;/b&gt; --&gt; C.\n\n");
  });

  it("keeps long durations, overlaps and zero-duration passage text", () => {
    const value: Transcript = {
      language: null,
      words: [
        { startMs: 90000000, endMs: 90002000, text: "First." },
        { startMs: 90001000, endMs: 90001000, text: "Second." },
      ],
    };
    expect(exportTranscript(value, "vtt")).toBe(
      "WEBVTT\n\n1\n25:00:00.000 --> 25:00:02.000\nFirst.\n\n" +
        "2\n25:00:01.000 --> 25:00:01.001\nSecond.\n\n",
    );
  });

  it("exports an empty result without inventing cues or text", () => {
    const empty: Transcript = { language: null, words: [] };
    expect(transcriptText(empty)).toBe("");
    expect(exportTranscript(empty, "txt")).toBe("");
    expect(exportTranscript(empty, "srt")).toBe("");
    expect(exportTranscript(empty, "vtt")).toBe("WEBVTT\n\n");
  });
});

describe("speaker labels", () => {
  const conversation: Transcript = {
    language: "en",
    words: [
      { startMs: 0, endMs: 500, text: "Hello.", speaker: 1 },
      { startMs: 600, endMs: 1000, text: "Again.", speaker: 1 },
      { startMs: 1200, endMs: 1500, text: "<Hi>.", speaker: 2 },
    ],
    speakers: [{ id: 2, name: "Ann & Co" }],
  };

  it("labels unnamed speakers in the requested language and keeps given names", () => {
    const options = { speakers: "turn", timestamps: false, labels: "pl" } as const;
    expect(transcriptText(conversation, options)).toBe(
      "Mówca 1: Hello.\nAgain.\n\nAnn & Co: <Hi>.",
    );
    expect(exportTranscript(conversation, "srt", options)).toContain("Mówca 1: Hello.");
    expect(exportTranscript(conversation, "vtt", options)).toContain("<v Mówca 1>");
  });

  it("names the person who made the recording and the others in every format", () => {
    const options = { speakers: "turn", timestamps: false, labels: "pl" } as const;
    const { speakers: _names, ...unnamed } = conversation;
    const call = { ...unnamed, self: 1, others: 2 };
    expect(transcriptText(call)).toBe("You: Hello.\nAgain.\n\nOthers: <Hi>.");
    expect(transcriptText(call, options)).toBe("Ty: Hello.\nAgain.\n\nRozmówcy: <Hi>.");
    expect(exportTranscript(call, "srt", options)).toContain("Rozmówcy: &lt;Hi&gt;.");
    expect(exportTranscript(call, "vtt", options)).toContain("<v Ty>Again.");
  });

  it("names each turn once in plain text and separates turns with a blank line", () => {
    expect(transcriptText(conversation)).toBe("Speaker 1: Hello.\nAgain.\n\nAnn & Co: <Hi>.");
  });

  it("keeps only the chosen speakers' passages with their names", () => {
    expect(transcriptText(conversation, undefined, [2])).toBe("Ann & Co: <Hi>.");
    expect(transcriptText(conversation, undefined, [1, 2])).toBe(transcriptText(conversation));
  });

  it("names a turn in its first SRT cue and every WebVTT cue as an escaped voice", () => {
    expect(exportTranscript(conversation, "srt")).toBe(
      "1\n00:00:00,000 --> 00:00:00,500\nSpeaker 1: Hello.\n\n" +
        "2\n00:00:00,600 --> 00:00:01,000\nAgain.\n\n" +
        "3\n00:00:01,200 --> 00:00:01,500\nAnn &amp; Co: &lt;Hi&gt;.\n\n",
    );
    expect(exportTranscript(conversation, "vtt")).toBe(
      "WEBVTT\n\n1\n00:00:00.000 --> 00:00:00.500\n<v Speaker 1>Hello.\n\n" +
        "2\n00:00:00.600 --> 00:00:01.000\n<v Speaker 1>Again.\n\n" +
        "3\n00:00:01.200 --> 00:00:01.500\n<v Ann &amp; Co>&lt;Hi&gt;.\n\n",
    );
  });

  it("leaves speaker names out of every format when they are turned off", () => {
    const withoutSpeakers = { speakers: "off", timestamps: false } as const;
    expect(transcriptText(conversation, withoutSpeakers)).toBe("Hello.\nAgain.\n<Hi>.");
    expect(exportTranscript(conversation, "srt", withoutSpeakers)).toContain(
      "3\n00:00:01,200 --> 00:00:01,500\n&lt;Hi&gt;.\n\n",
    );
    expect(exportTranscript(conversation, "vtt", withoutSpeakers)).not.toContain("<v ");
  });

  it("names the speaker on every plain text line and SRT cue while keeping turns apart", () => {
    const everyLine = { speakers: "line", timestamps: false } as const;
    expect(transcriptText(conversation, everyLine)).toBe(
      "Speaker 1: Hello.\nSpeaker 1: Again.\n\nAnn & Co: <Hi>.",
    );
    expect(exportTranscript(conversation, "srt", everyLine)).toContain(
      "2\n00:00:00,600 --> 00:00:01,000\nSpeaker 1: Again.\n\n",
    );
    expect(exportTranscript(conversation, "vtt", everyLine)).toBe(
      exportTranscript(conversation, "vtt"),
    );
  });

  it("starts each plain text passage with its time, before the speaker name of a new turn", () => {
    const timed: Transcript = {
      ...conversation,
      words: [
        ...conversation.words,
        { startMs: 3725999, endMs: 3727000, text: "Late.", speaker: 2 },
      ],
    };
    expect(transcriptText(timed, { speakers: "turn", timestamps: true })).toBe(
      "[00:00:00] Speaker 1: Hello.\n[00:00:00] Again.\n\n[00:00:01] Ann & Co: <Hi>.\n[01:02:05] Late.",
    );
    expect(transcriptText(timed, { speakers: "line", timestamps: true })).toBe(
      "[00:00:00] Speaker 1: Hello.\n[00:00:00] Speaker 1: Again.\n\n[00:00:01] Ann & Co: <Hi>.\n[01:02:05] Ann & Co: Late.",
    );
    expect(transcriptText(timed, { speakers: "off", timestamps: true })).toBe(
      "[00:00:00] Hello.\n[00:00:00] Again.\n[00:00:01] <Hi>.\n[01:02:05] Late.",
    );
    expect(exportTranscript(timed, "srt", { speakers: "turn", timestamps: false })).toBe(
      exportTranscript(timed, "srt", { speakers: "turn", timestamps: true }),
    );
  });

  it("leaves a passage without a speaker unnamed and names the turn that follows it", () => {
    const interrupted: Transcript = {
      ...conversation,
      words: [
        { startMs: 0, endMs: 500, text: "Hello.", speaker: 1 },
        { startMs: 600, endMs: 1000, text: "Noise." },
        { startMs: 1200, endMs: 1500, text: "Hi.", speaker: 2 },
      ],
    };
    const named = "Speaker 1: Hello.\nNoise.\n\nAnn & Co: Hi.";
    expect(transcriptText(interrupted, { speakers: "turn", timestamps: false })).toBe(named);
    expect(transcriptText(interrupted, { speakers: "line", timestamps: false })).toBe(named);
    expect(transcriptText(interrupted, { speakers: "off", timestamps: false })).toBe(
      "Hello.\nNoise.\nHi.",
    );
    expect(exportTranscript(interrupted, "srt", { speakers: "line", timestamps: false })).toContain(
      "2\n00:00:00,600 --> 00:00:01,000\nNoise.\n\n",
    );
  });

  it("leaves a single unnamed speaker unlabeled but labels a named one", () => {
    const alone: Transcript = {
      language: null,
      words: [{ startMs: 0, endMs: 500, text: "Solo.", speaker: 1 }],
    };
    expect(transcriptText(alone)).toBe("Solo.");
    expect(transcriptText({ ...alone, speakers: [{ id: 1, name: "Ann" }] })).toBe("Ann: Solo.");
  });
});

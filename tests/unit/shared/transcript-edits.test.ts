import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  PassageEdit,
  Transcript,
  type TranscriptPatch,
  type TranscriptWord,
} from "../../../src/shared/contracts/transcriptions.ts";
import {
  applyPatch,
  assignSpeaker,
  diffWords,
  isCorrection,
  editWords,
  findWords,
  invertPatch,
  mergeSpeaker,
  replaceWords,
} from "../../../src/shared/transcript-edits.ts";
import { timedWords } from "../../helpers/timed-words.ts";

const spoken = (speaker: number, words: TranscriptWord[]) =>
  words.map((word) => ({ ...word, speaker }));
const texts = (words: readonly TranscriptWord[]) => words.map((word) => word.text).join(" ");

const checkedRoundTrip = (words: readonly TranscriptWord[], patch: TranscriptPatch) => {
  const changed = applyPatch(words, patch);
  Schema.decodeUnknownSync(Transcript)({ language: null, words: changed });
  expect(applyPatch(changed, invertPatch(patch))).toEqual(words);
  return changed;
};

describe("passage edits", () => {
  const words = timedWords(1000, 2000, "We deploy to kuber netes daily.");

  it("keeps every timestamp when the number of words stays the same", () => {
    const patch = editWords(words, 0, 6, "We deploy to Kuber Netes daily.");
    expect(patch).toEqual([
      {
        firstWord: 3,
        removed: words.slice(3, 5),
        inserted: [
          { ...words[3], text: "Kuber" },
          { ...words[4], text: "Netes" },
        ],
      },
    ]);
  });

  it("retimes only the changed words within their original span", () => {
    const changed = checkedRoundTrip(
      words,
      editWords(words, 0, 6, "We deploy to Kubernetes daily."),
    );
    expect(texts(changed)).toBe("We deploy to Kubernetes daily.");
    expect(changed.slice(0, 3)).toEqual(words.slice(0, 3));
    expect(changed[3]).toEqual({
      startMs: words[3]?.startMs,
      endMs: words[4]?.endMs,
      text: "Kubernetes",
    });
    expect(changed[4]).toEqual(words[5]);
  });

  it("splits a word's span by character length", () => {
    const changed = checkedRoundTrip(
      words,
      editWords(words, 0, 6, "We deploy to Kubernetes clusters daily."),
    );
    const [kubernetes, clusters] = [changed[3], changed[4]];
    expect(kubernetes?.startMs).toBe(words[3]?.startMs);
    expect(clusters?.endMs).toBe(words[4]?.endMs);
    expect(kubernetes?.endMs).toBe(clusters?.startMs);
    expect(clusters?.startMs).toBeGreaterThan(kubernetes?.startMs ?? 0);
  });

  it("removes words when their text is deleted", () => {
    const changed = checkedRoundTrip(words, editWords(words, 0, 6, "We deploy daily."));
    expect(texts(changed)).toBe("We deploy daily.");
  });

  it("removes a whole passage", () => {
    expect(checkedRoundTrip(words, editWords(words, 0, 6, "   "))).toEqual([]);
  });

  it("inserts words between neighbours without moving them", () => {
    const changed = checkedRoundTrip(
      words,
      editWords(words, 0, 6, "We often deploy to kuber netes daily."),
    );
    expect(changed[1]).toEqual({
      startMs: words[0]?.endMs,
      endMs: words[1]?.startMs,
      text: "often",
    });
  });

  it("changes only the edited words of a long range and keeps every other timestamp", () => {
    const passages = timedWords(
      0,
      9000,
      "The Avatar returned. They met the Avatar at kuber netes today. Avatar!",
    );
    const patch = editWords(
      passages,
      0,
      passages.length,
      "The sravatar returned. They met the sravatar at Kubernetes today. sravatar!",
    );
    expect(patch.map(({ firstWord, removed }) => [firstWord, removed.length])).toEqual([
      [1, 1],
      [6, 1],
      [8, 2],
      [11, 1],
    ]);
    const changed = checkedRoundTrip(passages, patch);
    expect([0, 2, 3, 4, 5, 7, 9].map((index) => changed[index])).toEqual(
      [0, 2, 3, 4, 5, 7, 10].map((index) => passages[index]),
    );
  });

  it("returns no change for identical text", () => {
    expect(editWords(words, 0, 6, " We  deploy to\nkuber netes daily. ")).toEqual([]);
  });

  it("keeps words ordered when a removed word overlaps the next one", () => {
    const overlapping: TranscriptWord[] = [
      { startMs: 0, endMs: 900, text: "one" },
      { startMs: 100, endMs: 200, text: "two" },
    ];
    const changed = checkedRoundTrip(overlapping, editWords(overlapping, 0, 1, "a b c"));
    expect(changed.map((word) => word.startMs)).toEqual([0, 100, 100, 100]);
  });

  it("rejects words longer than a transcript allows", () => {
    const decode = Schema.decodeUnknownSync(PassageEdit);
    expect(() =>
      decode({ revision: 0, firstWord: 0, wordCount: 1, text: `ok ${"x".repeat(1025)}` }),
    ).toThrow(/1024 characters/u);
    expect(
      decode({ revision: 0, firstWord: 0, wordCount: 1, text: "x".repeat(1024) }).text,
    ).toHaveLength(1024);
  });
});

describe("find and replace", () => {
  const words = timedWords(0, 6000, "“Kubernetis, I said, uses kuber netes. KUBERNETIS!”");

  it("matches whole words regardless of case and keeps surrounding punctuation", () => {
    const changed = checkedRoundTrip(words, replaceWords(words, "kubernetis", "Kubernetes"));
    expect(texts(changed)).toBe("“Kubernetes, I said, uses kuber netes. Kubernetes!”");
  });

  it("matches phrases spanning several words", () => {
    const patch = replaceWords(words, "Kuber Netes", "Kubernetes");
    expect(patch).toHaveLength(1);
    expect(texts(checkedRoundTrip(words, patch))).toContain("uses Kubernetes. KUBERNETIS!”");
  });

  it("does not match parts of words or ignore diacritics", () => {
    expect(replaceWords(words, "kube", "x")).toEqual([]);
    const polish = timedWords(0, 1000, "żółw zolw");
    expect(texts(applyPatch(polish, replaceWords(polish, "zolw", "kot")))).toBe("żółw kot");
  });

  it("skips matches that already read like the replacement while still finding them", () => {
    const patch = replaceWords(words, "kubernetis", "KUBERNETIS");
    expect(patch).toHaveLength(1);
    expect(patch[0]?.firstWord).toBe(0);
    expect(findWords(words, "KUBERNETIS")).toEqual([
      { firstWord: 0, wordCount: 1 },
      { firstWord: 6, wordCount: 1 },
    ]);
  });

  it("does not repeat punctuation the replacement already has", () => {
    const dotted = timedWords(0, 3000, "(.NET) .NET, C.P.A. net");
    const patch = replaceWords(dotted, "net", ".NET");
    expect(patch.map((change) => change.firstWord)).toEqual([3]);
    expect(texts(checkedRoundTrip(dotted, patch))).toBe("(.NET) .NET, C.P.A. .NET");
    expect(replaceWords(dotted, "c.p.a", "C.P.A.")).toEqual([]);
  });

  it("deletes matches when the replacement is empty", () => {
    const filler = timedWords(0, 3000, "so um we um ship");
    expect(texts(checkedRoundTrip(filler, replaceWords(filler, "um", "")))).toBe("so we ship");
  });

  it("does not rescan inserted text", () => {
    const patch = replaceWords(timedWords(0, 1000, "go go"), "go", "go go");
    expect(patch).toHaveLength(2);
  });
});

describe("patches", () => {
  const words = timedWords(0, 4000, "one two three four");

  it("rejects a patch made for a different transcript", () => {
    const patch = editWords(words, 1, 1, "TWO");
    expect(() => applyPatch(applyPatch(words, patch), patch)).toThrow(/does not match/u);
    expect(() => applyPatch(words.slice(0, 1), patch)).toThrow(/does not match/u);
  });

  it("undoes several changes with shifting positions", () => {
    const patch = [...editWords(words, 0, 1, "zero one"), ...editWords(words, 2, 2, "")];
    expect(texts(checkedRoundTrip(words, patch))).toBe("zero one two");
  });
});

describe("net differences", () => {
  const words = [
    ...timedWords(0, 1000, "We deploy kubernetis daily."),
    ...timedWords(1000, 2000, "It keeps running."),
    ...timedWords(2000, 3000, "Kubernetis scales well."),
  ];

  it("finds no difference between equal transcripts", () => {
    expect(diffWords(words, [...words])).toEqual([]);
  });

  it("finds only the changed words", () => {
    const changed = applyPatch(words, replaceWords(words, "kubernetis", "Kubernetes"));
    expect(diffWords(words, changed)).toEqual(replaceWords(words, "kubernetis", "Kubernetes"));
  });

  it("turns any version into any other", () => {
    const versions = [
      words,
      applyPatch(words, editWords(words, 0, 4, "We now deploy Kubernetes clusters daily.")),
      applyPatch(words, editWords(words, 4, 3, "")),
      applyPatch(words, editWords(words, 7, 3, "It scales well, really well.")),
      [],
    ];
    for (const before of versions)
      for (const after of versions)
        expect(checkedRoundTrip(before, diffWords(before, after))).toEqual(after);
  });

  it("stays as small as the edit when restoring back and forth", () => {
    const edited = applyPatch(words, editWords(words, 4, 3, "It keeps working."));
    expect(diffWords(edited, words)).toEqual([
      { firstWord: 6, removed: [edited[6]], inserted: [words[6]] },
    ]);
  });

  it("leaves out what someone else said at the same time", () => {
    const overlapping = [
      ...spoken(2, timedWords(0, 1200, "We should go.")),
      ...spoken(1, timedWords(300, 1000, "Yes, sure.")),
      ...spoken(2, timedWords(1900, 2300, "Now.")),
    ];
    const edited = applyPatch(overlapping, editWords(overlapping, 0, 3, "We should go now."));
    expect(diffWords(edited, overlapping)).toEqual([
      { firstWord: 2, removed: edited.slice(2, 4), inserted: [overlapping[2]] },
    ]);
  });
});

const speakersOf = (value: readonly TranscriptWord[]) => value.map((word) => word.speaker);

describe("speakers", () => {
  const words = [
    ...spoken(1, timedWords(0, 1000, "Good morning.")),
    ...spoken(2, timedWords(1000, 2000, "Hi there, welcome.")),
    ...spoken(1, timedWords(2000, 3000, "Thanks.")),
  ];

  it("keeps the speaker of edited words and gives new words the speaker of their passage", () => {
    expect(
      speakersOf(checkedRoundTrip(words, editWords(words, 2, 3, "Hello and welcome."))),
    ).toEqual([1, 1, 2, 2, 2, 1]);
    expect(
      speakersOf(checkedRoundTrip(words, editWords(words, 2, 3, "Hi there friend, welcome."))),
    ).toEqual([1, 1, 2, 2, 2, 2, 1]);
    expect(speakersOf(checkedRoundTrip(words, replaceWords(words, "thanks", "Thank you")))).toEqual(
      [1, 1, 2, 2, 2, 1, 1],
    );
  });

  it("finds and replaces only the words of the chosen speakers when asked", () => {
    const thanks = [
      ...spoken(1, timedWords(0, 1000, "Thanks, Anna.")),
      ...spoken(2, timedWords(1000, 2000, "Thanks a lot")),
      ...spoken(1, timedWords(2000, 2500, "a lot.")),
      ...spoken(3, timedWords(2500, 3000, "Thanks!")),
    ];
    expect(findWords(thanks, "thanks", [2])).toEqual([{ firstWord: 2, wordCount: 1 }]);
    expect(findWords(thanks, "thanks", [2, 3])).toEqual([
      { firstWord: 2, wordCount: 1 },
      { firstWord: 7, wordCount: 1 },
    ]);
    expect(findWords(thanks, "a lot", [1])).toEqual([{ firstWord: 5, wordCount: 2 }]);
    expect(findWords(thanks, "lot a", [2])).toEqual([]);
    expect(findWords(thanks, "thanks", [4])).toEqual([]);
    expect(findWords(thanks, "lot a", [1, 2])).toEqual([]);
    expect(texts(checkedRoundTrip(thanks, replaceWords(thanks, "thanks", "Cheers", [1, 3])))).toBe(
      "Cheers, Anna. Thanks a lot a lot. Cheers!",
    );
  });

  it("never matches a phrase that runs from one speaker into another", () => {
    expect(findWords(words, "morning hi")).toEqual([]);
    expect(replaceWords(words, "morning hi", "Hello")).toEqual([]);
    expect(findWords(words, "good morning")).toEqual([{ firstWord: 0, wordCount: 2 }]);
  });

  it("gives words added inside an edit spanning several speakers the speaker they follow", () => {
    expect(
      speakersOf(
        checkedRoundTrip(
          words,
          editWords(words, 0, 6, "Good morning. Hi there, friend, welcome. Thanks."),
        ),
      ),
    ).toEqual([1, 1, 2, 2, 2, 2, 1]);
  });

  it("gives words added at the start of a passage the passage's speaker", () => {
    expect(
      speakersOf(checkedRoundTrip(words, editWords(words, 2, 3, "Well Hi there, welcome."))),
    ).toEqual([1, 1, 2, 2, 2, 2, 1]);
  });

  it("keeps the times of a passage that another speaker talks over", () => {
    const overlapping = [
      ...spoken(1, timedWords(0, 3000, "We should go.")),
      ...spoken(2, timedWords(500, 900, "Yes.")),
    ];
    const times = (text: string) =>
      checkedRoundTrip(overlapping, editWords(overlapping, 0, 3, text)).map((word) => [
        word.startMs,
        word.endMs,
      ]);
    expect(times("We should leave today.")).toEqual([
      [0, 1000],
      [1000, 2000],
      [2000, 2455],
      [2455, 3000],
      [500, 900],
    ]);
    expect(times("We should go. Now.").slice(3)).toEqual([
      [3000, 3000],
      [500, 900],
    ]);
  });

  it("gives words added without a passage the speaker of the preceding word", () => {
    const inserted = applyPatch(words, editWords(words, 5, 0, "Bye."));
    expect(inserted[5]).toMatchObject({ text: "Bye.", speaker: 2 });
  });

  it("assigns a range only where its speaker differs and can be undone", () => {
    const patch = assignSpeaker(words, 1, 3, 2);
    expect(patch).toEqual([
      { firstWord: 1, removed: [words[1]], inserted: [{ ...words[1], speaker: 2 }] },
    ]);
    expect(speakersOf(checkedRoundTrip(words, patch))).toEqual([1, 2, 2, 2, 2, 1]);
    expect(assignSpeaker(words, 2, 3, 2)).toEqual([]);
    expect(speakersOf(checkedRoundTrip(words, assignSpeaker(words, 4, 99, 3)))).toEqual([
      1, 1, 2, 2, 3, 3,
    ]);
  });

  it("merges every word of a speaker into another in separate runs", () => {
    const patch = mergeSpeaker(words, 1, 2);
    expect(patch.map(({ firstWord, removed }) => [firstWord, removed.length])).toEqual([
      [0, 2],
      [5, 1],
    ]);
    expect(speakersOf(checkedRoundTrip(words, patch))).toEqual([2, 2, 2, 2, 2, 2]);
  });

  it("treats a changed speaker as a difference that a restore reverts", () => {
    const changed = applyPatch(words, assignSpeaker(words, 0, 2, 2));
    expect(diffWords(words, changed)).toEqual(assignSpeaker(words, 0, 2, 2));
    expect(applyPatch(changed, diffWords(changed, words))).toEqual(words);
  });
});

it("tells a correction of misheard words from a rewrite", () => {
  expect(isCorrection("We use kubernetis daily.", "We use Kubernetes daily.")).toBe(true);
  expect(isCorrection("Yes.", "Yeah.")).toBe(true);
  expect(isCorrection("Then Anna leaves.", "Something else was said here instead.")).toBe(false);
  expect(isCorrection("Then Anna leaves.", "")).toBe(false);
});

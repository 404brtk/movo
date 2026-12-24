import { describe, expect, it } from "vitest";
import { joinMicrophone, withoutEcho } from "../../../../src/server/transcriptions/microphone.ts";
import type { Transcript } from "../../../../src/shared/contracts/transcriptions.ts";

type Word = [startMs: number, endMs: number, text: string, speaker?: number];

const transcript = (...words: Word[]): Transcript => ({
  language: null,
  words: words.map(([startMs, endMs, text, speaker]) => ({
    startMs,
    endMs,
    text,
    ...(speaker === undefined ? {} : { speaker }),
  })),
});

const spoken = ({ words }: Transcript) =>
  words.map(({ speaker, text }) => `${speaker}: ${text}`).join(" ");

describe("joining the microphone with the computer sound", () => {
  it("labels both sides and puts them in the order they started speaking", () => {
    const joined = joinMicrophone(
      transcript([0, 400, "How"], [450, 900, "are"], [950, 1300, "you?"], [4000, 4400, "Great."]),
      transcript([2000, 2400, "Fine."]),
    );
    expect(spoken(joined)).toBe("2: How 2: are 2: you? 1: Fine. 2: Great.");
    expect(joined).toMatchObject({ self: 1, others: 2 });
  });

  it("keeps what people say at the same time together and at the time they said it", () => {
    const joined = joinMicrophone(
      transcript([0, 400, "We"], [400, 800, "should"], [800, 1200, "go."], [1900, 2300, "Now."]),
      transcript([300, 600, "Yes,"], [600, 1000, "sure."]),
    );
    expect(spoken(joined)).toBe("2: We 2: should 2: go. 1: Yes, 1: sure. 2: Now.");
    expect(joined.words.map(({ startMs, endMs }) => [startMs, endMs])).toEqual([
      [0, 400],
      [400, 800],
      [800, 1200],
      [300, 600],
      [600, 1000],
      [1900, 2300],
    ]);
  });

  it("answers in a pause of a longer sentence without waiting for its end", () => {
    const joined = joinMicrophone(
      transcript([0, 400, "First"], [1500, 1900, "second"]),
      transcript([700, 1000, "Right"]),
    );
    expect(spoken(joined)).toBe("2: First 1: Right 2: second");
  });

  it("keeps the speakers found in the computer sound", () => {
    const joined = joinMicrophone(
      transcript([0, 400, "Hi.", 2], [1000, 1400, "Hello.", 3]),
      transcript([500, 900, "Hey."]),
    );
    expect(spoken(joined)).toBe("2: Hi. 1: Hey. 3: Hello.");
    expect(joined.self).toBe(1);
    expect(joined.others).toBeUndefined();
  });

  it("adds no labels when only one side speaks", () => {
    const heard = transcript([0, 400, "Alone."]);
    expect(joinMicrophone(heard, transcript())).toEqual(heard);
    expect(joinMicrophone(transcript(), heard)).toEqual(heard);
  });

  it("uses the language of the microphone when the computer sound has none", () => {
    const joined = joinMicrophone(transcript([0, 400, "Hm."]), {
      ...transcript([500, 900, "Tak."]),
      language: "pl",
    });
    expect(joined.language).toBe("pl");
  });
});

describe("computer sound that leaked into the microphone", () => {
  const computer = transcript([1000, 1400, "Open"], [1400, 1800, "the"], [1800, 2200, "door."]);

  it("is dropped when the same words were played at the same moment", () => {
    const microphone = transcript(
      [1100, 1500, "open"],
      [1500, 1700, "the"],
      [1700, 1900, "old"],
      [1900, 2300, "door."],
      [5000, 5400, "Done."],
    );
    expect(withoutEcho(microphone, computer).words.map(({ text }) => text)).toEqual(["Done."]);
  });

  it("keeps a short answer that both sides give at the same moment", () => {
    const answer = transcript([1000, 1300, "Dzień"], [1300, 1600, "dobry."]);
    expect(withoutEcho(answer, answer)).toEqual(answer);
  });

  it("keeps a repeated answer to a word that was played once", () => {
    const answer = transcript([1100, 1200, "No,"], [1200, 1300, "no,"], [1300, 1400, "no."]);
    expect(withoutEcho(answer, transcript([1000, 1200, "No?"]))).toEqual(answer);
    expect(withoutEcho(answer, answer).words).toEqual([]);
  });

  it("does not take a later repetition or a few shared words for an echo", () => {
    const microphone = transcript(
      [1500, 1700, "The"],
      [1700, 1900, "window,"],
      [1900, 2100, "please."],
      [6000, 6400, "Open"],
      [6400, 6800, "the"],
      [6800, 7200, "door."],
    );
    expect(withoutEcho(microphone, computer)).toEqual(microphone);
  });
});

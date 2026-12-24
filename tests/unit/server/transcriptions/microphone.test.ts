import { describe, expect, it } from "vitest";
import type { Transcript } from "../../../../src/shared/contracts/transcriptions.ts";
import {
  labelMicrophone,
  type SoundLevels,
} from "../../../../src/server/transcriptions/microphone.ts";

type Word = [startMs: number, endMs: number, speaker?: number];
type Sound = [startMs: number, endMs: number, level: number];

const transcript = (...words: Word[]): Transcript => ({
  language: "en",
  words: words.map(([startMs, endMs, speaker], index) => ({
    startMs,
    endMs,
    text: `w${index}`,
    ...(speaker === undefined ? {} : { speaker }),
  })),
});
const speech = 0.01;
const echo = speech / 300;

function sound({ computer = [], microphone = [] }: Record<string, Sound[]>): SoundLevels {
  const levels = { mix: new Float32Array(1000), microphone: new Float32Array(1000) };
  for (const [startMs, endMs, level] of computer)
    for (let frame = startMs / 10; frame < endMs / 10; frame++)
      levels.mix[frame] = (levels.mix[frame] ?? 0) + level;
  for (const [startMs, endMs, level] of microphone)
    for (let frame = startMs / 10; frame < endMs / 10; frame++) {
      levels.mix[frame] = (levels.mix[frame] ?? 0) + level;
      levels.microphone[frame] = level;
    }
  return levels;
}

const speakers = (result: Transcript) => result.words.map((word) => word.speaker);

describe("the speaker who made the recording, among detected speakers", () => {
  it("is the one speaker whose words mostly go into the microphone", () => {
    const heard = transcript([0, 400, 1], [400, 800, 1], [800, 1200, 1], [2000, 2400, 2]);
    const result = labelMicrophone(
      heard,
      sound({
        computer: [
          [800, 1200, speech],
          [2000, 2400, speech],
        ],
        microphone: [
          [0, 800, speech],
          [2000, 2400, echo],
        ],
      }),
    );
    expect(result).toEqual({ ...heard, self: 1 });
  });

  it("stays unmarked when nobody or several people speak into the microphone", () => {
    const heard = transcript([0, 400, 1], [1000, 1400, 2]);
    expect(labelMicrophone(heard, sound({ computer: [[0, 1400, speech]] }))).toEqual(heard);
    expect(labelMicrophone(heard, sound({ microphone: [[0, 1400, speech]] }))).toEqual(heard);
  });

  it("does not count words without a length, sound or speaker", () => {
    const heard = transcript([0, 400, 1], [405, 405, 1], [1000, 1400, 1], [2000, 2400]);
    const levels = sound({
      computer: [[400, 410, speech]],
      microphone: [
        [0, 400, speech],
        [2000, 2400, speech],
      ],
    });
    expect(labelMicrophone(heard, levels)).toEqual({ ...heard, self: 1 });
    expect(labelMicrophone(heard, sound({ microphone: [[0, 1400, 1e-8]] }))).toEqual(heard);
  });
});

describe("a recording without detected speakers", () => {
  it("gives whole passages between pauses to one side, numbered by who speaks first", () => {
    const heard = transcript([0, 400], [450, 500], [500, 1000], [2000, 2400], [2450, 3000]);
    const result = labelMicrophone(
      heard,
      sound({
        computer: [
          [0, 400, speech],
          [500, 1000, speech],
        ],
        microphone: [
          [0, 400, echo],
          [450, 500, speech],
          [2000, 3000, speech],
        ],
      }),
    );
    expect(speakers(result)).toEqual([1, 1, 1, 2, 2]);
    expect(result).toMatchObject({ others: 1, self: 2 });
  });

  it("numbers the microphone first when it starts the conversation", () => {
    const result = labelMicrophone(
      transcript([0, 400], [2000, 2400]),
      sound({ microphone: [[0, 400, speech]], computer: [[2000, 2400, speech]] }),
    );
    expect(speakers(result)).toEqual([1, 2]);
    expect(result).toMatchObject({ self: 1, others: 2 });
  });

  it("keeps a passage nobody can be heard in with the side that spoke before it", () => {
    const result = labelMicrophone(
      transcript([0, 0], [1000, 1400], [2000, 2000], [3000, 3400], [4000, 4000]),
      sound({ microphone: [[1000, 1400, speech]], computer: [[3000, 3400, speech]] }),
    );
    expect(speakers(result)).toEqual([1, 1, 1, 2, 2]);
  });

  it("adds no labels when only one side speaks", () => {
    const heard = transcript([0, 400], [2000, 2400], [3000, 3000]);
    expect(labelMicrophone(heard, sound({ microphone: [[0, 2400, speech]] }))).toEqual(heard);
    expect(labelMicrophone(heard, sound({ computer: [[0, 2400, speech]] }))).toEqual(heard);
    expect(labelMicrophone(transcript(), sound({}))).toEqual(transcript());
  });
});

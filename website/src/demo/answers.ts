import { recordings, type RecordingId } from "./data";

export type Moment = readonly [RecordingId, number];

export const answers = [
  {
    question: "father",
    pattern: /father|logbook|write|wrote|ojciec|ojca|dziennik|zapis|pisał/i,
    moments: [
      ["edda", 1306],
      ["edda", 1312],
    ],
  },
  {
    question: "distance",
    pattern: /fog|signal|far|carry|hear|miles|mgł|sygnał|daleko|słycha|mil/i,
    moments: [
      ["harbour", 204],
      ["fog", 374],
    ],
  },
  {
    question: "pier",
    pattern: /step|pier|loose|walk|stopie|stopn|molo|rusza/i,
    moments: [
      ["pier", 0],
      ["pier", 5],
    ],
  },
] as const satisfies readonly { question: string; pattern: RegExp; moments: readonly Moment[] }[];

export type Answer = (typeof answers)[number];

export const tokensOf = (template: string) => template.replace(/ (?=\{)/g, "~").split(" ");

export function spokenAt([id, time]: Moment) {
  const line = recordings[id].lines.find((item) => item.time === time);
  if (!line) throw new Error(`Missing passage at ${id} ${time}`);
  return line;
}

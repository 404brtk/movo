import { edda } from "./recordings/edda";
import { fog } from "./recordings/fog";
import { harbour } from "./recordings/harbour";
import { pier } from "./recordings/pier";
import { ferry } from "./recordings/ferry";
import { nadia } from "./recordings/nadia";
import { monday } from "./recordings/monday";
import {
  type CaptureSource,
  captureSources,
  capturedRecording,
  heardLines,
} from "./recordings/captured";
import type { Recording } from "./recording";

const uncaptured = (source: CaptureSource) =>
  capturedRecording(source, {
    title: captureSources[source],
    seconds: 60,
    lines: heardLines(source, { locale: "en" }),
  });

const captured: Record<CaptureSource, Recording> = {
  call: uncaptured("call"),
  podcasts: uncaptured("podcasts"),
  video: uncaptured("video"),
  system: uncaptured("system"),
  microphone: uncaptured("microphone"),
};

export const recordings = { edda, fog, harbour, pier, ferry, nadia, monday, ...captured };
export type RecordingId = keyof typeof recordings;
export function clock(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

export function isRecordingId(id: string): id is RecordingId {
  return Object.hasOwn(recordings, id);
}

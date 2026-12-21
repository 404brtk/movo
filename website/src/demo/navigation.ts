import { prefersReducedMotion } from "../components/motion";
import type { RecordingId } from "./data";

export function openPassage(id: RecordingId, time: number) {
  const reader = document.getElementById("read");
  if (!reader) throw new Error("Missing transcript reader");
  reader.dataset.recording = id;
  reader.dataset.time = String(time);
  if (reader.hasAttribute("data-ready")) {
    reader.dispatchEvent(new Event("passage"));
    return;
  }
  const target = reader.querySelector<HTMLElement>(".app") ?? reader;
  target.scrollIntoView({
    behavior: prefersReducedMotion() ? "instant" : "smooth",
    block: "start",
  });
}

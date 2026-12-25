import type { RecordingId } from "./data";
import type { Locale } from "../i18n/en";

export const tags: Record<string, Record<Locale, string> & { hue: number }> = {
  Interviews: { en: "Interviews", pl: "Wywiady", hue: 275 },
  Book: { en: "Book", pl: "Książka", hue: 75 },
  Fieldwork: { en: "Fieldwork", pl: "W terenie", hue: 232 },
  Team: { en: "Team", pl: "Zespół", hue: 150 },
};
const capturedToday = { day: { en: "Today", pl: "Dzisiaj" }, tags: [] };

export const metadata: Record<
  RecordingId,
  { day: Record<Locale, string>; tags: string[]; from?: string; hue: number }
> = {
  edda: { day: { en: "Yesterday", pl: "Wczoraj" }, tags: ["Interviews", "Book"], hue: 320 },
  fog: { day: { en: "8 Dec", pl: "8 gru" }, tags: ["Book"], from: "YouTube", hue: 175 },
  harbour: { day: { en: "10 Dec", pl: "10 gru" }, tags: ["Interviews"], hue: 205 },
  pier: { day: { en: "Today", pl: "Dzisiaj" }, tags: ["Fieldwork"], from: "YouTube", hue: 285 },
  ferry: { day: { en: "5 Dec", pl: "5 gru" }, tags: [], hue: 250 },
  nadia: { day: { en: "Yesterday", pl: "Wczoraj" }, tags: ["Fieldwork", "Book"], hue: 250 },
  monday: { day: { en: "Today", pl: "Dzisiaj" }, tags: ["Team"], hue: 352 },
  call: { ...capturedToday, hue: 205 },
  podcasts: { ...capturedToday, hue: 320 },
  video: { ...capturedToday, hue: 285 },
  system: { ...capturedToday, hue: 250 },
  microphone: { ...capturedToday, hue: 175 },
};

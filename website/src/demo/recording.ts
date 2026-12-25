export type Language = "en" | "pl" | "es";
type Passage = Record<Language, string> & { time: number };
export type Recording = {
  title: Record<"en" | "pl", string>;
  kind: "Audio" | "Video";
  duration: number;
  size: string;
  summary?: Record<Language, string>;
  chapters: Passage[];
  lines: (Passage & { speaker: string; lasts?: number })[];
};

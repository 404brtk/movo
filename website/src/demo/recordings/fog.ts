import type { Recording } from "../recording";

export const fog = {
  title: {
    en: "How fog signals work",
    pl: "Jak działają sygnały mgłowe",
  },
  kind: "Video",
  size: "188 MiB",
  chapters: [
    {
      time: 0,
      en: "Two notes",
      pl: "Dwa dźwięki",
      es: "Dos notas",
    },
    {
      time: 371,
      en: "Like a cow",
      pl: "Jak krowa",
      es: "Como una vaca",
    },
  ],
  lines: [
    {
      time: 0,
      speaker: "Narrator",
      en: "A diaphone makes two notes.",
      pl: "Diafon wydaje dwa dźwięki.",
      es: "Un diáfono hace dos notas.",
    },
    {
      time: 3,
      speaker: "Narrator",
      en: "The second one is called the grunt.",
      pl: "Ten drugi nazywa się chrząknięciem.",
      es: "La segunda se llama gruñido.",
    },
    {
      time: 6,
      speaker: "Narrator",
      en: "It needs a tank of air and somebody awake.",
      pl: "Potrzeba zbiornika powietrza i kogoś, kto nie śpi.",
      es: "Necesita un tanque de aire y alguien despierto.",
    },
    {
      time: 371,
      speaker: "Narrator",
      en: "It sounds like a cow, people say.",
      pl: "Ludzie mówią, że brzmi jak krowa.",
      es: "Dicen que suena como una vaca.",
    },
    {
      time: 374,
      speaker: "Narrator",
      en: "You feel it in your chest first.",
      pl: "Najpierw czuć go w piersi.",
      es: "Primero lo sientes en el pecho.",
    },
  ],
  duration: 763,
  summary: {
    en: "A short film about the diaphone, the horn that gave fog its voice. It explains the two notes, how far they carried, and why people felt them before they heard them.",
    pl: "Krótki film o diafonie, syrenie, która dała mgle głos. Wyjaśnia, skąd dwa dźwięki, jak daleko się niosły i dlaczego ludzie czuli je, zanim je usłyszeli.",
    es: "Un corto sobre el diáfono, la sirena que le dio voz a la niebla. Explica las dos notas, hasta dónde llegaban y por qué la gente las sentía antes de oírlas.",
  },
} satisfies Recording;

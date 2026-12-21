import type { Recording } from "../recording";

export const ferry = {
  title: {
    en: "Voice memo from the ferry",
    pl: "Notatka głosowa z promu",
  },
  kind: "Audio",
  size: "1.4 MiB",
  chapters: [
    {
      time: 0,
      en: "On the way back",
      pl: "W drodze powrotnej",
      es: "De vuelta",
    },
  ],
  lines: [
    {
      time: 0,
      speaker: "Tom",
      en: "Is it recording?",
      pl: "Czy to nagrywa?",
      es: "¿Está grabando?",
    },
    {
      time: 2,
      speaker: "Tom",
      en: "The ferry leaves at ten past, not on the hour.",
      pl: "Prom odpływa dziesięć po, nie o pełnej.",
      es: "El ferri sale a y diez, no en punto.",
    },
    {
      time: 6,
      speaker: "Tom",
      en: "Bring the good camera tomorrow.",
      pl: "Jutro wziąć dobry aparat.",
      es: "Mañana, traer la cámara buena.",
    },
  ],
  duration: 94,
  summary: {
    en: "Tom talks to himself on the ferry home. A reminder about the timetable and the good camera.",
    pl: "Tom mówi do siebie na promie w drodze do domu. Przypomnienie o rozkładzie i o dobrym aparacie.",
    es: "Tom habla solo en el ferri de vuelta a casa. Un recordatorio sobre el horario y la cámara buena.",
  },
} satisfies Recording;

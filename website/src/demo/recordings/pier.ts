import type { Recording } from "../recording";

export const pier = {
  title: {
    en: "Walking the north pier",
    pl: "Spacer po północnym molo",
  },
  kind: "Video",
  size: "412 MiB",
  chapters: [
    {
      time: 0,
      en: "The third step",
      pl: "Trzeci stopień",
      es: "El tercer escalón",
    },
    {
      time: 640,
      en: "What the gulls knew",
      pl: "Co wiedziały mewy",
      es: "Lo que sabían las gaviotas",
    },
  ],
  lines: [
    {
      time: 0,
      speaker: "Ines",
      en: "Mind the third step, it moves.",
      pl: "Uważaj na trzeci stopień, rusza się.",
      es: "Cuidado con el tercer escalón, se mueve.",
    },
    {
      time: 3,
      speaker: "Tom",
      en: "How long has it been like this?",
      pl: "Od kiedy tak jest?",
      es: "¿Desde cuándo está así?",
    },
    {
      time: 5,
      speaker: "Ines",
      en: "Since the winter the harbour froze.",
      pl: "Od zimy, kiedy zamarzł port.",
      es: "Desde el invierno en que se heló el puerto.",
    },
    {
      time: 640,
      speaker: "Ines",
      en: "The gulls knew before we did.",
      pl: "Mewy wiedziały przed nami.",
      es: "Las gaviotas lo supieron antes que nosotros.",
    },
  ],
  duration: 1104,
  summary: {
    en: "Ines walks Tom out along the north pier and points at what the sea has taken. She knows every step of it, including the one that moves.",
    pl: "Ines prowadzi Toma północnym molo i pokazuje, co zabrało morze. Zna na nim każdy stopień, także ten, który się rusza.",
    es: "Ines lleva a Tom por el muelle norte y le señala lo que se ha llevado el mar. Conoce cada escalón, incluido el que se mueve.",
  },
} satisfies Recording;

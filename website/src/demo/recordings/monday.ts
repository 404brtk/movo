import type { Recording } from "../recording";

export const monday = {
  title: {
    en: "Monday planning",
    pl: "Poniedziałkowe planowanie",
  },
  kind: "Audio",
  size: "28 MiB",
  chapters: [
    {
      time: 0,
      en: "The printer",
      pl: "Drukarnia",
      es: "La imprenta",
    },
    {
      time: 744,
      en: "Without an index",
      pl: "Bez indeksu",
      es: "Sin índice",
    },
  ],
  lines: [
    {
      time: 0,
      speaker: "Ines",
      en: "So who is writing to the printer?",
      pl: "To kto pisze do drukarni?",
      es: "¿Entonces quién escribe a la imprenta?",
    },
    {
      time: 3,
      speaker: "Tom",
      en: "I can do that today.",
      pl: "Mogę to zrobić dzisiaj.",
      es: "Puedo hacerlo hoy.",
    },
    {
      time: 6,
      speaker: "Ines",
      en: "Can we move the launch to Thursday?",
      pl: "Możemy przełożyć premierę na czwartek?",
      es: "¿Podemos pasar el lanzamiento al jueves?",
    },
    {
      time: 744,
      speaker: "Tom",
      en: "Two weeks is not enough for the index.",
      pl: "Dwa tygodnie to za mało na indeks.",
      es: "Dos semanas no bastan para el índice.",
    },
    {
      time: 748,
      speaker: "Ines",
      en: "Then we put a list of the logbooks at the back.",
      pl: "To damy z tyłu listę dzienników.",
      es: "Entonces ponemos atrás una lista de los cuadernos.",
    },
  ],
  duration: 1860,
  summary: {
    en: "Ines and Tom settle the cover, the paper and the launch day. The index will not be ready in time, so a one page list of the logbooks takes its place.",
    pl: "Ines i Tom ustalają okładkę, papier i dzień premiery. Indeks nie będzie gotowy na czas, więc zastąpi go jednostronicowa lista dzienników.",
    es: "Ines y Tom deciden la portada, el papel y el día del lanzamiento. El índice no estará a tiempo, así que ocupa su lugar una lista de una página con los cuadernos.",
  },
} satisfies Recording;

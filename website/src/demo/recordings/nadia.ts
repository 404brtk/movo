import type { Recording } from "../recording";

export const nadia = {
  title: {
    en: "Archive tour with Nadia",
    pl: "W archiwum z Nadią",
  },
  kind: "Video",
  size: "640 MiB",
  chapters: [
    {
      time: 0,
      en: "Finding the light switch",
      pl: "Gdzie jest włącznik",
      es: "Buscando el interruptor",
    },
    {
      time: 750,
      en: "The drawer",
      pl: "Szuflada",
      es: "El cajón",
    },
  ],
  lines: [
    {
      time: 0,
      speaker: "Nadia",
      en: "Hold the torch a bit higher.",
      pl: "Potrzymaj latarkę trochę wyżej.",
      es: "Sujeta la linterna un poco más alto.",
    },
    {
      time: 3,
      speaker: "Tom",
      en: "Every label is in his handwriting.",
      pl: "Wszystkie etykiety są pisane jego ręką.",
      es: "Todas las etiquetas son de su puño y letra.",
    },
    {
      time: 750,
      speaker: "Nadia",
      en: "This drawer has not been opened since the fifties.",
      pl: "Tej szuflady nikt nie otwierał od lat pięćdziesiątych.",
      es: "Este cajón no se abre desde los años cincuenta.",
    },
    {
      time: 756,
      speaker: "Tom",
      en: "Then let us open it slowly.",
      pl: "To otwórzmy ją powoli.",
      es: "Entonces abrámoslo despacio.",
    },
  ],
  duration: 2215,
  summary: {
    en: "Nadia opens the drawers of the harbour archive, one after another. Most of the labels are in the old keeper’s handwriting, and one drawer has been shut since the fifties.",
    pl: "Nadia otwiera po kolei szuflady archiwum portowego. Większość etykiet napisał ręcznie dawny latarnik, a jedna szuflada jest zamknięta od lat pięćdziesiątych.",
    es: "Nadia abre uno tras otro los cajones del archivo del puerto. Casi todas las etiquetas son de puño y letra del antiguo farero, y un cajón lleva cerrado desde los años cincuenta.",
  },
} satisfies Recording;

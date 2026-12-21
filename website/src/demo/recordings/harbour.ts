import type { Recording } from "../recording";

export const harbour = {
  title: {
    en: "Harbour master, second call",
    pl: "Druga rozmowa z kapitanką portu",
  },
  kind: "Audio",
  size: "51 MiB",
  chapters: [
    {
      time: 0,
      en: "A better line",
      pl: "Lepsze połączenie",
      es: "Mejor línea",
    },
    {
      time: 204,
      en: "Eleven miles out",
      pl: "Jedenaście mil od brzegu",
      es: "A once millas",
    },
  ],
  lines: [
    {
      time: 0,
      speaker: "Tom",
      en: "Is this a better line?",
      pl: "Czy teraz lepiej słychać?",
      es: "¿Se oye mejor ahora?",
    },
    {
      time: 2,
      speaker: "Marit",
      en: "Much better. Last time you sounded like the sea.",
      pl: "Dużo lepiej. Ostatnio brzmiałeś jak morze.",
      es: "Mucho mejor. La última vez sonabas como el mar.",
    },
    {
      time: 204,
      speaker: "Marit",
      en: "You could hear the fog signal from eleven miles out, on a good night.",
      pl: "W dobrą noc sygnał mgłowy było słychać z jedenastu mil.",
      es: "En una buena noche, la señal de niebla se oía a once millas.",
    },
    {
      time: 210,
      speaker: "Marit",
      en: "On a bad one you heard it from your own bed.",
      pl: "W złą słyszało się go z własnego łóżka.",
      es: "En una mala, la oías desde tu propia cama.",
    },
    {
      time: 214,
      speaker: "Tom",
      en: "And then?",
      pl: "I co wtedy?",
      es: "¿Y entonces?",
    },
    {
      time: 216,
      speaker: "Marit",
      en: "Then you knew that nobody was coming in.",
      pl: "Wtedy było wiadomo, że nikt nie wpłynie.",
      es: "Entonces sabías que no iba a entrar nadie.",
    },
  ],
  duration: 3312,
  summary: {
    en: "Marit ran the harbour for twenty years and listened for the signal every night. This is the second call, with a better line and more about the bad nights.",
    pl: "Marit przez dwadzieścia lat kierowała portem i co noc nasłuchiwała sygnału. To druga rozmowa: połączenie jest lepsze, a o złych nocach mówi więcej.",
    es: "Marit dirigió el puerto durante veinte años y cada noche escuchaba la señal. Es la segunda llamada, con mejor línea y más sobre las malas noches.",
  },
} satisfies Recording;

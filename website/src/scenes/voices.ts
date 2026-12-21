import { type RecordingId, recordings } from "../demo/data";
import { locale } from "./geometry";

type Fragment = {
  id: RecordingId;
  time: number;
  fx: number;
  y: number;
  size: number;
  near: number;
  en: string;
  pl: string;
};

type Voice = ReturnType<typeof voiceOf>;

const FRAGMENTS: Fragment[] = [
  {
    id: "edda",
    time: 555,
    fx: 0.4,
    y: 300,
    size: 31,
    near: 3,
    en: "But honestly, the fog signal|went first.",
    pl: "Szczerze mówiąc, najpierw|zamilkł sygnał mgłowy.",
  },
  {
    id: "harbour",
    time: 204,
    fx: 0.42,
    y: 487,
    size: 17,
    near: 2,
    en: "You could hear the fog signal from|eleven miles out, on a good night.",
    pl: "W dobrą noc sygnał mgłowy|było słychać z jedenastu mil.",
  },
  {
    id: "edda",
    time: 1312,
    fx: 0.6,
    y: 404,
    size: 23,
    near: 2,
    en: "He counted the birds|that hit the glass.",
    pl: "Liczył ptaki,|które uderzyły w szybę.",
  },
  {
    id: "edda",
    time: 2173,
    fx: 0.1,
    y: 214,
    size: 21,
    near: 2,
    en: "There was always one more ship.",
    pl: "Zawsze płynął jeszcze jeden statek.",
  },
  {
    id: "edda",
    time: 0,
    fx: 0.62,
    y: 178,
    size: 25,
    near: 2,
    en: "You learn to sleep|with the light on.",
    pl: "Uczysz się spać|przy zapalonym świetle.",
  },
  {
    id: "edda",
    time: 12,
    fx: 0.074,
    y: 342,
    size: 17,
    near: 2,
    en: "There was a letter in March.",
    pl: "W marcu przyszedł list.",
  },
  {
    id: "fog",
    time: 0,
    fx: 0.3,
    y: 118,
    size: 15,
    near: 1,
    en: "A diaphone makes two notes.",
    pl: "Diafon wydaje dwa dźwięki.",
  },
  {
    id: "ferry",
    time: 2,
    fx: 0.25,
    y: 428,
    size: 13,
    near: 1,
    en: "The ferry leaves at ten past.",
    pl: "Prom odpływa dziesięć po.",
  },
  {
    id: "pier",
    time: 0,
    fx: 0.69,
    y: 122,
    size: 15,
    near: 1,
    en: "Mind the third step, it moves.",
    pl: "Uważaj na trzeci stopień, rusza się.",
  },
  {
    id: "nadia",
    time: 750,
    fx: 0.64,
    y: 582,
    size: 15,
    near: 1,
    en: "This drawer has not been opened|since the fifties.",
    pl: "Tej szuflady nikt nie otwierał od lat pięćdziesiątych.",
  },
  {
    id: "edda",
    time: 2171,
    fx: 0.16,
    y: 280,
    size: 12,
    near: 1,
    en: "Was it lonely?",
    pl: "Czułaś się samotna?",
  },
  {
    id: "edda",
    time: 3,
    fx: 0.07,
    y: 158,
    size: 13,
    near: 1,
    en: "After a month, it is the dark that wakes you.",
    pl: "Po miesiącu budzi cię dopiero ciemność.",
  },
  {
    id: "nadia",
    time: 0,
    fx: 0.34,
    y: 560,
    size: 12,
    near: 1,
    en: "Hold the torch a bit higher.",
    pl: "Potrzymaj latarkę trochę wyżej.",
  },
  {
    id: "fog",
    time: 371,
    fx: 0.36,
    y: 372,
    size: 12,
    near: 1,
    en: "It sounds like a cow, people say.",
    pl: "Ludzie mówią, że brzmi jak krowa.",
  },
  {
    id: "edda",
    time: 1306,
    fx: 0.22,
    y: 400,
    size: 13,
    near: 1,
    en: "Wind, visibility, lamp, visitors.",
    pl: "Wiatr, widoczność, lampa, goście.",
  },
  {
    id: "pier",
    time: 5,
    fx: 0.38,
    y: 625,
    size: 11,
    near: 0,
    en: "Since the winter the harbour froze.",
    pl: "Od zimy, kiedy zamarzł port.",
  },
  {
    id: "ferry",
    time: 0,
    fx: 0.1,
    y: 96,
    size: 11,
    near: 0,
    en: "Is it recording?",
    pl: "Czy to nagrywa?",
  },
  {
    id: "edda",
    time: 2165,
    fx: 0.7,
    y: 530,
    size: 11,
    near: 0,
    en: "They are in my kitchen, above the stove.",
    pl: "Stoją u mnie w kuchni, nad piecem.",
  },
  {
    id: "ferry",
    time: 6,
    fx: 0.64,
    y: 88,
    size: 10,
    near: 0,
    en: "Bring the good camera tomorrow.",
    pl: "Jutro wziąć dobry aparat.",
  },
  {
    id: "nadia",
    time: 3,
    fx: 0.24,
    y: 460,
    size: 10,
    near: 0,
    en: "Every label is in his handwriting.",
    pl: "Wszystkie etykiety są pisane jego ręką.",
  },
  {
    id: "harbour",
    time: 2,
    fx: 0.7,
    y: 456,
    size: 11,
    near: 0,
    en: "Last time you sounded like the sea.",
    pl: "Ostatnio brzmiałeś jak morze.",
  },
  {
    id: "fog",
    time: 374,
    fx: 0.32,
    y: 182,
    size: 11,
    near: 0,
    en: "You feel it in your chest first.",
    pl: "Najpierw czuć go w piersi.",
  },
  {
    id: "pier",
    time: 640,
    fx: 0.7,
    y: 645,
    size: 10,
    near: 0,
    en: "The gulls knew before we did.",
    pl: "Mewy wiedziały przed nami.",
  },
];

const fragmentOf = (quote: string) => quote.replace("|", " ").replace(/[.?]$/, "");

function voiceOf({ id, time, en, pl, ...placement }: Fragment) {
  const line = recordings[id].lines.find((l) => l.time === time);
  if (!line) throw new Error(`Missing recording fragment ${id} ${time}`);
  for (const [language, quote] of [
    ["en", en],
    ["pl", pl],
  ] as const)
    if (!line[language].includes(fragmentOf(quote)))
      throw new Error(`Quote "${quote}" is not in ${id} at ${time}`);
  const quote = locale === "pl" ? pl : en;
  return {
    id,
    t: time,
    lines: quote.split("|"),
    text: quote.replace("|", " "),
    who: line.speaker,
    ...placement,
  };
}

const VOICES = FRAGMENTS.map(voiceOf);

const SMALL: Record<number, [x: number, y: number, size: number]> = {
  2: [0.44, 0.43, 16],
  3: [0.2, 0.86, 12],
  4: [0.44, 0.77, 15],
  5: [0.54, 0.3, 12],
  6: [0.5, 0.62, 11],
  10: [0.3, 0.34, 10],
  13: [0.54, 0.97, 11],
  16: [0.2, 0.32, 10],
  21: [0.46, 0.53, 10],
};

const isWave = (voice: Voice) => voice.near < 2;

export type { Voice };
export { SMALL, VOICES, isWave };

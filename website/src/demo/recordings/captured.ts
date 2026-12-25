import { transcriptSpeakers } from "../../../../src/shared/transcript-speakers.ts";
import type { InterfaceLanguage } from "../../../../src/shared/contracts/languages.ts";
import type { Language, Recording } from "../recording.ts";

export type CaptureApp = "call" | "podcasts" | "video";
export type CaptureSource = CaptureApp | "system" | "microphone";
export type Lane = "computer" | "microphone";
type Voice = "you" | "caller" | "host" | "cook" | "keeper";
type Line = Record<Language, string> & { time: number; voice: Voice };
export type HeardLine = Line & { lasts: number; lane: Lane; speaker: string };
export type Muted = { from: number; to: number };

export const captureSources: Record<CaptureSource, Record<InterfaceLanguage, string>> = {
  call: { en: "Video call", pl: "Rozmowa wideo" },
  podcasts: { en: "Podcasts", pl: "Podcasty" },
  video: { en: "Video", pl: "Wideo" },
  system: { en: "Whole system", pl: "Cały system" },
  microphone: { en: "Microphone", pl: "Mikrofon" },
};
export const captureApps = ["call", "podcasts", "video"] as const satisfies readonly CaptureApp[];

export const isCaptureSource = (id: string): id is CaptureSource =>
  Object.hasOwn(captureSources, id);
export const isCaptureApp = (id: CaptureSource): id is CaptureApp =>
  captureApps.some((app) => app === id);

const PAUSE = 0.35;

const heardFrom: Record<CaptureApp | "microphone", Line[]> = {
  call: [
    {
      time: 0,
      voice: "caller",
      en: "Can you hear me? It’s blowing hard out here.",
      pl: "Słychać mnie? Strasznie tu wieje.",
      es: "¿Me oyes? Aquí sopla muy fuerte.",
    },
    {
      time: 2.6,
      voice: "you",
      en: "I can. When does the boat get in?",
      pl: "Słychać. O której przypłynie łódź?",
      es: "Te oigo. ¿Cuándo llega el barco?",
    },
    {
      time: 5,
      voice: "caller",
      en: "Tomorrow at seven, if the wind drops.",
      pl: "Jutro o siódmej, jeśli wiatr ucichnie.",
      es: "Mañana a las siete, si amaina el viento.",
    },
    {
      time: 7.6,
      voice: "you",
      en: "Then I can change the lamp before that.",
      pl: "To zdążę jeszcze wymienić lampę.",
      es: "Entonces me da tiempo a cambiar la lámpara.",
    },
    {
      time: 10.2,
      voice: "caller",
      en: "Take the spare up too. The last one cracked.",
      pl: "Weź na górę zapasową. Poprzednia pękła.",
      es: "Sube también la de repuesto. La última se rompió.",
    },
    {
      time: 13,
      voice: "you",
      en: "I will. See you tomorrow.",
      pl: "Wezmę. Do jutra.",
      es: "La subo. Hasta mañana.",
    },
  ],
  podcasts: [
    {
      time: 0,
      voice: "host",
      en: "What do you cook on a long night watch?",
      pl: "Co się gotuje na długiej nocnej wachcie?",
      es: "¿Qué se cocina en una guardia de noche larga?",
    },
    {
      time: 2.8,
      voice: "cook",
      en: "Soup. It stays in the mug.",
      pl: "Zupę. Nie ucieka z kubka.",
      es: "Sopa. No se sale de la taza.",
    },
    {
      time: 5,
      voice: "host",
      en: "And what goes in it?",
      pl: "A co do niej wrzucasz?",
      es: "¿Y qué le echas?",
    },
    {
      time: 7,
      voice: "cook",
      en: "Whatever has not rolled under the stove.",
      pl: "Wszystko, co nie wturlało się pod piec.",
      es: "Todo lo que no haya rodado debajo de la estufa.",
    },
    {
      time: 10,
      voice: "you",
      en: "Try the soup on Friday.",
      pl: "Zrobić tę zupę w piątek.",
      es: "Probar la sopa el viernes.",
    },
  ],
  video: [
    {
      time: 0,
      voice: "keeper",
      en: "First, let the lamp cool down.",
      pl: "Najpierw poczekaj, aż lampa ostygnie.",
      es: "Primero, deja que la lámpara se enfríe.",
    },
    {
      time: 2.8,
      voice: "keeper",
      en: "Wipe the lens from the top, in small circles.",
      pl: "Przecieraj soczewkę od góry, małymi kółkami.",
      es: "Limpia la lente desde arriba, en círculos pequeños.",
    },
    {
      time: 6.2,
      voice: "keeper",
      en: "Use a linen cloth, never paper.",
      pl: "Weź lnianą ściereczkę, nigdy papier.",
      es: "Usa un paño de lino, nunca papel.",
    },
    {
      time: 9,
      voice: "you",
      en: "Buy a linen cloth.",
      pl: "Kupić lnianą ściereczkę.",
      es: "Comprar un paño de lino.",
    },
    {
      time: 11,
      voice: "keeper",
      en: "One fingerprint dims the light.",
      pl: "Jeden odcisk palca osłabia światło.",
      es: "Una sola huella debilita la luz.",
    },
  ],
  microphone: [
    {
      time: 0,
      voice: "you",
      en: "A note for tomorrow.",
      pl: "Notatka na jutro.",
      es: "Una nota para mañana.",
    },
    {
      time: 1.8,
      voice: "you",
      en: "Change the lamp before seven, the boat comes after that.",
      pl: "Wymienić lampę przed siódmą, potem przypływa łódź.",
      es: "Cambiar la lámpara antes de las siete, luego llega el barco.",
    },
    {
      time: 5.6,
      voice: "you",
      en: "Call the harbour about the cracked glass.",
      pl: "Zadzwonić do portu w sprawie pękniętej szyby.",
      es: "Llamar al puerto por el cristal roto.",
    },
    {
      time: 9,
      voice: "you",
      en: "And buy a linen cloth.",
      pl: "I kupić lnianą ściereczkę.",
      es: "Y comprar un paño de lino.",
    },
  ],
};

const about: Record<
  CaptureSource,
  { chapter: Record<Language, string>; summary: Record<Language, string> }
> = {
  call: {
    chapter: { en: "The morning boat", pl: "Poranna łódź", es: "El barco de la mañana" },
    summary: {
      en: "The boat comes tomorrow at seven if the wind drops. The lamp has to be changed before that.",
      pl: "Łódź przypłynie jutro o siódmej, jeśli wiatr ucichnie. Do tego czasu trzeba wymienić lampę.",
      es: "El barco llega mañana a las siete si amaina el viento. Antes hay que cambiar la lámpara.",
    },
  },
  podcasts: {
    chapter: { en: "Supper on watch", pl: "Kolacja na wachcie", es: "Cena de guardia" },
    summary: {
      en: "A cook explains why soup is the best supper on a night watch.",
      pl: "Kucharz tłumaczy, dlaczego na nocną wachtę najlepsza jest zupa.",
      es: "Un cocinero explica por qué la sopa es la mejor cena en una guardia de noche.",
    },
  },
  video: {
    chapter: { en: "Cleaning the lens", pl: "Czyszczenie soczewki", es: "Limpiar la lente" },
    summary: {
      en: "How to clean a lighthouse lens. Let it cool, use linen and work from the top.",
      pl: "Jak czyścić soczewkę latarni. Poczekać, aż ostygnie, wziąć len i zacząć od góry.",
      es: "Cómo limpiar la lente de un faro. Dejarla enfriar, usar lino y empezar por arriba.",
    },
  },
  system: {
    chapter: { en: "Everything at once", pl: "Wszystko naraz", es: "Todo a la vez" },
    summary: {
      en: "A call, a podcast and a film recorded at the same time.",
      pl: "Rozmowa, podcast i film nagrane w tym samym czasie.",
      es: "Una llamada, un pódcast y una película grabados al mismo tiempo.",
    },
  },
  microphone: {
    chapter: { en: "For tomorrow", pl: "Na jutro", es: "Para mañana" },
    summary: {
      en: "Three things to do before the boat arrives.",
      pl: "Trzy rzeczy do zrobienia, zanim przypłynie łódź.",
      es: "Tres cosas que hacer antes de que llegue el barco.",
    },
  },
};

const beginning: Record<Language, string> = { en: "Beginning", pl: "Początek", es: "Comienzo" };

const mixed: [app: CaptureApp, index: number, time: number][] = [
  ["call", 0, 0],
  ["call", 1, 2.6],
  ["podcasts", 0, 5],
  ["podcasts", 1, 7.8],
  ["video", 0, 9.8],
];

const linesOf = (source: CaptureSource): readonly Line[] =>
  source === "system"
    ? mixed.flatMap(([app, index, time]) =>
        heardFrom[app].slice(index, index + 1).map((line) => ({ ...line, time })),
      )
    : heardFrom[source];

function hearWords(text: string, isHeard: (share: number) => boolean) {
  const words = text.split(" "),
    kept = words.map((_, index) => index).filter((index) => isHeard(index / words.length)),
    last = kept.at(-1) ?? 0,
    heard = kept.map((index) => words[index]).join(" "),
    isCut = last < words.length - 1 && !/[.?!]$/.test(heard);
  return {
    text: isCut ? `${heard.replace(/[,;:]$/, "")}…` : heard,
    from: (kept[0] ?? 0) / words.length,
    to: kept.length ? (last + 1) / words.length : 0,
  };
}

export function heardLines(
  source: CaptureSource,
  {
    locale,
    muted = [],
    until = Infinity,
  }: { locale: InterfaceLanguage; muted?: readonly Muted[]; until?: number },
): HeardLine[] {
  const lines = linesOf(source);
  const spoken = lines.flatMap((line, index) => {
    const lasts = Math.min(
        (lines[index + 1]?.time ?? Infinity) - line.time - PAUSE,
        line[locale].length * 0.062,
      ),
      isHeard = (share: number) => {
        const moment = line.time + share * lasts;
        return (
          moment < until &&
          (line.voice !== "you" || !muted.some(({ from, to }) => moment >= from && moment < to))
        );
      },
      { from, to } = hearWords(line[locale], isHeard);
    return to
      ? [
          {
            voice: line.voice,
            time: line.time + from * lasts,
            lasts: Math.min(to * lasts, until - line.time) - from * lasts,
            en: hearWords(line.en, isHeard).text,
            pl: hearWords(line.pl, isHeard).text,
            es: hearWords(line.es, isHeard).text,
          },
        ]
      : [];
  });
  const played = [...new Set(spoken.map(({ voice }) => voice))].filter((voice) => voice !== "you"),
    speakerOf = ({ voice }: Line) => (voice === "you" ? 0 : played.indexOf(voice) + 1),
    withYou = spoken.some(({ voice }) => voice === "you"),
    { label } = transcriptSpeakers(
      {
        words: spoken.map((line) => ({ speaker: speakerOf(line) })),
        self: 0,
        ...(withYou && played.length === 1 && { others: 1 }),
      },
      locale,
    );
  return spoken.map((line) => ({
    ...line,
    lane: line.voice === "you" ? "microphone" : "computer",
    speaker: label(speakerOf(line)),
  }));
}

export function capturedRecording(
  source: CaptureSource,
  {
    title,
    seconds,
    lines,
  }: { title: Record<InterfaceLanguage, string>; seconds: number; lines: readonly HeardLine[] },
): Recording {
  const isWhole = linesOf(source).every(({ en }, index) => lines[index]?.en === en);
  return {
    title,
    kind: "Audio",
    duration: seconds,
    size: `${Math.max(1, Math.round(seconds * 16))} KiB`,
    ...(isWhole && { summary: about[source].summary }),
    chapters: [{ time: 0, ...(isWhole ? about[source].chapter : beginning) }],
    lines: lines.map(({ time, lasts, speaker, en, pl, es }) => ({
      time,
      lasts,
      speaker,
      en,
      pl,
      es,
    })),
  };
}

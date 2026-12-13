import errorMessages from "../shared/contracts/error-messages.json" with { type: "json" };
import { Schema } from "effect";
import { InterfaceLanguage, interfaceLanguages } from "../shared/contracts/languages.ts";
import { createInstance } from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";
import enCommon from "./locales/en/common.json" with { type: "json" };
import enLibrary from "./locales/en/library.json" with { type: "json" };
import enDownloads from "./locales/en/downloads.json" with { type: "json" };
import enRecording from "./locales/en/recording.json" with { type: "json" };
import enTranscript from "./locales/en/transcript.json" with { type: "json" };
import enSettings from "./locales/en/settings.json" with { type: "json" };
import enAsk from "./locales/en/ask.json" with { type: "json" };
import enErrors from "./locales/en/errors.json" with { type: "json" };
import plCommon from "./locales/pl/common.json" with { type: "json" };
import plLibrary from "./locales/pl/library.json" with { type: "json" };
import plDownloads from "./locales/pl/downloads.json" with { type: "json" };
import plRecording from "./locales/pl/recording.json" with { type: "json" };
import plTranscript from "./locales/pl/transcript.json" with { type: "json" };
import plSettings from "./locales/pl/settings.json" with { type: "json" };
import plAsk from "./locales/pl/ask.json" with { type: "json" };
import plErrors from "./locales/pl/errors.json" with { type: "json" };

export const resources = {
  en: {
    common: enCommon,
    library: enLibrary,
    downloads: enDownloads,
    recording: enRecording,
    transcript: enTranscript,
    settings: enSettings,
    ask: enAsk,
    errors: { ...errorMessages, ...enErrors },
  },
  pl: {
    common: plCommon,
    library: plLibrary,
    downloads: plDownloads,
    recording: plRecording,
    transcript: plTranscript,
    settings: plSettings,
    ask: plAsk,
    errors: plErrors,
  },
} satisfies Record<InterfaceLanguage, unknown>;
export const languageKey = "movo.language";

const i18n = createInstance();
void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    defaultNS: "common",
    ns: Object.keys(resources.en),
    supportedLngs: interfaceLanguages,
    fallbackLng: "en",
    load: "languageOnly",
    initAsync: false,
    detection: {
      order: typeof window === "undefined" ? [] : ["localStorage", "navigator"],
      lookupLocalStorage: languageKey,
      caches: [],
    },
    interpolation: { escapeValue: false },
  });

export const interfaceLanguage = (): InterfaceLanguage =>
  Schema.is(InterfaceLanguage)(i18n.resolvedLanguage) ? i18n.resolvedLanguage : "en";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "common";
    resources: typeof resources.en;
  }
}
export default i18n;

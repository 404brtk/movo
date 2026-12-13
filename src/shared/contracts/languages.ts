import { Schema } from "effect";

export const translationLanguages = [
  "ar",
  "bg",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "et",
  "fi",
  "fr",
  "he",
  "hi",
  "hr",
  "hu",
  "id",
  "it",
  "ja",
  "ko",
  "lt",
  "lv",
  "mt",
  "nl",
  "no",
  "pl",
  "pt",
  "ro",
  "ru",
  "sk",
  "sl",
  "sv",
  "th",
  "tr",
  "uk",
  "vi",
  "zh",
] as const;
export const TranslationLanguage = Schema.Literals(translationLanguages);
export type TranslationLanguage = typeof TranslationLanguage.Type;

export const interfaceLanguages = ["en", "pl"] as const;
export const InterfaceLanguage = Schema.Literals(interfaceLanguages);
export type InterfaceLanguage = typeof InterfaceLanguage.Type;

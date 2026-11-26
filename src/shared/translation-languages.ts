import { Schema } from "effect";
import { TranslationLanguage } from "./contracts/translations.ts";

const languageNames = new Intl.DisplayNames("en", { type: "language", fallback: "none" });

export const languageName = (language: TranslationLanguage) =>
  languageNames.of(language) ?? language;

export function detectedLanguage(language: string | null) {
  if (!language) return null;
  try {
    const code = new Intl.Locale(language).language;
    return Schema.is(TranslationLanguage)(code) ? code : null;
  } catch {
    return null;
  }
}

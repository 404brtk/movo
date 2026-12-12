import type { TranslationLanguage } from "../../shared/contracts/languages.ts";
import i18n from "../i18n.ts";

const names = new Map<string, Intl.DisplayNames>();

export function languageName(language: TranslationLanguage) {
  const locale = i18n.resolvedLanguage ?? i18n.language;
  let displayNames = names.get(locale);
  if (!displayNames) {
    displayNames = new Intl.DisplayNames(locale, { type: "language", fallback: "none" });
    names.set(locale, displayNames);
  }
  return displayNames.of(language) ?? language;
}

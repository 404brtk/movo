import { useState } from "react";
import { useTranslation } from "react-i18next";
import { languageKey } from "../i18n.ts";

export type LanguagePreference = "auto" | "pl" | "en";

function readPreference(): LanguagePreference {
  try {
    const value = localStorage.getItem(languageKey);
    if (value === "en" || value === "pl") return value;
  } catch {
    return "auto";
  }
  return "auto";
}

export function useLanguagePreference() {
  const { i18n } = useTranslation();
  const [preference, setPreference] = useState(readPreference);
  const [storageError, setStorageError] = useState(false);
  const choose = (next: LanguagePreference) => {
    try {
      if (next === "auto") localStorage.removeItem(languageKey);
      else localStorage.setItem(languageKey, next);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
    setPreference(next);
    void i18n.changeLanguage(next === "auto" ? undefined : next);
  };
  return { preference, choose, storageError };
}

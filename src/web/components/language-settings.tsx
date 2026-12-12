import { useState } from "react";
import { useTranslation } from "react-i18next";
import { languageKey } from "../i18n.ts";
import { SegmentedChoice } from "./segmented-choice.tsx";

function preference() {
  try {
    const value = localStorage.getItem(languageKey);
    if (value === "en" || value === "pl") return value;
  } catch {
    return "auto" as const;
  }
  return "auto" as const;
}

export function LanguageSettings() {
  const { t, i18n } = useTranslation("common");
  const [language, setLanguage] = useState(preference);
  const [storageError, setStorageError] = useState(false);
  return (
    <section className="mt-10 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-[17px]/6 font-semibold tracking-[-0.01em]">{t("language")}</h2>
      <SegmentedChoice
        label={t("language")}
        options={[
          ["auto", t("automatic")],
          ["pl", "Polski"],
          ["en", "English"],
        ]}
        value={language}
        onValueChange={(next) => {
          try {
            if (next === "auto") localStorage.removeItem(languageKey);
            else localStorage.setItem(languageKey, next);
            setStorageError(false);
          } catch {
            setStorageError(true);
          }
          setLanguage(next);
          void i18n.changeLanguage(next === "auto" ? undefined : next);
        }}
      />
      {storageError ? (
        <p role="alert" className="text-sm text-destructive">
          {t("storageError")}
        </p>
      ) : null}
    </section>
  );
}

import { useTranslation } from "react-i18next";
import { useLanguagePreference } from "../lib/language-preference.ts";
import { SegmentedChoice } from "./segmented-choice.tsx";

export function LanguageSettings() {
  const { t } = useTranslation("common");
  const { preference, choose, storageError } = useLanguagePreference();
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
        value={preference}
        onValueChange={choose}
      />
      {storageError ? (
        <p role="alert" className="text-sm text-destructive">
          {t("storageError")}
        </p>
      ) : null}
    </section>
  );
}

import { useTranslation } from "react-i18next";
import { primaryModifier } from "../lib/platform.ts";
import { Kbd } from "./ui/kbd.tsx";
import { Shortcut } from "./ui/shortcut.tsx";

export function EditorShortcuts() {
  const { t } = useTranslation("transcript");
  return (
    <span className="pointer-coarse:hidden">
      <Shortcut keys={`${primaryModifier}+Enter`} aria-hidden="false" /> {t("saveHint")}{" "}
      <Kbd>Esc</Kbd> {t("cancelHint")}
    </span>
  );
}

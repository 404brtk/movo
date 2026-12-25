import { useTranslation } from "react-i18next";
import { primaryModifier } from "../lib/platform.ts";
import { cn } from "../lib/utils.ts";
import { Shortcut } from "./ui/shortcut.tsx";

export function EditingShortcuts({
  multiline = false,
  className,
}: {
  multiline?: boolean;
  className?: string;
}) {
  const { t } = useTranslation("common");
  const actions = [
    { keys: multiline ? `${primaryModifier}+Enter` : "Enter", label: t("editing.save") },
    { keys: "Escape", label: t("editing.cancel") },
  ];
  return (
    <span
      className={cn(
        "inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground pointer-coarse:hidden",
        className,
      )}
    >
      {actions.map(({ keys, label }) => (
        <span key={keys} className="inline-flex items-center gap-1">
          <Shortcut keys={keys} aria-hidden="false" /> {label}
        </span>
      ))}
    </span>
  );
}

import { useTranslation } from "react-i18next";
import { useCopyText } from "../lib/use-copy-text.ts";
import { CopyButton } from "./copy-button.tsx";
import { TooltipProvider } from "./ui/tooltip.tsx";

export function CommandToCopy({ command, label }: { command: string; label?: string }) {
  const { t } = useTranslation("settings");
  const { state, copyText } = useCopyText(command, (value) => value);
  return (
    <>
      <div className="mt-2 flex items-center gap-2 rounded-md bg-muted py-1 ps-2.5 pe-1">
        <code
          key={command}
          className="ask-fade-in min-w-0 flex-1 font-mono text-xs wrap-anywhere select-all"
        >
          {command}
        </code>
        <TooltipProvider>
          <CopyButton
            label={label ?? t("copyCommand")}
            state={state}
            onCopy={() => void copyText()}
          />
        </TooltipProvider>
        <span aria-live="polite" className="sr-only">
          {state === "copied" ? t("copied") : ""}
        </span>
      </div>
      {state === "failed" ? (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {t("copyCommandFailed")}
        </p>
      ) : null}
    </>
  );
}

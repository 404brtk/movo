import { Cancel01Icon, Copy01Icon, MinusSignIcon, SquareIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { type ComponentProps, useRef } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/utils.ts";
import { useMaximizeButton, useMaximized, useWindowFocused } from "../lib/window-frame.ts";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip.tsx";

const glyphWhileInactive =
  "[&_button:not(:hover,[data-pointer=over],[data-pointer=pressed])_svg]:opacity-55";

const run = (action: Promise<void>) => void action.catch(reportError);

function CaptionButton({
  icon,
  iconSize = 15,
  danger = false,
  className,
  ...props
}: ComponentProps<"button"> & {
  icon: IconSvgElement;
  iconSize?: number;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn(
        "group/caption flex h-full w-9 cursor-default items-center justify-center outline-none [app-region:no-drag]",
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          "grid size-7 place-items-center rounded-[7px] text-muted-foreground transition-press group-focus-visible/caption:outline-2 group-focus-visible/caption:outline-offset-2 group-focus-visible/caption:outline-ring",
          danger
            ? "group-hover/caption:bg-destructive-tint group-hover/caption:text-destructive group-active/caption:bg-destructive-subtle"
            : "group-hover/caption:bg-muted group-hover/caption:text-foreground group-active/caption:bg-input/70 group-data-[pointer=over]/caption:bg-muted group-data-[pointer=over]/caption:text-foreground group-data-[pointer=pressed]/caption:bg-input/70 group-data-[pointer=pressed]/caption:text-foreground dark:group-hover/caption:bg-muted/50 dark:group-data-[pointer=over]/caption:bg-muted/50",
        )}
      >
        <HugeiconsIcon icon={icon} size={iconSize} aria-hidden="true" />
      </span>
    </button>
  );
}

function LabeledCaptionButton({
  label,
  ...props
}: ComponentProps<typeof CaptionButton> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<CaptionButton {...props} />} aria-label={label} />
      <TooltipContent side="bottom" sideOffset={-8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export function WindowControls() {
  const { t } = useTranslation("common");
  const maximizeButton = useRef<HTMLButtonElement>(null);
  const pointer = useMaximizeButton(maximizeButton);
  const maximized = useMaximized();
  const focused = useWindowFocused();
  const appWindow = getCurrentWindow();
  return (
    <TooltipProvider>
      <div className={cn("flex h-full", !focused && glyphWhileInactive)}>
        <LabeledCaptionButton
          label={t("window.minimize")}
          icon={MinusSignIcon}
          onClick={() => run(appWindow.minimize())}
        />
        <CaptionButton
          ref={maximizeButton}
          aria-label={maximized ? t("window.restore") : t("window.maximize")}
          data-pointer={pointer}
          icon={maximized ? Copy01Icon : SquareIcon}
          iconSize={13}
          onClick={() => run(appWindow.toggleMaximize())}
        />
        <LabeledCaptionButton
          label={t("window.close")}
          icon={Cancel01Icon}
          iconSize={16}
          danger
          className="w-[47px] justify-start pl-1"
          onClick={() => run(appWindow.close())}
        />
      </div>
    </TooltipProvider>
  );
}

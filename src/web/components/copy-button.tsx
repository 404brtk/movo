import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { cn } from "cn";
import type { CopyState } from "../lib/use-copy-text.ts";
import { Button } from "./ui/button.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";

const swapIconClass =
  "col-start-1 row-start-1 transition-[opacity,scale] duration-200 ease-(--ease-snappy)";
const hiddenIconClass = "opacity-0 motion-safe:scale-90";

export function CopyButton({
  label,
  state,
  onCopy,
}: {
  label: string;
  state: CopyState;
  onCopy: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon-sm" disabled={state === "copying"} />}
        aria-label={label}
        aria-busy={state === "copying" || undefined}
        onClick={onCopy}
      >
        <span className="grid">
          <HugeiconsIcon
            icon={Copy01Icon}
            aria-hidden="true"
            className={cn(swapIconClass, state === "copied" && hiddenIconClass)}
          />
          <HugeiconsIcon
            icon={Tick02Icon}
            aria-hidden="true"
            className={cn(swapIconClass, "text-success", state !== "copied" && hiddenIconClass)}
          />
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

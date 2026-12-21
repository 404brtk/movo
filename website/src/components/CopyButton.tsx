import { useEffect, useState } from "react";
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Icon } from "./Icon";

export function CopyButton({
  getText,
  label,
  copiedLabel,
  failedLabel,
  resetKey,
  className,
  size = "icon",
  standalone = true,
}: {
  getText: () => string;
  label: string;
  copiedLabel: string;
  failedLabel: string;
  resetKey?: string | number;
  className?: string;
  size?: "icon" | "icon-sm";
  standalone?: boolean;
}) {
  const [copied, setCopied] = useState<{ ok: boolean; key: string | number | undefined }>();
  const status = copied?.key === resetKey ? copied : undefined;

  useEffect(() => {
    if (!copied) return undefined;
    const delay = copied.key === resetKey ? 1600 : 0;
    const timer = setTimeout(() => setCopied(undefined), delay);
    return () => clearTimeout(timer);
  }, [copied, resetKey]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(getText());
      setCopied({ ok: true, key: resetKey });
    } catch {
      setCopied({ ok: false, key: resetKey });
    }
  }

  const control = (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button variant="ghost" size={size} className={cn(className, status?.ok && "done")} />
          }
          aria-label={label}
          onClick={() => void copy()}
        >
          <span className="swap">
            <Icon icon={Copy01Icon} />
            <Icon icon={Tick02Icon} />
          </span>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <output className="sr">{status && (status.ok ? copiedLabel : failedLabel)}</output>
    </>
  );

  return standalone ? <TooltipProvider>{control}</TooltipProvider> : control;
}

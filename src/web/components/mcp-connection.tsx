import { ArrowDown01Icon, McpServerIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/utils.ts";
import { Row } from "./ask-settings.tsx";
import { CommandToCopy } from "./command-to-copy.tsx";
import { openChevron } from "./menu-icon.tsx";
import { ProviderLogo } from "./provider-logo.tsx";
import { SegmentedChoice } from "./segmented-choice.tsx";
import { Button } from "./ui/button.tsx";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible.tsx";

const origin = import.meta.env.DEV ? import.meta.env.MOVO_DEV_ORIGIN : window.location.origin;
const endpoint = new URL("/mcp", origin).href;
const commands = {
  claude: `claude mcp add --transport http movo ${endpoint}`,
  codex: `codex mcp add movo --url ${endpoint}`,
  antigravity: `agy mcp add movo ${endpoint}`,
};

const clients = [
  ["claude", "Claude Code"],
  ["codex", "Codex"],
  ["antigravity", "Antigravity"],
] as const;

function revealSetup(element: HTMLDivElement | null) {
  if (!element) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
}

function McpSetup({ collapsible }: { collapsible: boolean }) {
  const { t } = useTranslation("settings");
  const [client, setClient] = useState<keyof typeof commands>("claude");

  return (
    <div
      data-mcp-setup=""
      className={cn(
        "@container pt-3",
        collapsible &&
          "transition-[translate,filter] duration-[220ms] ease-snappy in-data-ending-style:-translate-y-1 in-data-ending-style:blur-[2px] in-data-ending-style:duration-[160ms] in-data-starting-style:-translate-y-1.5 in-data-starting-style:blur-[2px] motion-reduce:transition-none motion-reduce:in-data-ending-style:translate-y-0 motion-reduce:in-data-ending-style:blur-none motion-reduce:in-data-starting-style:translate-y-0 motion-reduce:in-data-starting-style:blur-none",
      )}
    >
      <SegmentedChoice
        label={t("mcp.client")}
        size="sm"
        options={clients.map(
          ([id, name]) =>
            [
              id,
              <>
                <ProviderLogo kind={id} className="size-4" />
                <span className={id !== client ? "@max-[22rem]:sr-only" : undefined}>{name}</span>
              </>,
            ] as const,
        )}
        value={client}
        onValueChange={setClient}
      />
      <p className="mt-3 text-xs/[18px] text-muted-foreground">{t("mcp.terminal")}</p>
      <CommandToCopy command={commands[client]} label={t("mcp.copyCommand")} />
      <p className="mt-2 text-xs/[18px] text-pretty text-muted-foreground">{t("mcp.access")}</p>
    </div>
  );
}

export function McpConnection({
  collapsible = false,
  className,
}: {
  collapsible?: boolean;
  className?: string;
}) {
  const { t } = useTranslation("settings");
  const [open, setOpen] = useState(false);
  const revealed = useRef(false);
  const icon = (
    <HugeiconsIcon
      icon={McpServerIcon}
      size={20}
      aria-hidden="true"
      className="text-muted-foreground"
    />
  );

  if (!collapsible)
    return (
      <ul className={cn("mt-2", className)}>
        <Row icon={icon} title={t("mcp.title")} description={t("mcp.description")}>
          <McpSetup collapsible={false} />
        </Row>
      </ul>
    );

  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        if (next) revealed.current = false;
        setOpen(next);
      }}
    >
      <ul className={cn("mt-5", className)}>
        <Row
          icon={icon}
          title={t("mcp.title")}
          description={t("mcp.description")}
          trailing={
            <div className="max-sm:basis-full max-sm:ps-11">
              <CollapsibleTrigger render={<Button variant="outline" size="sm" className="pr-2" />}>
                {open ? t("mcp.hide") : t("mcp.show")}
                <HugeiconsIcon
                  icon={ArrowDown01Icon}
                  size={14}
                  data-icon="inline-end"
                  aria-hidden="true"
                  className={cn("text-muted-foreground", openChevron)}
                />
              </CollapsibleTrigger>
            </div>
          }
        >
          <CollapsibleContent
            className="scroll-mb-24"
            onTransitionEnd={(event) => {
              if (!open || revealed.current || event.target !== event.currentTarget) return;
              if (event.propertyName !== "height" && event.propertyName !== "opacity") return;
              revealed.current = true;
              revealSetup(event.currentTarget);
            }}
          >
            <McpSetup collapsible />
          </CollapsibleContent>
        </Row>
      </ul>
    </Collapsible>
  );
}

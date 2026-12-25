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

function revealSetup(element: HTMLDivElement | null, instant: boolean) {
  if (!element) return;
  const reduced = instant || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
}

function McpSetup({ openedByPointer }: { openedByPointer: boolean }) {
  const { t } = useTranslation("settings");
  const [client, setClient] = useState<keyof typeof commands>("claude");

  return (
    <div
      data-mcp-setup=""
      className={cn(
        "@container pt-3",
        openedByPointer &&
          "transition-[translate] duration-[220ms] ease-snappy in-data-ending-style:-translate-y-1 in-data-ending-style:duration-[160ms] in-data-starting-style:-translate-y-1.5 motion-reduce:transition-none motion-reduce:in-data-ending-style:translate-y-0 motion-reduce:in-data-starting-style:translate-y-0",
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
                <ProviderLogo kind={id} active={id === client} className="size-4" />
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

const disclosurePanelClassName =
  "-mx-1 -mb-1 h-(--collapsible-panel-height) scroll-mb-24 overflow-hidden px-1 pb-1 transition-[height,opacity] duration-[220ms] ease-snappy data-ending-style:h-0 data-ending-style:opacity-0 data-ending-style:duration-[160ms] data-starting-style:h-0 data-starting-style:opacity-0 motion-reduce:transition-opacity motion-reduce:duration-150 motion-reduce:data-ending-style:h-auto motion-reduce:data-starting-style:h-auto";

export function McpConnection({ collapsible = false }: { collapsible?: boolean }) {
  const { t } = useTranslation("settings");
  const [open, setOpen] = useState(false);
  const [openedByPointer, setOpenedByPointer] = useState(false);
  const scrolledIntoView = useRef(false);
  const rowProps = {
    icon: (
      <HugeiconsIcon
        icon={McpServerIcon}
        size={20}
        aria-hidden="true"
        className="text-muted-foreground"
      />
    ),
    title: t("mcp.title"),
    description: t("mcp.description"),
  };

  if (!collapsible)
    return (
      <ul className="mt-2">
        <Row {...rowProps}>
          <McpSetup openedByPointer={false} />
        </Row>
      </ul>
    );

  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        if (next) scrolledIntoView.current = false;
        setOpen(next);
      }}
    >
      <ul className="@container mt-5">
        <Row
          {...rowProps}
          trailing={
            <div className="@max-[28rem]:basis-full @max-[28rem]:ps-11">
              <CollapsibleTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    className="pr-2"
                    onPointerDown={() => setOpenedByPointer(true)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") setOpenedByPointer(false);
                    }}
                    onClick={(event) => {
                      if (event.detail === 0) setOpenedByPointer(false);
                    }}
                  />
                }
              >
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
            ref={(element) => {
              if (!openedByPointer && open && element && !scrolledIntoView.current) {
                scrolledIntoView.current = true;
                revealSetup(element, true);
              }
            }}
            className={openedByPointer ? disclosurePanelClassName : "scroll-mb-24"}
            onTransitionEnd={(event) => {
              if (
                !openedByPointer ||
                !open ||
                scrolledIntoView.current ||
                event.target !== event.currentTarget
              )
                return;
              if (event.propertyName !== "height" && event.propertyName !== "opacity") return;
              scrolledIntoView.current = true;
              revealSetup(event.currentTarget, false);
            }}
          >
            <McpSetup openedByPointer={openedByPointer} />
          </CollapsibleContent>
        </Row>
      </ul>
    </Collapsible>
  );
}

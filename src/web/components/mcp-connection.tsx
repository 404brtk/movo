import { McpServerIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Row } from "./ask-settings.tsx";
import { CommandToCopy } from "./command-to-copy.tsx";
import { ProviderLogo } from "./provider-logo.tsx";
import { SegmentedChoice } from "./segmented-choice.tsx";
import { Button } from "./ui/button.tsx";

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
  element?.scrollIntoView({ block: "nearest" });
}

function McpSetup({ onboarding }: { onboarding: boolean }) {
  const { t } = useTranslation("settings");
  const [client, setClient] = useState<keyof typeof commands>("claude");

  return (
    <div
      data-mcp-setup=""
      ref={onboarding ? revealSetup : undefined}
      className="@container mt-3 scroll-mb-24"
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
      <CommandToCopy key={client} command={commands[client]} label={t("mcp.copyCommand")} />
      <p className="mt-2 text-xs/[18px] text-pretty text-muted-foreground">{t("mcp.access")}</p>
    </div>
  );
}

export function McpConnection({ onboarding = false }: { onboarding?: boolean }) {
  const { t } = useTranslation("settings");
  const [open, setOpen] = useState(!onboarding);
  return (
    <ul className={onboarding ? "mt-5" : "mt-2"}>
      <Row
        icon={
          <HugeiconsIcon
            icon={McpServerIcon}
            size={20}
            aria-hidden="true"
            className="text-muted-foreground"
          />
        }
        title={t("mcp.title")}
        description={t("mcp.description")}
        trailing={
          onboarding ? (
            <div className="max-sm:basis-full max-sm:ps-11">
              <Button
                variant="outline"
                size="sm"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
              >
                {open ? t("mcp.hide") : t("mcp.show")}
              </Button>
            </div>
          ) : null
        }
      >
        {open ? <McpSetup onboarding={onboarding} /> : null}
      </Row>
    </ul>
  );
}

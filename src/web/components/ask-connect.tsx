import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { InformationCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { providerKinds } from "../../shared/contracts/ask.ts";
import { localServersOptions } from "../lib/api.ts";
import { cn } from "../lib/utils.ts";
import {
  AnotherServer,
  DetectedRow,
  GroupHeading,
  NoServerFound,
  ProviderRow,
} from "./ask-settings.tsx";
import { McpConnection } from "./mcp-connection.tsx";
import { Spinner } from "./spinner.tsx";

export function AskConnect({
  purpose = "ask",
  headed = true,
  headingLevel = "h3",
  mcp = purpose === "ask",
  otherServer = false,
}: {
  purpose?: "ask" | "translation";
  headed?: boolean;
  headingLevel?: "h2" | "h3";
  mcp?: boolean;
  otherServer?: boolean;
}) {
  const { t } = useTranslation("ask");

  const local = useQuery(localServersOptions);
  const servers = local.data ?? [];
  const Heading = headingLevel;
  const groupLevel = headed ? (headingLevel === "h2" ? "h3" : "h4") : "h2";
  return (
    <div className="flex min-h-full flex-col">
      {headed ? (
        <>
          <Heading className="text-[17px]/6 font-semibold tracking-[-0.01em]">
            {t("connectModel")}
          </Heading>
          <p className="mt-1 text-[13px]/5 text-pretty text-muted-foreground">
            {purpose === "translation" ? t("connectForTranslation") : t("connectForAsk")}
          </p>
        </>
      ) : null}
      <GroupHeading
        as={groupLevel}
        className={headed ? "mt-6" : "mt-0"}
        title={t("localModels")}
        description={t("localBenefit")}
      />
      {local.isPending ? (
        <p className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
          <Spinner /> {t("findingModels")}
        </p>
      ) : (
        <ul>
          {servers.length === 0 ? (
            <NoServerFound />
          ) : (
            servers.map((server) => <DetectedRow key={server.baseUrl} server={server} />)
          )}
          {otherServer ? <AnotherServer /> : null}
        </ul>
      )}
      <GroupHeading
        as={groupLevel}
        className={headed ? "mt-6" : "mt-8"}
        title={t("withKey")}
        description={t("cloudDescription")}
      />
      <ul>
        {providerKinds.map((kind) => (
          <ProviderRow key={kind} kind={kind} />
        ))}
      </ul>
      <div className={cn(headed ? "mt-auto pt-4" : "mt-6")}>
        <PrivacyNote>
          {purpose === "translation" ? t("translationPrivacy") : t("askPrivacy")}
        </PrivacyNote>
        {mcp ? <McpConnection collapsible /> : null}
      </div>
    </div>
  );
}

export function PrivacyNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2.5 rounded-xl bg-subtle px-3.5 py-3 text-xs/[18px] text-muted-foreground">
      <HugeiconsIcon
        icon={InformationCircleIcon}
        size={15}
        aria-hidden="true"
        className="mt-px shrink-0"
      />
      {children}
    </p>
  );
}

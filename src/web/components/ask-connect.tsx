import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { InformationCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { providerKinds } from "../../shared/contracts/ask.ts";
import { localServersOptions } from "../lib/api.ts";
import { DetectedRow, GroupHeading, NoServerFound, ProviderRow } from "./ask-settings.tsx";
import { Spinner } from "./spinner.tsx";

export function AskConnect({ purpose = "ask" }: { purpose?: "ask" | "translation" }) {
  const { t } = useTranslation("ask");

  const local = useQuery(localServersOptions);
  const servers = local.data ?? [];
  return (
    <div className="flex min-h-full flex-col">
      <h3 className="text-[17px]/6 font-semibold tracking-[-0.01em]">{t("connectModel")}</h3>
      <p className="mt-1 text-[13px]/5 text-pretty text-muted-foreground">
        {purpose === "translation" ? t("connectForTranslation") : t("connectForAsk")}
      </p>
      <GroupHeading
        as="h4"
        className="mt-6"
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
        </ul>
      )}
      <GroupHeading
        as="h4"
        className="mt-6"
        title={t("withKey")}
        description={t("cloudDescription")}
      />
      <ul>
        {providerKinds.map((kind) => (
          <ProviderRow key={kind} kind={kind} />
        ))}
      </ul>
      <div className="mt-auto pt-4">
        <PrivacyNote>
          {purpose === "translation" ? t("translationPrivacy") : t("askPrivacy")}
        </PrivacyNote>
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

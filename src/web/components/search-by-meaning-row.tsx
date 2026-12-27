import { useTranslation } from "react-i18next";
import { jobError } from "../lib/errors.ts";
import { useId, type ReactNode } from "react";
import { AiSearchIcon } from "@hugeicons/core-free-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ModelStatus } from "../../shared/contracts/models.ts";
import type { SearchByMeaningStatus } from "../../shared/contracts/search-by-meaning.ts";
import {
  chooseSearchByMeaning,
  mediaListKey,
  modelsOptions,
  searchByMeaningOptions,
} from "../lib/api.ts";
import { formatBytes } from "../lib/format.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { ModelActions, ModelDetails, useModelInstallation } from "./model-installation.tsx";
import { Button } from "./ui/button.tsx";
import { Collapsible } from "./ui/collapsible.tsx";
import { Progress } from "./ui/progress.tsx";
import { Switch } from "./ui/switch.tsx";

function IndexProgress({
  status,
  onRetry,
  retrying,
}: {
  status: SearchByMeaningStatus;
  onRetry: () => void;
  retrying: boolean;
}): ReactNode {
  const { t } = useTranslation("settings");

  if (status.error)
    return (
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span role="alert" className="wrap-anywhere text-destructive">
          {jobError(status.error)}
        </span>
        <Button variant="outline" size="sm" disabled={retrying} onClick={onRetry}>
          {t("tryAgain")}
        </Button>
      </span>
    );
  if (status.total === 0) return t("indexingNew");
  if (status.indexed === status.total)
    return status.total === 1 ? t("indexedOne") : t("indexedAll", { total: status.total });
  return (
    <>
      <Progress
        aria-label={t("indexing")}
        value={status.indexed}
        max={status.total}
        className="mt-1 mb-1.5 block"
      />
      <p className="tabular-nums">
        {t("preparing", { indexed: status.indexed, count: status.total })}
      </p>
    </>
  );
}

export function SearchByMeaningRow({ model }: { model: ModelStatus }) {
  const { t } = useTranslation("settings");

  const headingId = useId();
  const descriptionId = useId();
  const queryClient = useQueryClient();
  const status = useQuery(searchByMeaningOptions);
  const installation = useModelInstallation(model);
  const choice = useMutation({
    mutationFn: chooseSearchByMeaning,
    onSuccess: (updated) => {
      queryClient.setQueryData(searchByMeaningOptions.queryKey, updated);
      void queryClient.invalidateQueries({ queryKey: modelsOptions.queryKey });
      void queryClient.invalidateQueries({ queryKey: mediaListKey });
    },
  });
  const enabled = choice.isPending ? choice.variables.enabled : status.data?.enabled;
  const ready = model.state === "ready" && !installation.busy;
  const note = installation.busy ? (
    t("indexingNote")
  ) : model.state === "missing" ? (
    t("downloadSearch", { name: model.name })
  ) : ready && enabled && status.data ? (
    <IndexProgress
      status={status.data}
      retrying={choice.isPending}
      onRetry={() => choice.mutate({ enabled: true })}
    />
  ) : null;
  return (
    <li aria-labelledby={headingId} className="py-3">
      <Collapsible>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <span className="w-[30px] shrink-0 self-start pt-px">
            <AccentIcon icon={AiSearchIcon} size={20} />
          </span>
          <div className="min-w-[200px] flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 id={headingId} className="text-[13.5px]/[normal] font-medium">
                {t("searchByMeaning")}
              </h3>
              <span className="inline-flex h-4 items-center rounded-[4px] bg-primary/10 px-[5px] text-[11px]/4 font-medium text-primary-strong">
                {t("experimental")}
              </span>
            </div>
            <p
              id={descriptionId}
              className="mt-px text-xs/[18px] text-pretty text-muted-foreground tabular-nums"
            >
              {t(model.id)} · {formatBytes(model.bytes)}
            </p>
          </div>
          <ModelActions
            model={model}
            title={t("searchByMeaning")}
            installation={installation}
            downloadLabel={t("downloadModel")}
            subject={model.name}
            download={{ start: () => choice.mutate({ enabled: true }), pending: choice.isPending }}
            readyControl={
              <Switch
                checked={enabled ?? false}
                disabled={choice.isPending || !status.data}
                aria-labelledby={headingId}
                aria-describedby={descriptionId}
                onCheckedChange={(checked) => choice.mutate({ enabled: checked })}
              />
            }
          />
        </div>
        <ModelDetails
          model={model}
          title={t("searchByMeaning")}
          installation={installation}
          note={note}
          className="pl-11"
        />
        {status.error || choice.error ? (
          <p role="alert" className="mt-2 pl-11 text-xs/[18px] wrap-anywhere text-destructive">
            {(choice.error ?? status.error)?.message}
          </p>
        ) : null}
      </Collapsible>
    </li>
  );
}

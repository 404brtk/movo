import { useTranslation } from "react-i18next";
import i18n from "../i18n.ts";
import { jobError } from "../lib/errors.ts";
import type { ReactNode } from "react";
import { ArrowDown01Icon, Download04Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { activeModelPhases, type ModelStatus } from "../../shared/contracts/models.ts";
import { cancelModelInstallation, installModel, modelsOptions } from "../lib/api.ts";
import { formatByteProgress, formatBytes } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";
import { PackageLink } from "./package-link.tsx";
import { Spinner } from "./spinner.tsx";
import { StatusIndicator } from "./status-indicator.tsx";
import { Button } from "./ui/button.tsx";
import { CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible.tsx";
import { Progress } from "./ui/progress.tsx";

const missingLabels = {
  idle: "missing",
  checking: "missing",
  downloading: "missing",
  verifying: "missing",
  complete: "missing",
  failed: "downloadFailed",
  cancelled: "cancelled",
  interrupted: "interrupted",
} as const satisfies Record<ModelStatus["installation"]["phase"], string>;

const weightsLabels = {
  busy: "cacheBusy",
  ready: "cacheReady",
  missing: "cacheMissing",
  broken: "cacheBroken",
} as const satisfies Record<ModelStatus["state"] | "busy", string>;

export function useModelInstallation(model: ModelStatus) {
  const models = useQuery(modelsOptions);
  const queryClient = useQueryClient();
  const action = useMutation({
    mutationFn: (cancel: boolean) =>
      cancel ? cancelModelInstallation(model.id) : installModel(model.id),
    onSuccess: (updated) =>
      queryClient.setQueryData(
        modelsOptions.queryKey,
        (current) =>
          current && {
            ...current,
            models: current.models.map((entry) => (entry.id === updated.id ? updated : entry)),
          },
      ),
  });
  const { phase, error } = model.installation;
  const ready = model.state === "ready";
  return {
    action,
    busy: activeModelPhases.includes(phase),
    failure: model.message
      ? jobError(model.message)
      : ready
        ? null
        : (action.error?.message ?? (error ? jobError(error) : null)),
    checking: models.isRefetching && !activeModelPhases.includes(phase),
    checkAgain: () => {
      action.reset();
      void models.refetch();
    },
  };
}

type ModelInstallation = ReturnType<typeof useModelInstallation>;

function CheckAgainButton({
  model,
  installation,
}: {
  model: ModelStatus;
  installation: ModelInstallation;
}) {
  const { t } = useTranslation("settings");

  const { checking, action, checkAgain } = installation;
  return (
    <Button
      variant={model.state === "broken" ? "outline" : "ghost"}
      size="sm"
      aria-busy={checking}
      disabled={checking || action.isPending}
      onClick={checkAgain}
    >
      {checking ? <Spinner /> : null}
      {checking ? t("checking") : t("checkAgain")}
    </Button>
  );
}

export function ModelActions({
  model,
  title,
  installation,
  downloadLabel,
  subject,
  download,
  readyControl,
}: {
  model: ModelStatus;
  title: string;
  installation: ModelInstallation;
  downloadLabel: string;
  subject?: string;
  download?: { start: () => void; pending: boolean };
  readyControl?: ReactNode;
}) {
  const { t } = useTranslation("settings");

  const named = (label: string) => (subject ? `${label} ${subject}` : undefined);
  const { action, busy } = installation;
  const { phase } = model.installation;
  const retry = phase === "failed" || phase === "interrupted";
  const starting = download?.pending ?? action.isPending;
  return (
    <div className="ml-auto flex items-center gap-2 text-[12.5px]/[normal] tabular-nums">
      {readyControl && model.state === "ready" && !busy ? (
        readyControl
      ) : (
        <output className="flex">
          {busy ? (
            <span className="font-medium">
              {t(
                phase === "checking"
                  ? "checkingCache"
                  : phase === "downloading"
                    ? "downloadingModel"
                    : "verifying",
              )}
            </span>
          ) : model.state === "ready" ? (
            <StatusIndicator tone="success">{t("installed")}</StatusIndicator>
          ) : model.state === "broken" ? (
            <StatusIndicator tone="warning">{t("needsRepair")}</StatusIndicator>
          ) : (
            <span className="font-medium">{t(missingLabels[phase])}</span>
          )}
        </output>
      )}
      {busy ? (
        <Button
          variant="ghost"
          size="sm"
          aria-busy={action.isPending}
          aria-label={named(t("cancel"))}
          disabled={action.isPending}
          onClick={() => action.mutate(true)}
        >
          {action.isPending ? <Spinner /> : null}
          {action.isPending ? t("cancelling") : t("cancel")}
        </Button>
      ) : model.state === "missing" ? (
        <Button
          size="sm"
          aria-busy={starting}
          aria-label={named(retry ? t("retryDownload") : downloadLabel)}
          disabled={starting}
          onClick={download?.start ?? (() => action.mutate(false))}
        >
          {starting ? (
            <Spinner />
          ) : (
            <HugeiconsIcon icon={Download04Icon} data-icon="inline-start" aria-hidden="true" />
          )}
          {starting ? t("starting") : retry ? t("retryDownload") : downloadLabel}
        </Button>
      ) : model.state === "broken" ? (
        <CheckAgainButton model={model} installation={installation} />
      ) : null}
      <CollapsibleTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="group -mr-1.5 aria-expanded:bg-transparent aria-expanded:text-muted-foreground aria-expanded:hover:bg-muted aria-expanded:hover:text-foreground"
          />
        }
        aria-label={t("details", { title })}
      >
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          aria-hidden="true"
          className="transition-transform duration-150 ease-snappy group-data-panel-open:rotate-180"
        />
      </CollapsibleTrigger>
    </div>
  );
}

export function ModelDetails({
  model,
  title,
  installation,
  note,
  className,
}: {
  model: ModelStatus;
  title: string;
  installation: ModelInstallation;
  note: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation("settings");

  const languageNames = new Intl.DisplayNames(i18n.language, { type: "language" });
  const { busy, failure } = installation;
  const { phase, downloadedBytes } = model.installation;
  const [firstPart] = model.parts;
  const sharedSource = model.parts.every((part) => part.sourceUrl === firstPart?.sourceUrl)
    ? firstPart
    : undefined;
  return (
    <div className={cn("text-xs/[18px]", className)}>
      {busy && phase !== "checking" ? (
        <>
          <Progress
            aria-label={t("downloadLabel", { title })}
            value={downloadedBytes}
            max={model.bytes}
            className="mt-2.5 block"
          />
          <p className="mt-1.5 text-muted-foreground tabular-nums">
            {formatByteProgress(downloadedBytes, model.bytes)}
          </p>
        </>
      ) : null}
      {failure ? (
        <p role="alert" className="mt-2 wrap-anywhere text-destructive">
          {failure}
        </p>
      ) : null}
      {note ? <div className="mt-1.5 text-pretty text-muted-foreground">{note}</div> : null}
      <CollapsibleContent>
        <dl className="mt-2.5 grid grid-cols-[76px_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted-foreground">{t("size")}</dt>
          <dd className="tabular-nums">{formatBytes(model.bytes)}</dd>
          {model.parts.length > 1 ? (
            <>
              <dt className="text-muted-foreground">{t("includes")}</dt>
              <dd>
                <ul className={cn(sharedSource === undefined && "space-y-1")}>
                  {model.parts.map((part) => (
                    <li key={part.name}>
                      {sharedSource === undefined ? (
                        <PackageLink href={part.sourceUrl} label={part.name} />
                      ) : part.role === "tokenizer" ||
                        part.role === "tokenizerConfig" ||
                        part.role === "searchData" ? (
                        t(part.role)
                      ) : (
                        part.name
                      )}{" "}
                      {sharedSource === undefined ? (
                        <span className="block text-muted-foreground tabular-nums">
                          {part.license} · {formatBytes(part.bytes)}
                        </span>
                      ) : (
                        <span className="whitespace-nowrap text-muted-foreground tabular-nums">
                          · {formatBytes(part.bytes)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </dd>
            </>
          ) : null}
          {sharedSource ? (
            <>
              <dt className="text-muted-foreground">{t("license")}</dt>
              <dd>{sharedSource.license}</dd>
            </>
          ) : null}
          {model.languages.length > 0 ? (
            <>
              <dt className="text-muted-foreground">{t("languages")}</dt>
              <dd className="text-pretty">
                {model.languages
                  .map((language) => languageNames.of(language) ?? language)
                  .join(", ")}
              </dd>
            </>
          ) : null}
          {sharedSource ? (
            <>
              <dt className="text-muted-foreground">{t("source")}</dt>
              <dd>
                <PackageLink href={sharedSource.sourceUrl} label={t("modelSource")} />
              </dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">{t("weights")}</dt>
          <dd className="flex flex-wrap items-center gap-x-1">
            <span>{t(weightsLabels[busy ? "busy" : model.state])}</span>
            {busy || model.state === "broken" ? null : (
              <span className="-my-1.5">
                <CheckAgainButton model={model} installation={installation} />
              </span>
            )}
          </dd>
        </dl>
      </CollapsibleContent>
    </div>
  );
}

import { useTranslation } from "react-i18next";
import { jobError } from "../lib/errors.ts";
import i18n from "../i18n.ts";
import { type RefObject, useEffect, useId, useState } from "react";
import { Download04Icon, ArrowDown01Icon, ArrowUpRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  type QueryKey,
  type UseQueryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  activeInstallationPhases,
  type ToolAvailability,
  type ToolDownload,
  type ToolInstallation,
} from "../../shared/contracts/media-tools.ts";
import { formatBytes, formatToolVersion } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { Spinner } from "./spinner.tsx";
import { StatusIndicator } from "./status-indicator.tsx";
import { Button } from "./ui/button.tsx";
import { Progress, ProgressLabel, ProgressValue } from "./ui/progress.tsx";

const sourceLabels = {
  managed: "managedCopy",
  system: "systemCopy",
  configured: "configuredPath",
} as const;

function describeReadyTools(tools: Record<string, ToolAvailability>) {
  const ready = Object.entries(tools).flatMap(([label, tool]) =>
    tool.state === "ready" ? [{ label, tool }] : [],
  );
  const versions = new Intl.ListFormat(i18n.language).format(
    ready.map(({ label, tool }) =>
      ready.length > 1
        ? `${label} ${formatToolVersion(tool.version)}`
        : formatToolVersion(tool.version),
    ),
  );
  const source = ready[0]?.tool.source;
  return source ? `${versions} · ${i18n.t(`settings:${sourceLabels[source]}`)}` : versions;
}

function PackageLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 rounded-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {label}
      <HugeiconsIcon icon={ArrowUpRight01Icon} size={12} aria-hidden="true" />
    </a>
  );
}

function PackageDetails({ download }: { download: ToolDownload }) {
  const { t } = useTranslation("settings");
  return (
    <dl className="mb-3 grid grid-cols-[76px_1fr] gap-x-3 gap-y-1">
      <dt className="text-muted-foreground">{t("toolVersion")}</dt>
      <dd>{download.version}</dd>
      <dt className="text-muted-foreground">{t("license")}</dt>
      <dd>
        <PackageLink
          href={
            download.license === "LGPL"
              ? "https://www.gnu.org/licenses/lgpl.html"
              : "https://www.gnu.org/licenses/gpl-3.0.html"
          }
          label={download.license}
        />
      </dd>
      <dt className="text-muted-foreground">{t("source")}</dt>
      <dd>
        <PackageLink href={download.sourceUrl} label={download.provider} />
      </dd>
    </dl>
  );
}

export function ToolSetup<
  Status extends { download: ToolDownload | null; installation: ToolInstallation },
  Key extends QueryKey,
>({
  icon,
  title,
  readyTitle,
  name,
  description,
  options,
  install: installTools,
  tools: selectTools,
  manualSetup,
  readyMessage,
  returnFocus,
  onClose,
  className,
}: {
  icon: IconSvgElement;
  title: string;
  readyTitle: string;
  name: string;
  description: string;
  options: UseQueryOptions<Status, Error, Status, Key>;
  install: () => Promise<Status>;
  tools: (status: Status) => Record<string, ToolAvailability>;
  manualSetup: string;
  readyMessage: string;
  returnFocus?: RefObject<HTMLElement | null> | undefined;
  onClose: (() => void) | undefined;
  className?: string | undefined;
}) {
  const { t } = useTranslation("settings");

  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const queryClient = useQueryClient();
  const query = useQuery(options);
  const install = useMutation({
    mutationFn: installTools,
    onSuccess: (status) => queryClient.setQueryData<Status>(options.queryKey, status),
  });
  const status = query.data;
  const selected = status ? selectTools(status) : {};
  const tools = Object.entries(selected);

  const ready = tools.length > 0 && tools.every(([, tool]) => tool.state === "ready");
  const busy =
    !ready &&
    (install.isPending || activeInstallationPhases.includes(status?.installation.phase ?? ""));
  const brokenMessages = tools.flatMap(([, tool]) =>
    tool.state === "broken" ? [jobError(tool.message)] : [],
  );
  const configuredError = tools.some(
    ([, tool]) => tool.state === "broken" && tool.source === "configured",
  );
  const failure =
    query.error?.message ??
    (ready
      ? null
      : (install.error?.message ??
        (status?.installation.error ? jobError(status.installation.error) : null)));
  const download = ready || configuredError ? null : status?.download;
  const phase = status?.installation.phase;
  const announcement =
    phase === "downloading"
      ? t("downloadingTool", { name })
      : phase === "verifying"
        ? t("verifying")
        : phase === "extracting"
          ? t("installingTool", { name })
          : phase === "validating"
            ? t("checkingTool", { name })
            : ready
              ? readyMessage
              : "";

  useEffect(() => {
    if (ready && returnFocus && document.activeElement === document.body)
      returnFocus.current?.focus();
  }, [ready, returnFocus]);
  if (ready && returnFocus) return null;

  const settings = !onClose;
  const hasReadyTool = tools.some(([, tool]) => tool.state === "ready");
  const detailsId = id + "-details";
  const canInstall = download && !query.isLoadingError;
  const showManual = !!status && !ready && !download;
  const actionLabel = busy
    ? t("downloading")
    : failure
      ? t("retryDownload")
      : brokenMessages.length
        ? t("repairTool", { name })
        : t("downloadTool", { name });
  return (
    <section aria-labelledby={id} className={cn("w-full text-left", className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={cn("shrink-0", settings ? "w-8" : "w-[18px]")}>
          <AccentIcon icon={icon} size={settings ? 20 : 18} />
        </span>
        <div className="min-w-[min(calc(100%_-_3rem),12rem)] flex-1">
          <h2 id={id} className="text-[13.5px]/[normal] font-medium">
            {ready && !settings ? readyTitle : title}
          </h2>
          <p className="mt-px text-xs/[normal] text-muted-foreground">
            {ready
              ? settings
                ? description + " · " + describeReadyTools(selected)
                : readyMessage
              : description}
            {download ? " · " + formatBytes(download.bytes) : null}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {ready ? (
            settings ? (
              <StatusIndicator tone="success">{t("ready")}</StatusIndicator>
            ) : (
              <Button variant="ghost" size="sm" onClick={onClose}>
                {t("close")}
              </Button>
            )
          ) : null}
          {query.isLoadingError || showManual ? (
            <Button
              variant="outline"
              size="sm"
              disabled={query.isFetching}
              onClick={() => {
                install.reset();
                void query.refetch();
              }}
            >
              {query.isLoadingError ? t("tryAgain") : t("checkAgain")}
            </Button>
          ) : null}
          {showManual && onClose ? (
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t("notNow")}
            </Button>
          ) : null}
          {canInstall ? (
            <>
              {settings && !busy ? (
                <span className="text-xs">
                  {brokenMessages.length ? t("needsRepair") : t("missing")}
                </span>
              ) : null}
              <Button
                size="sm"
                aria-label={actionLabel}
                aria-busy={busy}
                disabled={busy}
                onClick={() => install.mutate()}
              >
                {busy ? (
                  <Spinner />
                ) : (
                  <HugeiconsIcon
                    icon={Download04Icon}
                    data-icon="inline-start"
                    aria-hidden="true"
                  />
                )}
                {busy || failure || brokenMessages.length ? actionLabel : t("download")}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="aria-expanded:bg-transparent aria-expanded:hover:bg-muted"
                aria-controls={detailsId}
                aria-expanded={expanded}
                aria-label={t("details", { title })}
                onClick={(event) => {
                  setKeyboard(event.detail === 0);
                  setExpanded((value) => !value);
                }}
              >
                <HugeiconsIcon
                  icon={ArrowDown01Icon}
                  aria-hidden="true"
                  className={cn(
                    "ease-snappy",
                    !keyboard && "motion-safe:transition-transform motion-safe:duration-[160ms]",
                    expanded && "rotate-180",
                  )}
                />
              </Button>
            </>
          ) : null}
        </div>
      </div>
      <div className={settings ? "sm:pl-11" : "sm:pl-[30px]"}>
        {!ready && hasReadyTool ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {tools
              .map(
                ([label, tool]) =>
                  label +
                  " · " +
                  (tool.state === "ready"
                    ? t("ready")
                    : tool.state === "broken"
                      ? t("needsRepair")
                      : t("notFound")),
              )
              .join(" / ")}
          </p>
        ) : null}
        {brokenMessages.map((message) => (
          <p key={message} className="mt-2 text-xs/[17px] wrap-anywhere text-destructive">
            {message}
          </p>
        ))}
        {busy && status?.download ? (
          <Progress
            className="mt-3.5"
            value={status.installation.downloadedBytes}
            max={status.download.bytes}
          >
            <ProgressLabel>
              {t("downloadingLabel")} {name}
            </ProgressLabel>
            <ProgressValue>
              {() =>
                t("progress", {
                  done: formatBytes(status.installation.downloadedBytes),
                  total: formatBytes(status.download?.bytes ?? 0),
                })
              }
            </ProgressValue>
          </Progress>
        ) : null}

        {busy ? <p className="mt-2 text-xs text-muted-foreground">{t("continues")}</p> : null}
        <span aria-live="polite" className="sr-only">
          {ready && settings ? readyTitle : announcement}
        </span>
        {failure ? (
          <p role="alert" className="mt-2 text-xs/[17px] wrap-anywhere text-destructive">
            {failure}
          </p>
        ) : null}
        {download || showManual ? (
          <div
            id={detailsId}
            inert={!expanded && !showManual}
            className="tool-details"
            data-instant={keyboard || showManual || undefined}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="pt-3 text-xs/[18px] wrap-anywhere">
                {download ? <PackageDetails download={download} /> : null}
                <h3 className="font-medium">{t("manualSetup")}</h3>
                <p className="mt-1 text-muted-foreground">
                  {status?.download ? null : t("noAutomaticDownload")}
                  {manualSetup}
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

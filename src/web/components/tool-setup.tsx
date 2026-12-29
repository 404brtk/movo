import { useTranslation } from "react-i18next";
import { jobError } from "../lib/errors.ts";
import i18n from "../i18n.ts";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { Download04Icon, ArrowDown01Icon } from "@hugeicons/core-free-icons";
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
  type ManagedCopy,
  type ToolAvailability,
  type ToolDownload,
  type ToolInstallation,
} from "../../shared/contracts/media-tools.ts";
import { formatBytes, formatToolVersion } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { PackageLink } from "./package-link.tsx";
import { Spinner } from "./spinner.tsx";
import { StatusIndicator } from "./status-indicator.tsx";
import { Button } from "./ui/button.tsx";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "./ui/collapsible.tsx";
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
  const sources = new Set(ready.map(({ tool }) => tool.source));
  const versions = new Intl.ListFormat(i18n.language).format(
    ready.map(({ label, tool }) => {
      const version = formatToolVersion(tool.version);
      const named = ready.length > 1 ? `${label} ${version}` : version;
      return sources.size > 1
        ? `${named} (${i18n.t(`settings:${sourceLabels[tool.source]}`)})`
        : named;
    }),
  );
  const [source] = sources;
  return source && sources.size === 1
    ? `${versions} · ${i18n.t(`settings:${sourceLabels[source]}`)}`
    : versions;
}

const gplUrl = "https://www.gnu.org/licenses/gpl-3.0.html";
const licenseUrls: Record<ToolDownload["license"], string> = {
  "GPL v3": gplUrl,
  "GPL v3+": gplUrl,
  LGPL: "https://www.gnu.org/licenses/lgpl.html",
};

function PackageDetails({ download }: { download: ToolDownload }) {
  const { t } = useTranslation("settings");
  return (
    <dl className="mb-3 grid grid-cols-[76px_1fr] gap-x-3 gap-y-1">
      <dt className="text-muted-foreground">{t("toolVersion")}</dt>
      <dd>{download.version}</dd>
      <dt className="text-muted-foreground">{t("license")}</dt>
      <dd>
        <PackageLink href={licenseUrls[download.license]} label={download.license} />
      </dd>
      <dt className="text-muted-foreground">{t("source")}</dt>
      <dd>
        <PackageLink href={download.sourceUrl} label={download.provider} />
      </dd>
    </dl>
  );
}

export type ToolSetupContext = { className?: string } & (
  | { mode: "settings"; onClose?: never; returnFocus?: never }
  | { mode: "panel"; onClose: () => void; returnFocus?: never }
  | { mode: "prompt"; onClose: () => void; returnFocus: RefObject<HTMLElement | null> }
);

export function ToolSetup<
  Status extends {
    download: ToolDownload | null;
    managed: ManagedCopy;
    installation: ToolInstallation;
  },
  Key extends QueryKey,
>({
  icon,
  title,
  readyTitle,
  name,
  description,
  options,
  install: installTools,
  remove: removeTools,
  tools: selectTools,
  manualSetup,
  readyMessage,
  mode,
  returnFocus,
  onClose,
  className,
}: ToolSetupContext & {
  icon: IconSvgElement;
  title: string;
  readyTitle: string;
  name: string;
  description: string;
  options: UseQueryOptions<Status, Error, Status, Key>;
  install: () => Promise<Status>;
  remove: () => Promise<Status>;
  tools: (status: Status) => Record<string, ToolAvailability>;
  manualSetup: string;
  readyMessage?: string;
}) {
  const { t } = useTranslation("settings");

  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusedControl = useRef<HTMLElement | null>(null);
  const [toggledByKeyboard, setToggledByKeyboard] = useState(false);
  const queryClient = useQueryClient();
  const query = useQuery(options);
  const showStatus = async (changed: Status) => {
    await queryClient.cancelQueries({ queryKey: options.queryKey });
    queryClient.setQueryData<Status>(options.queryKey, changed);
  };
  const install = useMutation({
    mutationFn: installTools,
    onSuccess: showStatus,
  });
  const remove = useMutation({
    mutationFn: removeTools,
    onSuccess: showStatus,
  });
  const status = query.data;
  const selected = status ? selectTools(status) : {};
  const tools = Object.entries(selected);

  const ready = tools.length > 0 && tools.every(([, tool]) => tool.state === "ready");
  const settings = mode === "settings";
  const managing = settings || !ready;
  const busy =
    managing &&
    (install.isPending || activeInstallationPhases.includes(status?.installation.phase ?? ""));
  const brokenMessages = tools.flatMap(([, tool]) =>
    tool.state === "broken" ? [jobError(tool.message)] : [],
  );
  const { installed = false, action = null } = status?.managed ?? {};
  const failure =
    query.error?.message ??
    (managing
      ? (remove.error?.message ??
        install.error?.message ??
        (status?.installation.error ? jobError(status.installation.error) : null))
      : null);
  const download = managing && (action || busy) ? status?.download : null;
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
            : "";

  useEffect(() => {
    if (
      settings &&
      document.activeElement === document.body &&
      focusedControl.current?.isConnected === false
    )
      heading.current?.focus();
  });
  useEffect(() => {
    if (ready && document.activeElement === document.body) returnFocus?.current?.focus();
  }, [ready, returnFocus]);

  const hasReadyTool = tools.some(([, tool]) => tool.state === "ready");

  const replacesSystemCopy = ready && action === "install";
  const canInstall = !!download && !query.isLoadingError;
  const canRemove = settings && installed && !busy && !query.isLoadingError;
  const showManual = !!status && !ready && !download;
  const hasDetails = !showManual && (canInstall || canRemove);
  const downloadFailed = !busy && !!(install.error ?? status?.installation.error);
  const actionLabel = busy
    ? t("downloading")
    : downloadFailed
      ? t("retryDownload")
      : action === "repair"
        ? t("repairTool", { name })
        : action === "update"
          ? t("updateTool", { name })
          : t("downloadTool", { name });
  const installButton = (
    <Button
      size="sm"
      variant={replacesSystemCopy ? "outline" : "default"}
      aria-label={actionLabel}
      aria-busy={busy}
      disabled={busy || remove.isPending}
      focusableWhenDisabled
      onClick={() => {
        remove.reset();
        install.mutate();
      }}
    >
      {busy ? (
        <Spinner />
      ) : (
        <HugeiconsIcon icon={Download04Icon} data-icon="inline-start" aria-hidden="true" />
      )}
      {busy || downloadFailed || action === "repair"
        ? actionLabel
        : action === "update"
          ? t("update")
          : t("download")}
    </Button>
  );
  const details = (
    <div className="pt-3 text-xs/[18px] wrap-anywhere">
      {download ? <PackageDetails download={download} /> : null}
      {replacesSystemCopy && !busy ? (
        <div className="mb-3">
          <p className="mb-2 text-muted-foreground">{t("replaceSystemCopy")}</p>
          {installButton}
        </div>
      ) : null}
      {canRemove ? (
        <div className={cn(!ready && "mb-3")}>
          <p className="mb-2 text-muted-foreground">{t("removeManagedNote")}</p>
          <Button
            variant="outline"
            size="sm"
            aria-label={t("removeManaged", { name })}
            aria-busy={remove.isPending}
            disabled={remove.isPending || install.isPending}
            focusableWhenDisabled
            onClick={() => {
              install.reset();
              remove.mutate();
            }}
          >
            {remove.isPending ? <Spinner /> : null}
            {remove.isPending ? t("removing") : t("removeManagedCopy")}
          </Button>
        </div>
      ) : null}
      {ready ? null : (
        <>
          <h3 className="font-medium">{t("manualSetup")}</h3>
          {status?.download ? null : (
            <p className="mt-1 text-muted-foreground">{t("noAutomaticDownload")}</p>
          )}
          <p className="mt-1 text-muted-foreground">{manualSetup}</p>
        </>
      )}
    </div>
  );
  const row = (
    <Collapsible
      render={
        <section
          aria-labelledby={id}
          onFocusCapture={(event) => {
            focusedControl.current = event.target;
          }}
        />
      }
      className={cn("w-full text-left", className)}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={cn("shrink-0", settings ? "w-8" : "w-[18px]")}>
          <AccentIcon icon={icon} size={settings ? 20 : 18} />
        </span>
        <div className="min-w-[min(calc(100%_-_3rem),12rem)] flex-1">
          <h2
            id={id}
            ref={heading}
            tabIndex={settings ? -1 : undefined}
            className="w-fit rounded-sm text-[13.5px]/[normal] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {ready && !settings ? readyTitle : title}
          </h2>
          <p className="mt-px text-xs/[normal] text-muted-foreground">
            {ready
              ? settings
                ? description + " · " + describeReadyTools(selected)
                : readyMessage
              : description}
            {download && !replacesSystemCopy ? " · " + formatBytes(download.bytes) : null}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {ready ? (
            settings ? (
              busy ? null : (
                <StatusIndicator tone="success">{t("ready")}</StatusIndicator>
              )
            ) : (
              <Button variant="ghost" size="sm" onClick={onClose}>
                {t("close")}
              </Button>
            )
          ) : null}
          {settings && !ready && !busy && status ? (
            brokenMessages.length ? (
              <StatusIndicator tone="warning">{t("needsRepair")}</StatusIndicator>
            ) : (
              <span className="text-[12.5px]/[normal] font-medium">
                {status.installation.phase === "failed" ? t("downloadFailed") : t("missing")}
              </span>
            )
          ) : null}
          {query.isLoadingError || showManual ? (
            <Button
              variant="outline"
              size="sm"
              aria-busy={query.isFetching}
              disabled={query.isFetching}
              focusableWhenDisabled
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
          {canInstall && (busy || !replacesSystemCopy) ? installButton : null}
          {hasDetails ? (
            <CollapsibleTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className={cn(
                    "group aria-expanded:bg-transparent aria-expanded:hover:bg-muted",
                    settings && "-mr-1.5",
                  )}
                />
              }
              aria-label={t("details", { title })}
              onClick={(event) => setToggledByKeyboard(event.detail === 0)}
            >
              <HugeiconsIcon
                icon={ArrowDown01Icon}
                aria-hidden="true"
                className={cn(
                  "ease-snappy",
                  !toggledByKeyboard &&
                    "motion-safe:transition-transform motion-safe:duration-[160ms]",
                  "group-data-panel-open:rotate-180",
                )}
              />
            </CollapsibleTrigger>
          ) : null}
        </div>
      </div>
      <div className={settings ? "sm:pl-11" : "sm:pl-[30px]"}>
        {!ready && hasReadyTool ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {new Intl.ListFormat(i18n.language).format(
              tools.map(([label, tool]) =>
                t("toolState", {
                  label,
                  state:
                    tool.state === "ready"
                      ? t("readyFrom", { source: t(sourceLabels[tool.source]) })
                      : tool.state === "broken"
                        ? t("needsRepair")
                        : t("notFound"),
                }),
              ),
            )}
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
            <ProgressLabel>{t("toolProgress", { name })}</ProgressLabel>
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

        {busy && !settings ? (
          <p className="mt-2 text-xs text-muted-foreground">{t("continues")}</p>
        ) : null}

        {failure ? (
          <p role="alert" className="mt-2 text-xs/[17px] wrap-anywhere text-destructive">
            {failure}
          </p>
        ) : null}
        {showManual ? (
          details
        ) : hasDetails ? (
          <CollapsibleContent
            className="tool-details"
            data-instant={toggledByKeyboard || undefined}
          >
            {details}
          </CollapsibleContent>
        ) : null}
      </div>
    </Collapsible>
  );
  return (
    <>
      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {ready && !busy ? readyTitle : announcement}
      </span>
      {ready && mode === "prompt" ? null : row}
    </>
  );
}

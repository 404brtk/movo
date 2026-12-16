import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download04Icon, RefreshIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import {
  desktopPreferencesOptions,
  useSaveDesktopPreferences,
} from "../lib/desktop-preferences.ts";
import {
  appVersionOptions,
  releaseNotesUrl,
  useDownloadProgress,
  useDownloadUpdate,
  useInstallUpdate,
  useUpdateChecks,
} from "../lib/desktop-updates.ts";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";
import { Progress } from "./ui/progress.tsx";
import { Switch } from "./ui/switch.tsx";

function UpdateStatus() {
  const { t } = useTranslation("settings");
  const current = useQuery(appVersionOptions);
  const update = useUpdateChecks();
  const download = useDownloadUpdate();
  const install = useInstallUpdate();
  const [confirming, setConfirming] = useState(false);
  const available = update.data;
  const progress = useDownloadProgress(available?.stage === "downloading");
  const checking = update.isFetching && !available;
  const status = available
    ? t(`updates.${available.stage}`, { version: available.version })
    : checking
      ? t("updates.checking")
      : update.isSuccess
        ? t("updates.upToDate")
        : null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3.5 py-3">
      <div className="min-w-52 flex-1">
        <p className="text-[13.5px] font-medium">
          {current.data ? t("updates.version", { version: current.data }) : t("updates.title")}
        </p>
        <p aria-live="polite" className="mt-px text-xs/[18px] text-pretty text-muted-foreground">
          {status}
          {available ? (
            <>
              {" "}
              <a
                href={releaseNotesUrl(available.version)}
                target="_blank"
                rel="noreferrer"
                className="text-foreground underline decoration-border-strong underline-offset-3"
              >
                {t("updates.notes")}
              </a>
            </>
          ) : null}
        </p>
        {available?.stage === "downloading" ? (
          <Progress
            aria-label={t("updates.downloadLabel", {
              version: available.version,
            })}
            value={progress}
            className="mt-2.5 block"
          />
        ) : null}
        {update.isError && !available ? (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {t("updates.checkError")}
          </p>
        ) : null}
        {download.isError ? (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {t("updates.downloadError")}
          </p>
        ) : null}
      </div>
      {!available ? (
        <Button
          variant="outline"
          size="sm"
          aria-busy={checking}
          disabled={update.isFetching}
          onClick={() => void update.refetch()}
        >
          {checking ? <Spinner /> : null}
          {checking ? t("updates.checkingShort") : t("updates.check")}
        </Button>
      ) : available.stage === "ready" ? (
        <Button size="sm" onClick={() => setConfirming(true)}>
          <HugeiconsIcon icon={RefreshIcon} data-icon="inline-start" aria-hidden="true" />
          {t("updates.restart")}
        </Button>
      ) : (
        <Button
          size="sm"
          aria-busy={available.stage === "downloading"}
          disabled={available.stage === "downloading"}
          onClick={() => download.mutate()}
        >
          {available.stage === "downloading" ? (
            <Spinner />
          ) : (
            <HugeiconsIcon icon={Download04Icon} data-icon="inline-start" aria-hidden="true" />
          )}
          {available.stage === "downloading"
            ? t("updates.downloadingShort")
            : t("updates.download")}
        </Button>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        icon={RefreshIcon}
        title={t("updates.restartTitle")}
        description={t("updates.restartDescription")}
        keep={t("updates.later")}
        confirm={t("updates.restart")}
        pending={t("updates.restarting")}
        busy={install.isPending || install.isSuccess}
        error={install.isError ? t("updates.installError") : null}
        onConfirm={() => install.mutate()}
      />
    </div>
  );
}

function AutomaticChecks() {
  const { t } = useTranslation("settings");
  const id = useId();
  const preferences = useQuery(desktopPreferencesOptions);
  const save = useSaveDesktopPreferences();
  if (!preferences.data) return null;
  const current = save.isPending ? { ...preferences.data, ...save.variables } : preferences.data;
  return (
    <div className="flex items-center gap-3.5 py-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block text-[13.5px] font-medium">
          {t("updates.automatic")}
        </label>
        <p
          id={`${id}-description`}
          className="mt-px text-xs/[18px] text-pretty text-muted-foreground"
        >
          {t("updates.automaticPurpose")}
        </p>
        {save.isError ? (
          <p role="alert" className="text-xs text-destructive">
            {t("updates.saveError")}
          </p>
        ) : null}
      </div>
      <Switch
        id={id}
        checked={current.checkUpdates}
        disabled={save.isPending}
        aria-describedby={`${id}-description`}
        onCheckedChange={(checkUpdates) => save.mutate({ checkUpdates })}
      />
    </div>
  );
}

export function UpdateSettings() {
  return (
    <>
      <UpdateStatus />
      <AutomaticChecks />
    </>
  );
}

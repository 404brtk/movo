import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Schema } from "effect";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { desktopPreferencesOptions } from "./desktop-preferences.ts";
import { toastManager } from "./toasts.ts";

const AvailableUpdate = Schema.NullOr(
  Schema.Struct({
    version: Schema.String,
    stage: Schema.Literals(["available", "downloading", "ready"]),
  }),
);
type AvailableUpdate = typeof AvailableUpdate.Type;
const Progress = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: 100 }),
);
const decodeUpdate = Schema.decodeUnknownSync(AvailableUpdate);

export const releaseNotesUrl = (version: string) =>
  `https://github.com/404brtk/movo/releases/tag/v${version}`;

export const appVersionOptions = queryOptions({
  queryKey: ["desktop", "version"],
  queryFn: getVersion,
  staleTime: Infinity,
  networkMode: "always",
});

export const updateOptions = queryOptions({
  queryKey: ["desktop", "update"],
  queryFn: async () => decodeUpdate(await invoke("check_update")),
  networkMode: "always",
  retry: false,
  staleTime: 60 * 60 * 1000,
  refetchInterval: 6 * 60 * 60 * 1000,
  refetchIntervalInBackground: true,
});

export function useUpdateChecks() {
  const preferences = useQuery({
    ...desktopPreferencesOptions,
    enabled: isTauri(),
  });
  return useQuery({
    ...updateOptions,
    enabled: preferences.data?.checkUpdates === true,
  });
}

export function useDownloadUpdate() {
  const client = useQueryClient();
  const setStage = (stage: NonNullable<AvailableUpdate>["stage"]) =>
    client.setQueryData(updateOptions.queryKey, (update) => update && { ...update, stage });
  return useMutation({
    networkMode: "always",
    mutationFn: async () => decodeUpdate(await invoke("download_update")),
    onMutate: () => setStage("downloading"),
    onSuccess: (update) => client.setQueryData(updateOptions.queryKey, update),
    onError: () => setStage("available"),
  });
}

export function useInstallUpdate() {
  return useMutation({ networkMode: "always", mutationFn: () => invoke<void>("install_update") });
}

export function useDownloadProgress(downloading: boolean) {
  const [progress, setProgress] = useState<number | null>(null);
  useEffect(() => {
    if (!downloading) return undefined;
    const listener = listen("update-progress", ({ payload }) =>
      setProgress(Schema.decodeUnknownSync(Progress)(payload)),
    );
    return () => {
      setProgress(null);
      void listener.then((unlisten) => unlisten()).catch(reportError);
    };
  }, [downloading]);
  return progress;
}

const pendingUpdateOptions = queryOptions({
  queryKey: ["desktop", "pending-update"],
  queryFn: async () => decodeUpdate(await invoke("pending_update")),
  networkMode: "always",
  staleTime: Infinity,
  refetchInterval: (query) => (query.state.data?.stage === "downloading" ? 1000 : false),
});

export function useRestorePendingUpdate() {
  const client = useQueryClient();
  const pending = useQuery({ ...pendingUpdateOptions, enabled: isTauri() }).data;
  useEffect(() => {
    if (!pending) return;
    const current = client.getQueryState(updateOptions.queryKey);
    if (current?.data !== undefined && current.data?.stage !== "downloading") return;
    client.setQueryData(updateOptions.queryKey, pending, {
      updatedAt: current?.dataUpdatedAt ?? 0,
    });
  }, [client, pending]);
}

export function useUpdateAnnouncement() {
  const { t } = useTranslation("settings");
  const navigate = useNavigate();
  const version = useUpdateChecks().data?.version;
  const announced = useRef<string | null>(null);
  useEffect(() => {
    if (!version || announced.current === version) return;
    announced.current = version;
    toastManager.add({
      title: t("updates.toast", { version }),
      actionProps: {
        children: t("updates.view"),
        onClick: () => void navigate({ to: "/settings", hash: "updates" }),
      },
    });
  }, [navigate, t, version]);
}

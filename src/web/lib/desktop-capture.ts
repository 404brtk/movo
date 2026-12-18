import {
  type QueryClient,
  queryOptions,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type InvokeArgs, invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Result, Schema } from "effect";
import { useEffect, useState } from "react";
import { ApiErrorResponse, MediaItem } from "../../shared/contracts/media.ts";
import { ApiError, cacheImportedItem } from "./api.ts";

export const CaptureApplication = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  icon: Schema.NullOr(Schema.String),
});
export type CaptureApplication = typeof CaptureApplication.Type;

const CaptureSupport = Schema.Struct({
  unavailable: Schema.NullOr(Schema.Literals(["windows", "macos", "pipewire"])),
  systemPausesPlayback: Schema.Boolean,
});
export const CaptureStatus = Schema.Union([
  Schema.Struct({ state: Schema.Literal("idle") }),
  Schema.Struct({ state: Schema.Literal("starting"), pausesPlayback: Schema.Boolean }),
  Schema.Struct({
    state: Schema.Literal("recording"),
    title: Schema.String,
    source: Schema.NullOr(Schema.String),
    startedAt: Schema.Number,
    pausesPlayback: Schema.Boolean,
  }),
  Schema.Struct({
    state: Schema.Literal("saving"),
    title: Schema.String,
    pausesPlayback: Schema.Boolean,
  }),
  Schema.Struct({
    state: Schema.Literal("failed"),
    title: Schema.String,
    error: ApiErrorResponse,
    retryable: Schema.Boolean,
  }),
]);
export type CaptureStatus = typeof CaptureStatus.Type;
const Level = Schema.Number.check(Schema.isGreaterThanOrEqualTo(0));
const silentLevel = 0.001;

const supportRecheckMs = 10_000;
const desktop = isTauri();
const decodeStatus = Schema.decodeUnknownSync(CaptureStatus);

async function command<T>(name: string, decode: (value: unknown) => T, args?: InvokeArgs) {
  try {
    return decode(await invoke(name, args));
  } catch (cause) {
    if (Schema.is(ApiErrorResponse)(cause)) throw new ApiError(500, cause, cause);
    throw cause;
  }
}

export const captureSupportOptions = queryOptions({
  queryKey: ["desktop", "capture", "support"],
  queryFn: () => command("capture_support", Schema.decodeUnknownSync(CaptureSupport)),
  enabled: desktop,
  staleTime: Infinity,
  retry: false,
  refetchInterval: (query) => (query.state.data?.unavailable === null ? false : supportRecheckMs),
  networkMode: "always",
});

export const captureSourcesOptions = queryOptions({
  queryKey: ["desktop", "capture", "sources"],
  queryFn: () =>
    command("capture_sources", Schema.decodeUnknownSync(Schema.Array(CaptureApplication))),
  networkMode: "always",
  retry: false,
  refetchInterval: 2000,
});

const statusKey = ["desktop", "capture", "status"] as const;
let statusEvents: Promise<unknown> | undefined;

function followStatusEvents(client: QueryClient) {
  statusEvents ??= listen("capture-status", ({ payload }) =>
    client.setQueryData(statusKey, decodeStatus(payload)),
  ).catch((error: unknown) => {
    statusEvents = undefined;
    throw error;
  });
  return statusEvents;
}

export const captureStatusOptions = queryOptions({
  queryKey: statusKey,
  queryFn: async ({ client }) => {
    await followStatusEvents(client);
    return command("capture_status", decodeStatus);
  },
  enabled: desktop,
  staleTime: Infinity,
  retry: false,
  retryOnMount: false,
  networkMode: "always",
});

function subscribe(event: string, handle: (payload: unknown) => void) {
  const listener = listen(event, ({ payload }) => handle(payload));
  void listener.catch(reportError);
  return () => {
    void listener.then((unlisten) => unlisten()).catch(reportError);
  };
}

const idle: CaptureStatus = { state: "idle" };

export function useCaptureStatus(): CaptureStatus | undefined {
  const status = useQuery(captureStatusOptions).data;
  return desktop ? status : idle;
}

export function useCapturePausesPlayback() {
  const status = useCaptureStatus();
  if (!status) return true;
  return status.state !== "idle" && status.state !== "failed" && status.pausesPlayback;
}

const levelHistoryLength = 40;

export function useCaptureLevel() {
  const [level, setLevel] = useState<{
    level: number;
    quietSince: number | null;
    history: readonly number[];
  }>({ level: 0, quietSince: null, history: Array.from({ length: levelHistoryLength }, () => 0) });
  useEffect(
    () =>
      subscribe("capture-level", (payload) => {
        const next = Schema.decodeUnknownSync(Level)(payload);
        setLevel((current) => ({
          level: next,
          quietSince: next > silentLevel ? null : (current.quietSince ?? Date.now()),
          history: [...current.history.slice(1), next],
        }));
      }),
    [],
  );
  return level;
}

const CaptureChoices = Schema.Struct({
  sourceId: Schema.optional(Schema.NullOr(Schema.String)),
  transcribe: Schema.Boolean,
  tagIds: Schema.Array(Schema.String),
});
export type CaptureChoices = typeof CaptureChoices.Type;

const choicesKey = "movo.capture.choices";
const firstChoices: CaptureChoices = { sourceId: null, transcribe: false, tagIds: [] };

export function rememberedChoices(): CaptureChoices {
  const stored = localStorage.getItem(choicesKey);
  if (stored === null) return firstChoices;
  const decoded = Schema.decodeUnknownResult(Schema.fromJsonString(CaptureChoices))(stored);
  return Result.isSuccess(decoded) ? decoded.success : firstChoices;
}

export const rememberChoices = (choices: CaptureChoices) =>
  localStorage.setItem(choicesKey, JSON.stringify(choices));

export type CaptureRequest = {
  application: CaptureApplication | null;
  title: string;
  transcribe: boolean;
  tagIds: readonly string[];
};

const startingCapture = ["desktop", "capture", "start"] as const;

export function useStartingCapture() {
  return useIsMutating({ mutationKey: startingCapture }) > 0;
}

export function useStartCapture() {
  return useMutation({
    mutationKey: startingCapture,
    networkMode: "always",
    mutationFn: (request: CaptureRequest) =>
      command("start_capture", () => undefined, {
        ...request,
        application: request.application && {
          id: request.application.id,
          name: request.application.name,
        },
        tagIds: [...request.tagIds],
      }),
  });
}

export function useSavedCaptures(onSaved: (item: MediaItem) => void) {
  const client = useQueryClient();
  useEffect(
    () =>
      desktop
        ? subscribe("capture-saved", (payload) => {
            const item = Schema.decodeUnknownSync(MediaItem)(payload);
            cacheImportedItem(client, item);
            onSaved(item);
          })
        : undefined,
    [client, onSaved],
  );
}

function useSaveCapture(name: "stop_capture" | "retry_capture") {
  return useMutation({
    networkMode: "always",
    mutationFn: () => command(name, () => undefined),
  });
}

export const useStopCapture = () => useSaveCapture("stop_capture");
export const useRetryCapture = () => useSaveCapture("retry_capture");

export function useDiscardCapture() {
  return useMutation({
    networkMode: "always",
    mutationFn: () => command("discard_capture", () => undefined),
  });
}

export const readyCapturePanel = () => invoke<void>("capture_panel_ready");
export const openCapturePicker = () => invoke<void>("open_capture_picker");
export const closeCapturePanel = () => invoke<void>("close_capture_panel");
export const fitCapturePicker = (height: number) => invoke<void>("fit_capture_picker", { height });
const CaptureShortcut = Schema.Struct({
  keys: Schema.NullOr(Schema.String),
  capturesSystem: Schema.Boolean,
  availability: Schema.Literals(["ready", "taken", "unsupported"]),
  command: Schema.String,
});
export type CaptureShortcut = typeof CaptureShortcut.Type;
const decodeShortcut = Schema.decodeUnknownSync(CaptureShortcut);

export const captureShortcutOptions = queryOptions({
  queryKey: ["desktop", "capture", "shortcut"],
  queryFn: () => command("capture_shortcut", decodeShortcut),
  staleTime: Infinity,
  networkMode: "always",
});

const shortcutScope = { id: "capture-shortcut" };

export function usePauseCaptureShortcut() {
  const client = useQueryClient();
  return useMutation({
    scope: shortcutScope,
    networkMode: "always",
    mutationFn: (paused: boolean) => command("pause_capture_shortcut", decodeShortcut, { paused }),
    onSuccess: (saved) => client.setQueryData(captureShortcutOptions.queryKey, saved),
  });
}

export function useSaveCaptureShortcut() {
  const client = useQueryClient();
  return useMutation({
    scope: shortcutScope,
    networkMode: "always",
    mutationFn: (shortcut: Pick<CaptureShortcut, "keys" | "capturesSystem">) =>
      command("set_capture_shortcut", decodeShortcut, { shortcut }),
    onError: () => client.invalidateQueries(captureShortcutOptions),
    onSuccess: (saved) => client.setQueryData(captureShortcutOptions.queryKey, saved),
  });
}

import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type InvokeArgs, invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Schema } from "effect";
import { useEffect, useState } from "react";
import { ApiErrorResponse, MediaItem } from "../../shared/contracts/media.ts";
import { ApiError, mediaItemOptions, mediaListKey, tagsOptions } from "./api.ts";

export const CaptureApplication = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  icon: Schema.NullOr(Schema.String),
});
export type CaptureApplication = typeof CaptureApplication.Type;

const CaptureSupport = Schema.NullOr(Schema.Literals(["windows", "macos", "pipewire"]));
export const CaptureStatus = Schema.Union([
  Schema.Struct({ state: Schema.Literals(["idle", "starting"]) }),
  Schema.Struct({
    state: Schema.Literal("recording"),
    title: Schema.String,
    source: Schema.NullOr(Schema.String),
    startedAt: Schema.Number,
  }),
  Schema.Struct({ state: Schema.Literal("saving"), title: Schema.String }),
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
  refetchInterval: (query) => (query.state.data === null ? false : supportRecheckMs),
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

export const captureStatusOptions = queryOptions({
  queryKey: ["desktop", "capture", "status"],
  queryFn: () => command("capture_status", decodeStatus),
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

export function useCaptureStatusEvents() {
  const client = useQueryClient();
  useEffect(
    () =>
      desktop
        ? subscribe("capture-status", (payload) =>
            client.setQueryData(captureStatusOptions.queryKey, decodeStatus(payload)),
          )
        : undefined,
    [client],
  );
}

const idle: CaptureStatus = { state: "idle" };

export function useCaptureStatus(): CaptureStatus | undefined {
  const status = useQuery(captureStatusOptions).data;
  return desktop ? status : idle;
}

export function useCapturing() {
  const state = useCaptureStatus()?.state;
  return state !== "idle" && state !== "failed";
}

export function useCaptureLevel() {
  const [level, setLevel] = useState<{ level: number; quietSince: number | null }>({
    level: 0,
    quietSince: null,
  });
  useEffect(
    () =>
      subscribe("capture-level", (payload) => {
        const next = Schema.decodeUnknownSync(Level)(payload);
        setLevel((current) => ({
          level: next,
          quietSince: next > silentLevel ? null : (current.quietSince ?? Date.now()),
        }));
      }),
    [],
  );
  return level;
}

export type CaptureRequest = {
  application: CaptureApplication | null;
  title: string;
  transcribe: boolean;
  tagIds: readonly string[];
};

export function useStartCapture() {
  return useMutation({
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

function useSavedCapture(name: "stop_capture" | "retry_capture") {
  const client = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: () => command(name, Schema.decodeUnknownSync(MediaItem)),
    onSuccess: (item) => {
      client.setQueryData(mediaItemOptions(item.id).queryKey, item);
      void client.invalidateQueries({ queryKey: mediaListKey });
      if (item.tags.length > 0) void client.invalidateQueries({ queryKey: tagsOptions.queryKey });
    },
  });
}

export const useStopCapture = () => useSavedCapture("stop_capture");
export const useRetryCapture = () => useSavedCapture("retry_capture");

export function useDiscardCapture() {
  return useMutation({
    networkMode: "always",
    mutationFn: () => command("discard_capture", () => undefined),
  });
}

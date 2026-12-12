import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Schema } from "effect";
import { useEffect, useEffectEvent, useState } from "react";
import { MediaItem } from "../../shared/contracts/media.ts";

const Selection = Schema.Struct({
  token: Schema.String.check(Schema.isUUID(4)),
  name: Schema.String,
  size: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
});
const ImportResult = Schema.Union([
  Schema.Struct({ item: MediaItem }),
  Schema.Struct({ error: Schema.String, rejected: Schema.Boolean }),
]);
const DragAction = Schema.Literals(["enter", "leave", "drop"]);

export type ImportFile = File | typeof Selection.Type;

export function releaseFiles(files: readonly ImportFile[]) {
  const tokens = files.flatMap((file) => ("token" in file ? [file.token] : []));
  if (tokens.length > 0) void invoke("release_media", { tokens }).catch(reportError);
}

export async function importNative(
  token: string,
  transcribe: boolean,
  tagIds: readonly string[],
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const cancel = () => void invoke("cancel_import", { token }).catch(reportError);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const result = await invoke("import_media", { token, transcribe, tagIds });
    return Schema.decodeUnknownSync(ImportResult)(result);
  } catch (cause) {
    throw new Error(typeof cause === "string" ? cause : "Could not import this file.", { cause });
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export function useDesktopFiles(
  disabled: boolean,
  add: (files: readonly ImportFile[]) => void,
  open: () => void,
) {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const select = async (command: "take_drop" | "choose_media") => {
    setError(null);
    try {
      const files = Schema.decodeUnknownSync(Schema.Array(Selection))(await invoke(command));
      if (files.length > 0) add(files);
    } catch (cause) {
      setError(typeof cause === "string" ? cause : "Could not select these files.");
    }
  };
  const drag = useEffectEvent((action: unknown) => {
    const event = Schema.decodeUnknownSync(DragAction)(action);
    setDragging(!disabled && event === "enter");
    if (!disabled && event === "drop") {
      open();
      void select("take_drop");
    }
  });
  useEffect(() => {
    if (!isTauri()) return undefined;
    const listener = listen("media-drag", ({ payload }) => drag(payload));
    void listener.catch(() => setError("Could not enable file drops."));
    return () => {
      void listener.then((unlisten) => unlisten()).catch(reportError);
    };
  }, []);
  return {
    dragging,
    error,
    choose: isTauri() ? () => void select("choose_media") : undefined,
  };
}

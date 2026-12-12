import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Schema } from "effect";
import { useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiErrorResponse, MediaItem } from "../../shared/contracts/media.ts";
import errors from "../../shared/contracts/error-messages.json" with { type: "json" };

const Selection = Schema.Struct({
  token: Schema.String.check(Schema.isUUID(4)),
  name: Schema.String,
  size: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
});
const ImportResult = Schema.Union([
  Schema.Struct({ item: MediaItem }),
  Schema.Struct({ ...ApiErrorResponse.fields, rejected: Schema.Boolean }),
]);
const DragAction = Schema.Literals(["enter", "leave", "drop"]);
const SelectionIssue = Schema.Struct({
  code: Schema.Literals(["localFile", "readFailed"]),
  name: Schema.String,
});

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
    const code = cause === "selectAgain" ? "selectAgain" : "localFileOperation";
    if (code === "localFileOperation") reportError(cause);
    return { code, error: errors[code], rejected: false } as const;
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
  const { t } = useTranslation("library");
  const [error, setError] = useState<
    typeof SelectionIssue.Type | "selectFailed" | "dropFailed" | null
  >(null);
  const select = async (command: "take_drop" | "choose_media") => {
    setError(null);
    try {
      const files = Schema.decodeUnknownSync(Schema.Array(Selection))(await invoke(command));
      if (files.length > 0) add(files);
    } catch (cause) {
      if (Schema.is(SelectionIssue)(cause)) setError(cause);
      else {
        reportError(cause);
        setError("selectFailed");
      }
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
    void listener.catch(() => setError("dropFailed"));
    return () => {
      void listener.then((unlisten) => unlisten()).catch(reportError);
    };
  }, []);
  return {
    dragging,
    error: !error
      ? null
      : typeof error === "string"
        ? t(error)
        : t(error.code, { name: error.name }),
    choose: isTauri() ? () => void select("choose_media") : undefined,
  };
}

import { Toast } from "@base-ui/react/toast";
import { invoke } from "@tauri-apps/api/core";
import { Schema } from "effect";
import { ApiErrorResponse } from "../../shared/contracts/media.ts";
import i18n from "../i18n.ts";
import { requestError } from "./errors.ts";
import type { TranscriptExportFormat } from "../../shared/contracts/transcriptions.ts";

const ExtensionIssue = Schema.Struct({ extension: Schema.String });
class TranscriptPreparationError extends Error {}

function fileError(error: unknown, saving: boolean) {
  if (Schema.is(ApiErrorResponse)(error))
    return requestError(error.error, error.code, error.parameters);
  if (Schema.is(ExtensionIssue)(error)) return i18n.t("recording:fileExtension", error);
  if (error instanceof TranscriptPreparationError) return i18n.t("recording:prepareTranscript");
  reportError(error);
  return i18n.t(saving ? "recording:saveFailed" : "recording:revealFailed");
}

async function saveTranscript(url: string, format: TranscriptExportFormat) {
  const response = await fetch(url);
  const disposition = response.headers.get("content-disposition");
  const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (!response.ok) {
    const problem: unknown = await response.json();
    if (Schema.is(ApiErrorResponse)(problem)) throw problem;
  }
  if (!response.ok || !encoded) throw new TranscriptPreparationError();
  return invoke("save_transcript", {
    name: decodeURIComponent(encoded),
    format,
    text: await response.text(),
  });
}

export function useDesktopFileActions() {
  const { add } = Toast.useToastManager();
  const run = async (
    operation: Promise<unknown>,
    success?: "recordingSaved" | "transcriptSaved",
  ) => {
    try {
      const result = await operation;
      if (success && Schema.decodeUnknownSync(Schema.Boolean)(result))
        add({ title: i18n.t(success, { ns: "recording" }) });
    } catch (error) {
      add({
        title: i18n.t("recording:fileOperationFailed"),
        description: fileError(error, !!success),
        priority: "high",
      });
    }
  };
  return {
    reveal: (mediaId: string) => void run(invoke("reveal_recording", { mediaId })),
    save: (mediaId: string) => void run(invoke("save_recording", { mediaId }), "recordingSaved"),
    exportTranscript: (url: string, format: TranscriptExportFormat) =>
      void run(saveTranscript(url, format), "transcriptSaved"),
  };
}

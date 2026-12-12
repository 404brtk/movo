import { Toast } from "@base-ui/react/toast";
import { invoke } from "@tauri-apps/api/core";
import { Schema } from "effect";
import type { TranscriptExportFormat } from "../../shared/contracts/transcriptions.ts";

async function saveTranscript(url: string, format: TranscriptExportFormat) {
  const response = await fetch(url);
  const disposition = response.headers.get("content-disposition");
  const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (!response.ok || !encoded) throw new Error("Could not prepare the transcript.");
  return invoke("save_transcript", {
    name: decodeURIComponent(encoded),
    format,
    text: await response.text(),
  });
}

export function useDesktopFileActions() {
  const { add } = Toast.useToastManager();
  const run = async (operation: Promise<unknown>, success?: string) => {
    try {
      const result = await operation;
      if (success && Schema.decodeUnknownSync(Schema.Boolean)(result)) add({ title: success });
    } catch (error) {
      add({
        title: "Could not complete the file operation",
        description:
          typeof error === "string" ? error : error instanceof Error ? error.message : "Try again.",
        priority: "high",
      });
    }
  };
  return {
    reveal: (mediaId: string) => void run(invoke("reveal_recording", { mediaId })),
    save: (mediaId: string) => void run(invoke("save_recording", { mediaId }), "Recording saved"),
    exportTranscript: (url: string, format: TranscriptExportFormat) =>
      void run(saveTranscript(url, format), "Transcript saved"),
  };
}

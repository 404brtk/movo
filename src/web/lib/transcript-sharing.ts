import { useCopyText } from "./use-copy-text.ts";
import i18n, { interfaceLanguage } from "../i18n.ts";
import { useSyncExternalStore } from "react";
import { Schema } from "effect";
import {
  defaultTranscriptExportOptions,
  type Transcript,
  TranscriptExportOptions,
} from "../../shared/contracts/transcriptions.ts";
import { transcriptText } from "../../shared/transcript-export.ts";

const exportOptionsKey = "movo.transcript.exportOptions";
const exportOptionsListeners = new Set<() => void>();

function readStoredExportOptions(): TranscriptExportOptions {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(exportOptionsKey) ?? "null");
    return Schema.is(TranscriptExportOptions)(stored) ? stored : defaultTranscriptExportOptions;
  } catch {
    return defaultTranscriptExportOptions;
  }
}

let exportOptions = readStoredExportOptions();

function notifyExportOptionsListeners() {
  exportOptionsListeners.forEach((listener) => listener());
}

function syncExportOptionsFromOtherTab(event: StorageEvent) {
  if (event.key !== null && event.key !== exportOptionsKey) return;
  exportOptions = readStoredExportOptions();
  notifyExportOptionsListeners();
}

function subscribeToExportOptions(listener: () => void) {
  exportOptionsListeners.add(listener);
  window.addEventListener("storage", syncExportOptionsFromOtherTab);
  return () => {
    exportOptionsListeners.delete(listener);
    if (exportOptionsListeners.size === 0)
      window.removeEventListener("storage", syncExportOptionsFromOtherTab);
  };
}

function storeExportOptions(options: TranscriptExportOptions) {
  try {
    localStorage.setItem(exportOptionsKey, JSON.stringify(options));
  } catch {
    return;
  }
}

export function setExportOptions(change: Partial<TranscriptExportOptions>) {
  exportOptions = { ...exportOptions, ...change };
  storeExportOptions(exportOptions);
  notifyExportOptionsListeners();
}

export const useTranscriptExportOptions = () =>
  useSyncExternalStore(subscribeToExportOptions, () => exportOptions);

export const copyFailureMessage = () => i18n.t("transcript:copyError");

export function useCopyTranscript(
  transcript: Transcript | null | undefined,
  spokenBy?: readonly number[],
) {
  const options = useTranscriptExportOptions();
  return useCopyText(transcript, (value) =>
    transcriptText(value, { ...options, labels: interfaceLanguage() }, spokenBy),
  );
}

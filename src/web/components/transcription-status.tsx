import { useTranslation } from "react-i18next";
import type { LibraryTranscription } from "../../shared/contracts/library.ts";
import type { StatusTone } from "../lib/status-tone.ts";
import { StatusIndicator } from "./status-indicator.tsx";

const appearances = {
  active: ["active", "transcribing"],
  done: ["success", "transcribed"],
  none: ["idle", "notYet"],
  stopped: ["idle", "notYet"],
} as const satisfies Record<LibraryTranscription, readonly [tone: StatusTone, label: string]>;

export function TranscriptionStatus({ transcription }: { transcription: LibraryTranscription }) {
  const { t } = useTranslation("transcript");
  const [tone, label] = appearances[transcription];
  return (
    <StatusIndicator tone={tone}>
      <span className="max-sm:sr-only">{t(label)}</span>
    </StatusIndicator>
  );
}

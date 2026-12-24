import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Mic01Icon, MicOff01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  type RecordingStatus,
  useCaptureLevels,
  type useMuteMicrophone,
} from "../lib/desktop-capture.ts";
import { formatDuration } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "./ui/button.tsx";

const silenceHintMs = 5000;

function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function useRecording({ kind, source, startedAt, microphone }: RecordingStatus) {
  const { t } = useTranslation("common");
  const now = useNow();
  const microphoneListens = microphone !== null && microphone.connected && !microphone.muted;
  const { computer, microphone: voice, history } = useCaptureLevels(microphoneListens);
  const isSilent = ({ quietSince }: typeof computer) =>
    quietSince !== null && now - quietSince >= silenceHintMs;
  const recordsComputer = kind !== "microphone";
  const computerSilent = recordsComputer && isSilent(computer);
  const microphoneSilent = microphoneListens && isSilent(voice);
  const silent =
    (recordsComputer || microphoneListens) &&
    computerSilent === recordsComputer &&
    microphoneSilent === microphoneListens;
  return {
    source: source ?? (recordsComputer ? t("capture.system") : t("capture.microphone")),
    elapsed: formatDuration(Math.max(0, (now - startedAt) / 1000)),
    computerLevel: recordsComputer ? computer.level : null,
    microphoneLevel: voice.level,
    computerSilent,
    microphoneSilent,
    silent,
    disconnected: microphone !== null && !microphone.connected,
    history,
  };
}

export function RecordingDot({ warns }: { warns: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-2 shrink-0 rounded-full",
        warns ? "bg-warning" : "bg-destructive motion-safe:animate-pulse",
      )}
    />
  );
}

export function MuteMicrophone({
  muted,
  mute,
  size,
}: {
  muted: boolean;
  mute: ReturnType<typeof useMuteMicrophone>;
  size: "icon" | "icon-sm";
}) {
  const { t } = useTranslation("common");
  return (
    <Button
      variant={muted ? "destructive" : "outline"}
      size={size}
      title={t("capture.muteMicrophone")}
      aria-pressed={muted}
      onClick={() => mute.mutate(!muted)}
    >
      <HugeiconsIcon icon={muted ? MicOff01Icon : Mic01Icon} aria-hidden="true" />
      <span className="sr-only">{t("capture.muteMicrophone")}</span>
    </Button>
  );
}

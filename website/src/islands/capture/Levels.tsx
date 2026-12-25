import { LevelMeter } from "@/components/level-meter";
import { type ActiveCapture, linesHeard, loudness } from "../../demo/capture";
import type { Locale, Messages } from "../../i18n/en";
import { MuteMicrophone } from "./MuteMicrophone";
import { useElapsed } from "./useCapture";

export function Levels({
  t,
  recording,
  locale,
}: {
  t: Messages["listening"];
  recording: ActiveCapture;
  locale: Locale;
}) {
  const elapsed = useElapsed(recording.startedAt);
  const lines = linesHeard(recording, locale);
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
      {recording.source !== "microphone" && (
        <>
          <span>{t.computer}</span>
          <LevelMeter label={t.computerLevel} level={loudness(lines, elapsed, "computer")} />
        </>
      )}
      <span className="col-start-1">{t.microphone}</span>
      <LevelMeter label={t.microphoneLevel} level={loudness(lines, elapsed, "microphone")} />
      <MuteMicrophone recording={recording} label={t.muteMicrophone} size="icon-sm" />
    </div>
  );
}

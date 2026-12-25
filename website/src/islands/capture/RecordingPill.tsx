import { StopIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Icon } from "../../components/Icon";
import { type ActiveCapture, linesHeard, loudness, stopCapture } from "../../demo/capture";
import { clock } from "../../demo/data";
import { captureSources } from "../../demo/recordings/captured";
import type { Locale, Messages } from "../../i18n/en";
import { MuteMicrophone } from "./MuteMicrophone";
import { focusSource, useElapsed } from "./useCapture";

const BARS = 30;
const BAR_SECONDS = 0.1;

export function RecordingPill({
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
  const beat = Math.floor(elapsed / BAR_SECONDS);
  return (
    <div className="pill flex h-[52px] w-[320px] max-w-full items-center gap-3 rounded-[14px] bg-popover pr-2.5 pl-3.5 shadow-popover select-none">
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full bg-destructive motion-safe:animate-pulse"
      />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-[13.5px] font-semibold tracking-[-0.01em] tabular-nums">
          {clock(elapsed)}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {captureSources[recording.source][locale]}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="flex h-6 w-[78px] shrink-0 items-center justify-end gap-0.5 overflow-hidden mask-l-from-60% mask-l-to-100% max-[419px]:w-[50px] max-[359px]:hidden"
      >
        {Array.from({ length: BARS }, (_, index) => (
          <span
            key={index}
            className="h-full w-0.5 shrink-0 rounded-full bg-linear-to-b from-primary-from to-primary-to"
            style={{ scale: `1 ${loudness(lines, (beat - BARS + index) * BAR_SECONDS)}` }}
          />
        ))}
      </span>
      <MuteMicrophone recording={recording} label={t.muteMicrophone} size="icon" />
      <Button
        size="icon"
        title={t.stop}
        aria-label={t.stop}
        onClick={() => {
          stopCapture();
          focusSource(recording.source);
        }}
      >
        <Icon icon={StopIcon} />
      </Button>
    </div>
  );
}

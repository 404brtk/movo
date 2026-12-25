import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { type ActiveCapture, discardCapture, stopCapture } from "../../demo/capture";
import { clock } from "../../demo/data";
import { captureSources } from "../../demo/recordings/captured";
import type { Locale, Messages } from "../../i18n/en";
import { Levels } from "./Levels";
import { useElapsed } from "./useCapture";

export function CaptureActivity({
  t,
  locale,
  recording,
  onEnd,
}: {
  t: Messages["listening"];
  locale: Locale;
  recording: ActiveCapture;
  onEnd: () => void;
}) {
  const elapsed = clock(useElapsed(recording.startedAt));
  const end = (action: () => void) => () => {
    action();
    onEnd();
  };
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" size="sm" className="text-[12.5px] font-normal" />}
      >
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full bg-destructive motion-safe:animate-pulse"
        />
        <span className="tabular-nums">
          <span className="max-[699px]:sr-only">{t.capturing} · </span>
          {elapsed}
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-24px)]">
        <div className="min-w-0">
          <div className="text-[11.5px] font-medium text-muted-foreground">{t.title}</div>
          <div className="truncate text-[13px] font-medium text-foreground">
            {captureSources[recording.source][locale]}
          </div>
          <div className="text-xs text-muted-foreground tabular-nums">{elapsed}</div>
        </div>
        <Levels t={t} recording={recording} locale={locale} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={end(discardCapture)}>
            {t.discard}
          </Button>
          <Button onClick={end(stopCapture)}>{t.stop}</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

import {
  GoBackward10SecIcon,
  GoForward10SecIcon,
  PauseIcon,
  PlayIcon,
} from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Icon } from "../../components/Icon";
import { clock } from "../../demo/data";
import type { Recording } from "../../demo/recording";
import { nearestLine } from "../../demo/reading";
import type { Messages } from "../../i18n/en";

const seekSteps: Record<string, number> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};

export function Player({
  t,
  recording,
  still,
  time,
  lineTime,
  playing,
  seek,
  hop,
  togglePlay,
}: {
  t: Messages["demo"];
  recording: Recording;
  still: boolean;
  time: number;
  lineTime: number;
  playing: boolean;
  seek: (time: number) => void;
  hop: (step: number) => void;
  togglePlay: () => void;
}) {
  const playLabel = playing ? t.pause : t.play;
  return (
    <div className="player">
      <div id="still" className="pic" aria-hidden="true" hidden={!still} />
      <Slider
        aria-label={t.position}
        min={0}
        max={recording.duration}
        step={1}
        value={Math.round(time)}
        getAriaValueText={() => clock(time)}
        onValueChange={(value) => {
          const target = nearestLine(recording.lines, value);
          if (target !== lineTime) seek(target);
        }}
        onKeyDownCapture={(event) => {
          const step = seekSteps[event.key];
          if (step === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          hop(step);
        }}
      />
      <div className="times">
        <span id="clock">{clock(time)}</span>
        <span id="total">{clock(recording.duration)}</span>
      </div>
      <TooltipProvider>
        <div className="keys">
          <Tooltip>
            <TooltipTrigger
              render={<Button variant="ghost" size="icon" id="back" />}
              aria-label={t.previous}
              onClick={() => hop(time - lineTime > 1.2 ? 0 : -1)}
            >
              <Icon icon={GoBackward10SecIcon} />
            </TooltipTrigger>
            <TooltipContent>{t.previous}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={<Button className={playing ? "play on" : "play"} id="play" />}
              aria-label={playLabel}
              onClick={togglePlay}
            >
              <Icon icon={PlayIcon} />
              <Icon icon={PauseIcon} />
            </TooltipTrigger>
            <TooltipContent>{playLabel}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={<Button variant="ghost" size="icon" id="fwd" />}
              aria-label={t.next}
              onClick={() => hop(1)}
            >
              <Icon icon={GoForward10SecIcon} />
            </TooltipTrigger>
            <TooltipContent>{t.next}</TooltipContent>
          </Tooltip>
        </div>
      </TooltipProvider>
    </div>
  );
}

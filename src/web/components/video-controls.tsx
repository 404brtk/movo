import { useTranslation } from "react-i18next";
import type { RefObject } from "react";
import {
  ClosedCaptionIcon,
  FullScreenIcon,
  VolumeHighIcon,
  VolumeMute02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { formatDuration } from "../lib/format.ts";
import { chosenLanguage, LanguageRadioItems, originalValue } from "./language-menu.tsx";
import {
  type MediaPlayback,
  overlayButtonClassName,
  PlayButton,
  SeekSlider,
  SpeedMenu,
} from "./playback-controls.tsx";
import { useRecordingLanguage } from "./recording-language.tsx";
import { Button } from "./ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";

const timeClassName = "text-xs tabular-nums";
const offValue = "off";

export interface Subtitles {
  showing: boolean;
  setShowing: (showing: boolean) => void;
}

function SubtitlesMenu({ subtitles }: { subtitles: Subtitles }) {
  const { t } = useTranslation("common");
  const { language, nameOf, choose } = useRecordingLanguage();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className={`${overlayButtonClassName} data-active:bg-white/20`}
          />
        }
        aria-label={
          subtitles.showing
            ? t("subtitleLanguage", { language: nameOf(language) })
            : t("subtitlesOff")
        }
        data-active={subtitles.showing ? "" : undefined}
      >
        <HugeiconsIcon icon={ClosedCaptionIcon} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto max-w-64 min-w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("subtitles")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={subtitles.showing ? (language ?? originalValue) : offValue}
            onValueChange={(value) => {
              subtitles.setShowing(value !== offValue);
              if (value !== offValue) choose(chosenLanguage(value));
            }}
          >
            <DropdownMenuRadioItem value={offValue} closeOnClick>
              {t("off")}
            </DropdownMenuRadioItem>
            <LanguageRadioItems />
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <p className="px-2 pt-1 pb-1.5 text-[11.5px]/4 text-pretty text-muted-foreground">
          {t("alsoChanges")}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function VideoControls({
  playback,
  frame,
  subtitles,
}: {
  playback: MediaPlayback;
  frame: RefObject<HTMLElement | null>;
  subtitles: Subtitles | null;
}) {
  const { t } = useTranslation("common");
  const { state, controls } = playback;
  return (
    <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-x-2.5 gap-y-1 bg-linear-to-b from-transparent to-[oklch(0.15_0.02_262/0.55)] px-3.5 pt-7 pb-3 text-white transition-opacity duration-200 ease-snappy text-shadow-[0_1px_2px_oklch(0_0_0/0.4)] @max-sm:gap-x-1.5 @max-sm:px-2.5 video-idle:opacity-0 [&_svg]:drop-shadow-[0_1px_2px_oklch(0_0_0/0.4)]">
      <PlayButton playback={playback} overlay />
      <span className={timeClassName}>{formatDuration(state.currentTime)}</span>
      <SeekSlider
        playback={playback}
        tone="overlay"
        className="@max-sm:order-first @max-sm:basis-full @max-sm:px-1.5"
      />
      <span className={`${timeClassName} @max-sm:mr-auto`}>
        <span aria-hidden="true" className="mr-1.5 @sm:hidden">
          /
        </span>
        {formatDuration(state.duration)}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("mute")}
        aria-pressed={state.muted}
        className={`${overlayButtonClassName} pointer-coarse:hidden`}
        onClick={controls.toggleMute}
      >
        <HugeiconsIcon icon={state.muted ? VolumeMute02Icon : VolumeHighIcon} aria-hidden="true" />
      </Button>
      {subtitles ? <SubtitlesMenu subtitles={subtitles} /> : null}
      <SpeedMenu playback={playback} className={overlayButtonClassName} />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("fullScreen")}
        className={overlayButtonClassName}
        onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen();
          else void frame.current?.requestFullscreen();
        }}
      >
        <HugeiconsIcon icon={FullScreenIcon} aria-hidden="true" />
      </Button>
    </div>
  );
}

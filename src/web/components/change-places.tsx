import i18n from "../i18n.ts";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { formatMoment } from "../../shared/chapters.ts";
import type { ChangePlace } from "../../shared/contracts/transcriptions.ts";
import { changePlacesOptions, type TranscriptVersion } from "../lib/transcript-version.ts";
import { cn } from "../lib/utils.ts";
import { MomentLink } from "./ask-markdown.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";

export type SpeakerLabel = (speaker: number) => string;

const defaultSpeakerLabel: SpeakerLabel = (speaker) => i18n.t("transcript:speaker", { speaker });

function PlaceText({ place, speakerLabel }: { place: ChangePlace; speakerLabel: SpeakerLabel }) {
  const { t } = useTranslation("transcript");
  const { speaker } = place;
  if (speaker) {
    const label = (id: number | null) => (id === null ? t("noSpeaker") : speakerLabel(id));
    return (
      <span className="min-w-0 text-[12.5px]/[19px] wrap-anywhere">
        <del className="text-muted-foreground">{label(speaker.before)}</del>
        {" → "}
        <ins className="no-underline">{label(speaker.after)}</ins>
        <span className="text-muted-foreground">{`: ${place.after}`}</span>
      </span>
    );
  }
  return (
    <span className="min-w-0 text-[12.5px]/[19px] wrap-anywhere">
      {place.before ? (
        <>
          <del className="text-muted-foreground">{place.before}</del>
          {" → "}
        </>
      ) : null}
      <ins className="no-underline">{place.after || t("deletedText")}</ins>
    </span>
  );
}

const timeClassName = "text-xs/5 text-muted-foreground tabular-nums";

function PlaceTime({
  startMs,
  onSeek,
  mediaId,
}: {
  startMs: number;
  onSeek: ((milliseconds: number) => void) | undefined;
  mediaId: string | undefined;
}) {
  const { t } = useTranslation("transcript");
  if (onSeek)
    return (
      <button
        type="button"
        aria-label={t("jumpToTime", { time: formatMoment(startMs) })}
        className={cn(
          timeClassName,
          "-mx-1 cursor-pointer rounded px-1 transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
        )}
        onClick={() => onSeek(startMs)}
      >
        {formatMoment(startMs)}
      </button>
    );
  if (mediaId) return <MomentLink mediaId={mediaId} startMs={startMs} />;
  return <span className={timeClassName}>{formatMoment(startMs)}</span>;
}

export function PlaceLine({
  place,
  mediaId,
  onSeek,
  speakerLabel = defaultSpeakerLabel,
  className,
}: {
  place: ChangePlace;
  mediaId: string;
  onSeek?: ((milliseconds: number) => void) | undefined;
  speakerLabel?: SpeakerLabel | undefined;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-[44px_1fr] items-baseline justify-items-start gap-1.5",
        className,
      )}
    >
      {place.startMs === null ? (
        <span />
      ) : (
        <PlaceTime startMs={place.startMs} onSeek={onSeek} mediaId={onSeek ? undefined : mediaId} />
      )}
      <PlaceText place={place} speakerLabel={speakerLabel} />
    </div>
  );
}

export function ChangePlaces({
  version,
  revision,
  onSeek,
  speakerLabel = defaultSpeakerLabel,
  className,
}: {
  version: TranscriptVersion;
  revision: number;
  onSeek?: ((milliseconds: number) => void) | undefined;
  speakerLabel?: SpeakerLabel | undefined;
  className?: string;
}) {
  const { t } = useTranslation("transcript");
  const places = useQuery(changePlacesOptions(version, revision));
  if (places.isPending)
    return (
      <output className={cn("flex items-center gap-2 text-xs text-muted-foreground", className)}>
        <Spinner />
        {t("loadingChanges")}
      </output>
    );
  if (places.isError)
    return (
      <div role="alert" className={cn("space-y-2 text-xs", className)}>
        <p>{places.error.message}</p>
        <Button variant="outline" size="xs" onClick={() => void places.refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  return (
    <ul aria-label={t("changedPlaces")} className={cn("space-y-0.5", className)}>
      {places.data.places.map((place, index) => (
        <li key={index}>
          <PlaceLine
            place={place}
            mediaId={version.mediaId}
            onSeek={onSeek}
            speakerLabel={speakerLabel}
          />
        </li>
      ))}
    </ul>
  );
}

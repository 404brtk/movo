import { useQuery } from "@tanstack/react-query";
import { formatMoment } from "../../shared/chapters.ts";
import type { ChangePlace } from "../../shared/contracts/transcriptions.ts";
import { changePlacesOptions, type TranscriptVersion } from "../lib/transcript-version.ts";
import { cn } from "../lib/utils.ts";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";

function PlaceText({ place }: { place: ChangePlace }) {
  return (
    <span className="min-w-0 text-[12.5px]/[19px] wrap-anywhere">
      {place.before ? (
        <>
          <del className="text-muted-foreground">{place.before}</del>
          {" → "}
        </>
      ) : null}
      <ins className="no-underline">{place.after || "(removed)"}</ins>
    </span>
  );
}

export function ChangePlaces({
  version,
  revision,
  onSeek,
  className,
}: {
  version: TranscriptVersion;
  revision: number;
  onSeek: ((milliseconds: number) => void) | undefined;
  className?: string;
}) {
  const places = useQuery(changePlacesOptions(version, revision));
  if (places.isPending)
    return (
      <output className={cn("flex items-center gap-2 text-xs text-muted-foreground", className)}>
        <Spinner />
        Loading changes…
      </output>
    );
  if (places.isError)
    return (
      <div role="alert" className={cn("space-y-2 text-xs", className)}>
        <p>{places.error.message}</p>
        <Button variant="outline" size="xs" onClick={() => void places.refetch()}>
          Try again
        </Button>
      </div>
    );
  return (
    <ul aria-label="Changed places" className={cn("space-y-0.5", className)}>
      {places.data.places.map((place, index) => {
        const { startMs } = place;
        const time = startMs === null ? null : formatMoment(startMs);
        return (
          <li key={index} className="grid grid-cols-[44px_1fr] items-baseline gap-1.5">
            {startMs !== null && onSeek ? (
              <button
                type="button"
                aria-label={`Jump to ${time}`}
                className="-mx-1 cursor-pointer justify-self-start rounded px-1 text-xs/5 text-muted-foreground tabular-nums transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => onSeek(startMs)}
              >
                {time}
              </button>
            ) : (
              <span className="text-xs/5 text-muted-foreground tabular-nums">{time}</span>
            )}
            <PlaceText place={place} />
          </li>
        );
      })}
    </ul>
  );
}

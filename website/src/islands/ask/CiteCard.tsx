import type { Ref } from "react";
import { Button } from "@/components/ui/button";
import { Thumb } from "../../components/Recording";
import { spokenAt, type Moment } from "../../demo/answers";
import { clock, recordings } from "../../demo/data";
import { openPassage } from "../../demo/navigation";
import type { Locale } from "../../i18n/en";

export function CiteCard({
  ref,
  moment,
  visible,
  locale,
}: {
  ref: Ref<HTMLButtonElement>;
  moment: Moment | undefined;
  visible: boolean;
  locale: Locale;
}) {
  const line = moment && spokenAt(moment);
  return (
    <Button
      ref={ref}
      variant="ghost"
      className="cite h-auto whitespace-normal"
      style={{ visibility: visible ? undefined : "hidden" }}
      onClick={() => moment && openPassage(moment[0], moment[1])}
    >
      {moment && line && (
        <>
          <Thumb id={moment[0]} />
          <span>
            <b>{recordings[moment[0]].title[locale]}</b>
            <span>
              {line.speaker}: {line[locale]}
            </span>
          </span>
          <small>{clock(moment[1])}</small>
        </>
      )}
    </Button>
  );
}

import { Button } from "@/components/ui/button";
import { Tags, Thumb } from "../../components/Recording";
import { clock, recordings, type RecordingId } from "../../demo/data";
import { metadata } from "../../demo/metadata";
import { openPassage } from "../../demo/navigation";
import type { Locale } from "../../i18n/en";

export function RecordingRow({
  id,
  locale,
  status,
}: {
  id: RecordingId;
  locale: Locale;
  status: { label: string; working: boolean };
}) {
  const recording = recordings[id];
  const about = metadata[id];
  const content = (
    <>
      <Thumb id={id} />
      <span className="what">
        <b>{recording.title[locale]}</b>
        <small>
          <span>
            {clock(recording.duration)} · <i>{recording.size} · </i>
            {about.day[locale]}
            {about.from && ` · ${about.from}`}
          </span>
          <Tags id={id} locale={locale} />
        </small>
      </span>
      <span className={status.working ? "status active" : "status"}>{status.label}</span>
    </>
  );
  return status.working ? (
    <div className="row" data-row={id}>
      {content}
    </div>
  ) : (
    <Button
      variant="ghost"
      className="row h-auto whitespace-normal"
      data-row={id}
      onClick={() => openPassage(id, 0)}
    >
      {content}
    </Button>
  );
}

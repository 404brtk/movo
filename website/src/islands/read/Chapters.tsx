import { clock } from "../../demo/data";
import type { Language, Recording } from "../../demo/recording";
import type { Messages } from "../../i18n/en";

export function Chapters({
  t,
  recording,
  language,
  chapter,
  seek,
}: {
  t: Messages["demo"];
  recording: Recording;
  language: Language;
  chapter: number;
  seek: (time: number) => void;
}) {
  return (
    <>
      <div className="chaphead">
        {t.chapters} <span id="count">{recording.chapters.length}</span>
      </div>
      <fieldset id="chaps" aria-label={t.chapters} lang={language}>
        {recording.chapters.map((each, index) => (
          <button
            type="button"
            key={each.time}
            className="chap"
            data-t={each.time}
            aria-current={index === chapter ? "true" : undefined}
            onClick={() => seek(each.time)}
          >
            <span>{clock(each.time)}</span>
            {each[language]}
          </button>
        ))}
      </fieldset>
    </>
  );
}

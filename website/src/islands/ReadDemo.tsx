import { useEffect, useRef, useState } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CopyButton } from "../components/CopyButton";
import { Tags } from "../components/Recording";
import { prefersReducedMotion } from "../components/motion";
import { clock } from "../demo/data";
import { metadata } from "../demo/metadata";
import type { Language } from "../demo/recording";
import { chapterAt, lasts, transcriptFile, wordAt } from "../demo/reading";
import type { Locale, Messages } from "../i18n/en";
import { fill } from "../i18n/fill";
import { Chapters } from "./read/Chapters";
import { ExportMenu } from "./read/ExportMenu";
import { LampGrip } from "./read/LampGrip";
import { LanguageMenu } from "./read/LanguageMenu";
import { Player } from "./read/Player";
import { SpeakersMenu } from "./read/SpeakersMenu";
import { Transcript } from "./read/Transcript";
import { usePlayback } from "./read/usePlayback";
import "../styles/read/ui.css";

export function ReadDemo({
  t,
  reader,
  locale,
}: {
  t: Messages["demo"];
  reader: Messages["reader"];
  locale: Locale;
}) {
  const { id, recording, time, playing, setPlaying, current, arrival, seek, hop, togglePlay } =
    usePlayback();
  const [language, setLanguage] = useState<Language>(locale);
  const [names, setNames] = useState<Record<string, string>>({});
  const app = useRef<HTMLDivElement>(null);
  const details = metadata[id];
  const { lines } = recording;
  const line = lines[current];
  const chapter = chapterAt(recording, time);
  const chapterStart = recording.chapters[chapter];
  if (!line || !chapterStart) throw new Error(`Recording ${id} has no line or chapter at ${time}`);
  const chapterEnd = recording.chapters[chapter + 1]?.time ?? recording.duration;
  const chapterLines = lines
    .map((spoken, index) => ({ spoken, index }))
    .filter(({ spoken }) => chapterAt(recording, spoken.time) === chapter);
  const speakers = [...new Set(lines.map((spoken) => spoken.speaker))];
  const called = (speaker: string) => names[`${id} ${speaker}`] || speaker;
  const word = language === "en" ? wordAt(line, time) : -1;
  const [gist, ...rest] = recording.summary?.[language].split(/(?<=[.!?])\s+/) ?? [];

  const spokenLines = () =>
    recording.lines.map((each) => ({
      start: each.time,
      end: each.time + lasts(each),
      speaker: called(each.speaker),
      text: each[language],
    }));

  const plainTranscript = () => transcriptFile("TXT", spokenLines(), clock);

  useEffect(() => {
    if (!arrival || !app.current) return;
    app.current.scrollIntoView({
      behavior: prefersReducedMotion() ? "instant" : "smooth",
      block: "start",
    });
    app.current.querySelector<HTMLElement>(".passage.now")?.focus({ preventScroll: true });
  }, [arrival]);

  useEffect(() => {
    dispatchEvent(
      new CustomEvent("readerchange", {
        detail: { id, recording, time, playing, language, names },
      }),
    );
  }, [id, recording, time, playing, language, names]);

  return (
    <div className="app" ref={app}>
      <div className="left">
        <Player
          t={t}
          recording={recording}
          still={recording.kind === "Video"}
          time={time}
          lineTime={line.time}
          playing={playing}
          seek={seek}
          hop={hop}
          togglePlay={togglePlay}
        />
        <h3 id="title">{recording.title[locale]}</h3>
        <div className="meta" id="meta">
          <span>
            {recording.kind === "Audio" ? t.audio : t.video} · {clock(recording.duration)} ·{" "}
            {recording.size}
            {details.from ? ` · ${details.from}` : ""}
          </span>
          <Tags id={id} locale={locale} />
        </div>
        <Chapters t={t} recording={recording} language={language} chapter={chapter} seek={seek} />
        <div id="tape" className="pic" aria-hidden="true" />
      </div>
      <div className="right">
        <div className="tools">
          <div className="pop">
            <SpeakersMenu
              t={t}
              text={reader}
              recordingId={id}
              speakers={speakers}
              called={called}
              rename={(speaker, name) =>
                setNames((previous) => ({ ...previous, [`${id} ${speaker}`]: name }))
              }
            />
          </div>
          <div className="pop">
            <LanguageMenu t={t} language={language} choose={setLanguage} />
          </div>
          <TooltipProvider>
            <div className="tools-end">
              <CopyButton
                getText={plainTranscript}
                label={t.copyTranscript}
                copiedLabel={t.copiedTranscript}
                failedLabel={t.copyError}
                resetKey={`${id}-${language}`}
                standalone={false}
              />
              <div className="pop">
                <ExportMenu
                  t={t}
                  text={reader}
                  filename={recording.title[locale]}
                  getLines={spokenLines}
                />
              </div>
            </div>
          </TooltipProvider>
        </div>
        {gist && (
          <>
            <div className="label">{t.summary}</div>
            <p id="summary" lang={language}>
              <b>{gist}</b> <span>{rest.join(" ")}</span>
            </p>
          </>
        )}
        <Transcript
          span={fill(reader.span, { from: clock(chapterStart.time), to: clock(chapterEnd) })}
          chapterStart={chapterStart}
          chapterLines={chapterLines}
          current={current}
          word={word}
          language={language}
          called={called}
          play={(start) => {
            seek(start);
            setPlaying(true);
          }}
          grip={
            <LampGrip
              label={reader.grip}
              chapterLines={chapterLines}
              current={current}
              line={line}
              language={language}
              seek={seek}
              hop={hop}
              togglePlay={togglePlay}
            />
          }
        />
        <small className="note">{t.note}</small>
      </div>
    </div>
  );
}

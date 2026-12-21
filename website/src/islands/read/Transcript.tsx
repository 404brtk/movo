import { Fragment, type ReactNode } from "react";
import { clock } from "../../demo/data";
import type { Language, Recording } from "../../demo/recording";
import type { ChapterLine } from "./LampGrip";

function Spoken({ text, word }: { text: string; word: number }) {
  const words = text.split(" ");
  return (
    <span>
      {words.slice(0, word).join(" ")}
      {word > 0 && " "}
      <mark>{words[word]}</mark>
      {word < words.length - 1 && " "}
      {words.slice(word + 1).join(" ")}
    </span>
  );
}

export function Transcript({
  span,
  chapterStart,
  chapterLines,
  current,
  word,
  language,
  called,
  play,
  grip,
}: {
  span: string;
  chapterStart: Recording["chapters"][number];
  chapterLines: ChapterLine[];
  current: number;
  word: number;
  language: Language;
  called: (speaker: string) => string;
  play: (time: number) => void;
  grip: ReactNode;
}) {
  return (
    <div id="script">
      <canvas id="glow" aria-hidden="true" />
      <svg
        id="lamp"
        aria-hidden="true"
        stroke="var(--line)"
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />
      <div id="lines" lang={language}>
        <small className="span">{span}</small>
        <h3>{chapterStart[language]}</h3>
        {chapterLines.map(({ spoken, index }, position) => (
          <Fragment key={index}>
            {chapterLines[position - 1]?.spoken.speaker !== spoken.speaker && (
              <div className="speaker" data-name={spoken.speaker}>
                {called(spoken.speaker)}
              </div>
            )}
            <button
              type="button"
              className={index === current ? "passage now" : "passage"}
              data-i={index}
              onClick={() => play(spoken.time)}
            >
              <small>{clock(spoken.time)}</small>
              {index === current && word >= 0 ? (
                <Spoken text={spoken[language]} word={word} />
              ) : (
                <span>{spoken[language]}</span>
              )}
            </button>
          </Fragment>
        ))}
      </div>
      {grip}
    </div>
  );
}

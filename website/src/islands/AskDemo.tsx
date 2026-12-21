import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { prefersReducedMotion } from "../components/motion";
import { answers, tokensOf } from "../demo/answers";
import type { Locale, Messages } from "../i18n/en";
import { AnswerText } from "./ask/AnswerText";
import { CiteCard } from "./ask/CiteCard";
import { Composer } from "./ask/Composer";
import { Questions } from "./ask/Questions";

type Conversation = {
  asked: string;
  answer: number;
  known: boolean;
  cited: number;
  quick: boolean;
  turn: number;
};

export function AskDemo({
  t,
  words,
  locale,
}: {
  t: Messages["demo"];
  words: Messages["rooms"];
  locale: Locale;
}) {
  const [talk, setTalk] = useState<Conversation>({
    asked: t.father,
    answer: 0,
    known: true,
    cited: 0,
    quick: true,
    turn: 0,
  });
  const [shown, setShown] = useState(Infinity);
  const telling = useRef<ReturnType<typeof setInterval>>(undefined);
  const cite = useRef<HTMLButtonElement>(null);
  const chosen = answers[talk.answer];
  const moment = chosen?.moments[talk.cited];
  const pulled = talk.known && moment ? moment[0] : "";
  const template = words.answers[talk.answer] ?? "";

  function reply(next: (current: Conversation) => Conversation, fade: boolean) {
    flushSync(() => setTalk(next));
    if (fade && !prefersReducedMotion())
      for (const part of cite.current?.children ?? [])
        part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
  }

  function tell(answer: number, asked?: string) {
    const question = answers[answer]?.question;
    const told = words.answers[answer];
    if (!question || !told) throw new Error(`Missing answer ${answer}`);
    const count = tokensOf(told).length;
    const still = prefersReducedMotion();
    clearInterval(telling.current);
    setShown(still ? Infinity : 0);
    reply(
      ({ turn }) => ({
        asked: asked ?? t[question],
        answer,
        known: true,
        cited: 0,
        quick: false,
        turn: turn + 1,
      }),
      true,
    );
    if (still) return;
    let revealed = 0;
    telling.current = setInterval(() => {
      revealed += 2;
      setShown(revealed);
      if (revealed >= count) clearInterval(telling.current);
    }, 50);
  }

  function ask(asked: string) {
    const answer = answers.findLastIndex(({ pattern }) => pattern.test(asked));
    if (answer >= 0) return tell(answer, asked);
    clearInterval(telling.current);
    setShown(Infinity);
    setTalk((current) => ({
      ...current,
      asked,
      known: false,
      quick: false,
      turn: current.turn + 1,
    }));
  }

  useEffect(() => {
    const section = document.getElementById("ask");
    if (!section) throw new Error("Missing ask section");
    section.dataset.ready = "";
    section.dispatchEvent(new Event("askready"));
  }, []);

  useEffect(() => {
    const shelf = document.getElementById("shelf");
    if (!shelf) throw new Error("Missing shelf");
    shelf.dataset.pulled = pulled;
    for (const book of shelf.querySelectorAll(".book"))
      book.classList.toggle("out", book.id === `b-${pulled}`);
  }, [pulled]);

  return (
    <>
      <div className="left">
        <h2 id="h-ask">{t.askTitle}</h2>
        <p>{words.askText}</p>
        <Questions
          t={t}
          chosen={talk.answer}
          pressed={talk.known ? talk.answer : -1}
          known={talk.known}
          choose={tell}
        />
        <div id="stove" className="pic" aria-hidden="true" />
      </div>
      <div className="mid">
        <div id="shelf" className="pic" aria-hidden="true" data-pulled={pulled} />
        <div className="chat">
          <div className="chathead">
            <h3>{t.ask}</h3>
          </div>
          <div className="talk">
            <div className="bubble">{talk.asked}</div>
            <div className="answer">
              {talk.known && chosen ? (
                <AnswerText
                  tokens={tokensOf(template)}
                  shown={shown}
                  turn={talk.turn}
                  moments={chosen.moments}
                  cited={talk.cited}
                  showLine={words.showLine}
                  cite={(cited) => reply((current) => ({ ...current, cited }), !talk.quick)}
                />
              ) : (
                words.noModel
              )}
            </div>
            <CiteCard ref={cite} moment={moment} visible={talk.known} locale={locale} />
          </div>
          <output className="sr">
            {talk.quick ? "" : talk.known ? template.replace(/ \{\d\}/g, "") : words.noModel}
          </output>
          <Composer t={t} label={words.askRecordings} scope={words.allRecordings} ask={ask} />
        </div>
        <p className="note">{t.askNote}</p>
      </div>
    </>
  );
}

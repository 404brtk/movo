import { Fragment } from "react";
import { Toggle } from "@/components/ui/toggle";
import type { Moment } from "../../demo/answers";
import { clock } from "../../demo/data";
import { fill } from "../../i18n/fill";

export function AnswerText({
  tokens,
  shown,
  turn,
  moments,
  cited,
  showLine,
  cite,
}: {
  tokens: string[];
  shown: number;
  turn: number;
  moments: readonly Moment[];
  cited: number;
  showLine: string;
  cite: (moment: number) => void;
}) {
  return tokens.map((token, index) => (
    <Fragment key={`${turn} ${index}`}>
      <span className="w" style={{ opacity: index < shown ? 1 : 0 }}>
        {token.split(/(~|\{\d\})/).map((piece, part) => {
          if (piece === "~") return " ";
          const reference = /^\{(\d)\}$/.exec(piece)?.[1];
          const at = reference === undefined ? undefined : moments[Number(reference)];
          if (!at) return piece;
          return (
            <Toggle
              key={part}
              className="moment"
              pressed={Number(reference) === cited}
              onPressedChange={() => cite(Number(reference))}
              aria-label={fill(showLine, { time: clock(at[1]) })}
            >
              {clock(at[1])}
            </Toggle>
          );
        })}
      </span>
      {index < tokens.length - 1 && " "}
    </Fragment>
  ));
}

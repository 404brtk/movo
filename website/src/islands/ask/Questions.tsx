import { useRef } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useThumb } from "../../components/useThumb";
import { answers } from "../../demo/answers";
import type { Messages } from "../../i18n/en";

export function Questions({
  t,
  chosen,
  pressed,
  known,
  choose,
}: {
  t: Messages["demo"];
  chosen: number;
  pressed: number;
  known: boolean;
  choose: (answer: number) => void;
}) {
  const questions = useRef<HTMLDivElement>(null);
  const thumb = useThumb(questions, ".q", pressed);

  return (
    <ToggleGroup
      ref={questions}
      id="qs"
      className="qs w-full"
      aria-label={t.questions}
      value={known ? [String(chosen)] : []}
      onValueChange={([next]) => choose(next === undefined ? chosen : Number(next))}
    >
      <i className="thumb" aria-hidden="true" hidden={pressed < 0} style={thumb} />
      {answers.map(({ question }, index) => (
        <ToggleGroupItem
          key={question}
          value={String(index)}
          className="q h-auto whitespace-normal"
        >
          <span>{t[question]}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

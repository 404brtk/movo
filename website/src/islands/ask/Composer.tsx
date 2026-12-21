import { ArrowUp02Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Icon } from "../../components/Icon";
import type { Messages } from "../../i18n/en";

export function Composer({
  t,
  label,
  scope,
  ask,
}: {
  t: Messages["demo"];
  label: string;
  scope: string;
  ask: (question: string) => void;
}) {
  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        const input = event.currentTarget.elements.namedItem("question");
        if (!(input instanceof HTMLInputElement)) throw new Error("Missing question field");
        const asked = input.value.trim();
        if (!asked) return input.focus();
        input.value = "";
        ask(asked);
      }}
    >
      <Input
        name="question"
        className="shadow-none ring-0 focus-visible:ring-0"
        aria-label={label}
        placeholder={t.askPlaceholder}
        autoComplete="off"
        enterKeyHint="send"
      />
      <div>
        <span>{scope}</span>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger render={<Button type="submit" size="icon" />} aria-label={t.send}>
              <Icon icon={ArrowUp02Icon} />
            </TooltipTrigger>
            <TooltipContent>{t.send}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
    </form>
  );
}

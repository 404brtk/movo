import { Button } from "@/components/ui/button";
import type { Messages } from "../i18n/en";

export function AgentDemo({ t }: { t: Messages["jobs"] }) {
  return (
    <fieldset className="qs" id="jobs" aria-label={t.label}>
      <i className="thumb" aria-hidden="true" />
      {t.tasks.map(({ q, log, end }, i) => (
        <Button
          variant="ghost"
          className="q"
          key={q}
          aria-pressed={i === 0}
          data-q={i}
          data-log={JSON.stringify(log)}
          data-result={end}
        >
          <span>{q}</span>
          <span className="strikes" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </Button>
      ))}
    </fieldset>
  );
}

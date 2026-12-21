import { Icon } from "../components/Icon";
import { Search01Icon } from "@hugeicons/core-free-icons";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { Messages } from "../i18n/en";

export function HeroSearch({ t }: { t: Messages["hero"] }) {
  return (
    <search>
      <form className="find" id="find" data-empty={t.empty} data-none={t.none} data-hits={t.hits}>
        <label className="ask" htmlFor="q">
          {t.trySearch}
        </label>
        <div className="search">
          <Icon icon={Search01Icon} />
          <Input
            id="q"
            defaultValue={t.initial}
            placeholder={t.placeholder}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
          />
        </div>
        <div className="under">
          <div className="found">
            <output id="hits" />
            <a id="jump" href="#read">
              {t.jump}
            </a>
          </div>
          <fieldset className="tries" aria-label={t.suggestions}>
            {[t.birds, t.letter, t.ship].map((text) => (
              <Button type="button" variant="outline" size="sm" key={text}>
                {text}
              </Button>
            ))}
          </fieldset>
        </div>
      </form>
    </search>
  );
}

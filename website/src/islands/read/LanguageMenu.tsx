import { ArrowDown01Icon, GlobeIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "../../components/Icon";
import type { Language } from "../../demo/recording";
import type { Messages } from "../../i18n/en";

const languages: Record<Language, string> = { en: "English", pl: "Polski", es: "Español" };
const isLanguage = (value: unknown): value is Language =>
  typeof value === "string" && Object.hasOwn(languages, value);

export function LanguageMenu({
  t,
  language,
  choose,
}: {
  t: Messages["demo"];
  language: Language;
  choose: (language: Language) => void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        <Icon icon={GlobeIcon} position="inline-start" />
        <span id="lang">{languages[language]}</span>
        <Icon icon={ArrowDown01Icon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        id="m-lang"
        aria-label={t.language}
        sideOffset={6}
        className="reader-menu w-auto min-w-44"
      >
        <DropdownMenuRadioGroup
          value={language}
          onValueChange={(value: unknown) => {
            if (!isLanguage(value)) throw new Error(`Unknown transcript language ${String(value)}`);
            choose(value);
          }}
        >
          {Object.entries(languages).map(([code, name]) => (
            <DropdownMenuRadioItem key={code} value={code} lang={code} closeOnClick>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

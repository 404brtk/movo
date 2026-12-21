import { ArrowDown01Icon, UserMultiple02Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Icon } from "../../components/Icon";
import type { Messages } from "../../i18n/en";
import { fill } from "../../i18n/fill";

export function SpeakersMenu({
  t,
  text,
  recordingId,
  speakers,
  called,
  rename,
}: {
  t: Messages["demo"];
  text: Messages["reader"];
  recordingId: string;
  speakers: string[];
  called: (speaker: string) => string;
  rename: (speaker: string, name: string) => void;
}) {
  return (
    <Popover modal={false}>
      <PopoverTrigger render={<Button variant="outline" />}>
        <Icon icon={UserMultiple02Icon} position="inline-start" />
        {t.speakers}
        <Icon icon={ArrowDown01Icon} />
      </PopoverTrigger>
      <PopoverContent id="m-who" align="start" sideOffset={6} className="reader-menu gap-0">
        {speakers.map((speaker, index) => (
          <label key={`${recordingId} ${speaker}`}>
            {fill(text.speaker, { number: index + 1 })}
            <Input
              className="field"
              defaultValue={called(speaker)}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => rename(speaker, event.target.value.trim())}
            />
          </label>
        ))}
        <small>{text.renameHint}</small>
      </PopoverContent>
    </Popover>
  );
}

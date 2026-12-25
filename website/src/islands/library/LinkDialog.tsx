import { useRef, type RefObject } from "react";
import { Download01Icon, Link01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Icon } from "../../components/Icon";
import type { Messages } from "../../i18n/en";
import { RoomDialog } from "./RoomDialog";

export function LinkDialog({
  t,
  words,
  open,
  setOpen,
  container,
  submit,
}: {
  t: Messages["demo"];
  words: Messages["rooms"];
  open: boolean;
  setOpen: (open: boolean) => void;
  container: RefObject<HTMLElement | null>;
  submit: () => void;
}) {
  const url = useRef<HTMLInputElement>(null);
  return (
    <RoomDialog
      trigger={
        <Button variant="outline">
          <Icon icon={Link01Icon} position="inline-start" />
          {t.fromLink}
        </Button>
      }
      title={words.fromLinks}
      closeLabel={words.close}
      open={open}
      setOpen={setOpen}
      container={container}
      initialFocus={url}
      submit={() => {
        if (!url.current?.value.trim()) return url.current?.focus();
        setOpen(false);
        submit();
      }}
    >
      <label htmlFor="url">{t.addLinks}</label>
      <Input
        ref={url}
        id="url"
        className="field"
        defaultValue="youtube.com/watch?v=north-pier"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        inputMode="url"
        enterKeyHint="go"
      />
      <p>{words.sampleLink}</p>
      <Button type="submit" className="submit-link">
        <Icon icon={Download01Icon} position="inline-start" />
        {t.download}
      </Button>
    </RoomDialog>
  );
}

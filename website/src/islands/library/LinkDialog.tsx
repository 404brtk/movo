import { useRef, type RefObject } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Cancel01Icon, Download01Icon, Link01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Icon } from "../../components/Icon";
import type { Messages } from "../../i18n/en";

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
    <Dialog open={open} onOpenChange={setOpen} modal="trap-focus">
      <DialogTrigger render={<Button variant="outline" />}>
        <Icon icon={Link01Icon} position="inline-start" />
        {t.fromLink}
      </DialogTrigger>
      <DialogPortal container={container}>
        <DialogPrimitive.Popup
          initialFocus={url}
          className={({ open: shown, transitionStatus }) =>
            shown && transitionStatus !== "starting" ? "linkbox on" : "linkbox"
          }
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!url.current?.value.trim()) return url.current?.focus();
              setOpen(false);
              submit();
            }}
          >
            <DialogTitle render={({ children, ...props }) => <h3 {...props}>{children}</h3>}>
              {words.fromLinks}
            </DialogTitle>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <DialogClose
                      render={<Button variant="ghost" size="icon" className="close-link" />}
                    />
                  }
                  aria-label={words.close}
                >
                  <Icon icon={Cancel01Icon} />
                </TooltipTrigger>
                <TooltipContent>{words.close}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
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
          </form>
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  );
}

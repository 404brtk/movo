import type { ReactElement, ReactNode, RefObject } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Icon } from "../../components/Icon";

export function RoomDialog({
  trigger,
  title,
  closeLabel,
  open,
  setOpen,
  container,
  initialFocus,
  submit,
  children,
}: {
  trigger: ReactElement;
  title: string;
  closeLabel: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  container: RefObject<HTMLElement | null>;
  initialFocus: DialogPrimitive.Popup.Props["initialFocus"];
  submit: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={setOpen} modal="trap-focus">
      <DialogTrigger render={trigger} />
      <DialogPortal container={container}>
        <DialogPrimitive.Popup
          initialFocus={initialFocus}
          className={({ open: shown, transitionStatus }) =>
            shown && transitionStatus !== "starting" ? "linkbox on" : "linkbox"
          }
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <form
            ref={(form) => form?.scrollIntoView({ block: "nearest", behavior: "instant" })}
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <DialogTitle render={({ children: text, ...props }) => <h3 {...props}>{text}</h3>}>
              {title}
            </DialogTitle>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <DialogClose
                      render={<Button variant="ghost" size="icon" className="close-link" />}
                    />
                  }
                  aria-label={closeLabel}
                >
                  <Icon icon={Cancel01Icon} />
                </TooltipTrigger>
                <TooltipContent>{closeLabel}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
            {children}
          </form>
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  );
}

import { Toast } from "@base-ui/react/toast";
import {
  ClipboardPasteIcon,
  Copy01Icon,
  Scissor01Icon,
  TextSelectIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ariaShortcut } from "../lib/shortcut-keys.ts";
import { Shortcut } from "./ui/shortcut.tsx";
import { primaryModifier } from "../lib/platform.ts";
import {
  runTextCommand,
  type TextCommand,
  type TextTarget,
  textMenuAttribute,
  textTargetAt,
} from "../lib/text-commands.ts";
import { MenuIcon } from "./menu-icon.tsx";
import { ContextMenu, ContextMenuContent } from "./ui/context-menu.tsx";
import { DropdownMenuItem, DropdownMenuShortcut } from "./ui/dropdown-menu.tsx";

type Request = { target: TextTarget; anchor: { getBoundingClientRect: () => DOMRect } };

const commands: readonly {
  command: TextCommand;
  icon: IconSvgElement;
  keys: string;
  enabled: (target: TextTarget) => boolean;
}[] = [
  {
    command: "cut",
    icon: Scissor01Icon,
    keys: `${primaryModifier}+KeyX`,
    enabled: (target) => target.editable && target.selected,
  },
  {
    command: "copy",
    icon: Copy01Icon,
    keys: `${primaryModifier}+KeyC`,
    enabled: (target) => target.selected,
  },
  {
    command: "paste",
    icon: ClipboardPasteIcon,
    keys: `${primaryModifier}+KeyV`,
    enabled: (target) => target.editable,
  },
  {
    command: "selectAll",
    icon: TextSelectIcon,
    keys: `${primaryModifier}+KeyA`,
    enabled: () => true,
  },
];

export function TextContextMenu() {
  const { t } = useTranslation("common");
  const { add: addToast } = Toast.useToastManager();
  const [request, setRequest] = useState<Request | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const replaceBrowserMenu = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      const target = textTargetAt(event.target);
      if (!target) return;
      const point = new DOMRect(event.clientX, event.clientY);
      setRequest({ target, anchor: { getBoundingClientRect: () => point } });
      setOpen(true);
    };
    document.addEventListener("contextmenu", replaceBrowserMenu);
    return () => document.removeEventListener("contextmenu", replaceBrowserMenu);
  }, []);
  const run = (target: TextTarget, command: TextCommand) =>
    void runTextCommand(target, command).catch((error: unknown) => {
      reportError(error);
      addToast({ title: t("text.failed"), description: t("text.failedDescription") });
    });
  return (
    <ContextMenu open={open} onOpenChange={setOpen}>
      {request ? (
        <ContextMenuContent
          {...{ [textMenuAttribute]: "" }}
          anchor={request.anchor}
          finalFocus={() => request.target.element ?? true}
          className="w-[212px]"
        >
          {commands.map(({ command, icon, keys, enabled }) => (
            <DropdownMenuItem
              key={command}
              aria-keyshortcuts={ariaShortcut(keys)}
              disabled={!enabled(request.target)}
              className={command === "selectAll" ? "mt-1" : undefined}
              onClick={() => run(request.target, command)}
            >
              <MenuIcon icon={icon} />
              {t(`text.${command}`)}
              <DropdownMenuShortcut>
                <Shortcut keys={keys} />
              </DropdownMenuShortcut>
            </DropdownMenuItem>
          ))}
        </ContextMenuContent>
      ) : null}
    </ContextMenu>
  );
}

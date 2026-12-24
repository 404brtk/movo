import { type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SidebarRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ContentAreaContext } from "../lib/content-area.ts";
import type { PanelMotion, SetPanelOpen, SidePanelName } from "../lib/side-panels.ts";
import { cn } from "../lib/utils.ts";
import { windowFrame } from "../lib/window-frame.ts";
import { SegmentedChoice } from "./segmented-choice.tsx";
import { Button } from "./ui/button.tsx";

export function SidePanel({
  label,
  title,
  switcher,
  triggerId,
  actions,
  closeLabel,
  open,
  covered = false,
  motion,
  onOpenChange,
  onEscape,
  children,
}: {
  label: string;
  title: string;
  switcher: ReactNode;
  triggerId: string;
  actions?: ReactNode;
  closeLabel: string;
  open: boolean;
  covered?: boolean;
  motion: PanelMotion;
  onOpenChange: SetPanelOpen;
  onEscape?: (() => void) | undefined;
  children: ReactNode;
}) {
  const area = useContext(ContentAreaContext);
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  if (!open && present && motion === "none") setPresent(false);

  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement;
  }, [open]);

  useEffect(() => {
    if (!open || covered) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      const inside = event.target instanceof Node && panel.current?.contains(event.target);
      if (event.key !== "Escape" || event.defaultPrevented || !inside) return;
      if (onEscape) onEscape();
      else {
        onOpenChange(false, "keyboard");
        returnFocus(opener.current, triggerId);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open, covered, triggerId, onEscape, onOpenChange]);

  if (!area || !present) return null;
  return createPortal(
    <aside
      ref={panel}
      aria-label={label}
      aria-hidden={!open || covered || undefined}
      inert={!open || covered}
      data-side-panel=""
      data-motion={motion}
      data-closed={open ? undefined : ""}
      data-covered={covered ? "" : undefined}
      onTransitionEnd={(event) => {
        if (!open && event.target === event.currentTarget) setPresent(false);
      }}
      className={cn(
        "side-panel absolute inset-0 z-40 flex flex-col bg-background min-[700px]:inset-auto min-[700px]:top-2 min-[700px]:right-4 min-[700px]:bottom-4 min-[700px]:w-[392px] min-[700px]:rounded-[16px] min-[700px]:not-data-covered:shadow-sheet",
        windowFrame === null && "max-[700px]:fixed",
      )}
    >
      <div className="relative z-10 flex h-12 shrink-0 items-center gap-0.5 rounded-t-[inherit] bg-background pr-2 pl-4 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-linear-to-b after:from-background after:to-transparent">
        <div className="min-w-0 flex-1">
          <h2
            className={cn(
              "truncate text-[13.5px] font-semibold",
              switcher ? "max-[60rem]:sr-only" : null,
            )}
          >
            {title}
          </h2>
          {switcher ? <div className="-ml-1 min-[60rem]:hidden">{switcher}</div> : null}
        </div>
        {actions}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={closeLabel}
          onClick={() => {
            onOpenChange(false);
            returnFocus(opener.current, triggerId);
          }}
        >
          <HugeiconsIcon icon={SidebarRight01Icon} aria-hidden="true" />
        </Button>
      </div>
      {children}
    </aside>,
    area,
  );
}

function returnFocus(opener: Element | null, triggerId: string) {
  requestAnimationFrame(() => {
    const target =
      opener instanceof HTMLElement && opener.isConnected && opener !== document.body
        ? opener
        : document.getElementById(triggerId);
    target?.focus({ preventScroll: true });
  });
}

export function SidePanelSwitch({
  shown,
  onSwitch,
}: {
  shown: SidePanelName;
  onSwitch: (panel: SidePanelName) => void;
}) {
  const { t } = useTranslation(["ask", "transcript"]);
  return (
    <SegmentedChoice
      label={t("ask:panel")}
      value={shown}
      options={[
        ["ask", t("ask:title")],
        ["history", t("transcript:history")],
      ]}
      onValueChange={(next) => {
        onSwitch(next);
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLElement>("[data-side-panel]:not([inert]) [aria-pressed=true]")
            ?.focus({ preventScroll: true }),
        );
      }}
    />
  );
}

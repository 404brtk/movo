import { ScrollArea } from "@base-ui/react/scroll-area";
import { type ReactNode, useCallback, useState } from "react";
import { ContentAreaContext } from "../lib/content-area.ts";
import { bindContentScroll, contentId } from "../lib/content-scroll.ts";

export function AppContent({ children }: { children: ReactNode }) {
  const [area, setArea] = useState<HTMLElement | null>(null);
  const bindArea = useCallback((element: HTMLDivElement | null) => {
    setArea(element);
    return bindContentScroll(element);
  }, []);
  return (
    <ScrollArea.Root ref={bindArea} className="min-w-0">
      <ScrollArea.Viewport
        id={contentId}
        className="relative h-full scroll-pt-(--pinned-transcript) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring data-scroll-focus:outline-none"
      >
        <ScrollArea.Content className="min-w-0!">
          <ContentAreaContext value={area}>{children}</ContentAreaContext>
        </ScrollArea.Content>
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar data-content-scrollbar="">
        <ScrollArea.Thumb className="relative w-full" />
      </ScrollArea.Scrollbar>
    </ScrollArea.Root>
  );
}

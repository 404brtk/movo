import { ScrollArea } from "@base-ui/react/scroll-area";
import type { ReactNode } from "react";
import { bindContentScroll, contentId } from "../lib/content-scroll.ts";

export function AppContent({ children }: { children: ReactNode }) {
  return (
    <ScrollArea.Root ref={bindContentScroll} className="min-w-0">
      <ScrollArea.Viewport
        id={contentId}
        className="relative h-full scroll-pt-(--pinned-transcript) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring data-scroll-focus:outline-none"
      >
        <ScrollArea.Content className="min-w-0!">{children}</ScrollArea.Content>
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar data-content-scrollbar="">
        <ScrollArea.Thumb className="relative w-full" />
      </ScrollArea.Scrollbar>
    </ScrollArea.Root>
  );
}

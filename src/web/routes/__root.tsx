import { ScrollArea } from "@base-ui/react/scroll-area";
import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet, useLocation } from "@tanstack/react-router";
import { isTauri } from "@tauri-apps/api/core";
import { AppHeader } from "../components/app-header.tsx";
import { NotFound } from "../components/not-found.tsx";
import { QuitDialog } from "../components/quit-dialog.tsx";
import { TextContextMenu } from "../components/text-context-menu.tsx";
import { ToastProvider } from "../components/toaster.tsx";
import { bindContentScroll, contentId } from "../lib/content-scroll.ts";
import { useDesktopNotifications } from "../lib/desktop-notifications.ts";
import { useRestorePendingUpdate, useUpdateAnnouncement } from "../lib/desktop-updates.ts";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
  notFoundComponent: () => <NotFound />,
});

function Root() {
  const pathname = useLocation({ select: (location) => location.pathname });
  return pathname === "/capture" ? <Outlet /> : <Workspace />;
}

function Workspace() {
  useDesktopNotifications();
  useRestorePendingUpdate();
  useUpdateAnnouncement();
  return (
    <ToastProvider>
      <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] [--app-header-height:3.5rem]">
        <AppHeader />
        <ScrollArea.Root ref={bindContentScroll} className="min-w-0">
          <ScrollArea.Viewport
            id={contentId}
            className="h-full scroll-pt-(--pinned-transcript) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring data-scroll-focus:outline-none"
          >
            <ScrollArea.Content className="min-w-0!">
              <Outlet />
            </ScrollArea.Content>
          </ScrollArea.Viewport>
          <ScrollArea.Scrollbar data-content-scrollbar="">
            <ScrollArea.Thumb className="relative w-full" />
          </ScrollArea.Scrollbar>
        </ScrollArea.Root>
      </div>
      {isTauri() ? (
        <>
          <QuitDialog />
          <TextContextMenu />
        </>
      ) : null}
    </ToastProvider>
  );
}

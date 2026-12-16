import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { isTauri } from "@tauri-apps/api/core";
import { AppHeader } from "../components/app-header.tsx";
import { NotFound } from "../components/not-found.tsx";
import { QuitDialog } from "../components/quit-dialog.tsx";
import { TextContextMenu } from "../components/text-context-menu.tsx";
import { ToastProvider } from "../components/toaster.tsx";
import { useDesktopNotifications } from "../lib/desktop-notifications.ts";
import { useRestorePendingUpdate, useUpdateAnnouncement } from "../lib/desktop-updates.ts";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
  notFoundComponent: () => <NotFound />,
});

function Root() {
  useDesktopNotifications();
  useRestorePendingUpdate();
  useUpdateAnnouncement();
  return (
    <ToastProvider>
      <div className="min-h-svh">
        <AppHeader />
        <Outlet />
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

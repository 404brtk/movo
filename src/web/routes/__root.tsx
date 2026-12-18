import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet, useLocation } from "@tanstack/react-router";
import { isTauri } from "@tauri-apps/api/core";
import { AppContent } from "../components/app-content.tsx";
import { AppHeader } from "../components/app-header.tsx";
import { NotFound } from "../components/not-found.tsx";
import { Onboarding } from "../components/onboarding.tsx";
import { QuitDialog } from "../components/quit-dialog.tsx";
import { TextContextMenu } from "../components/text-context-menu.tsx";
import { ToastProvider } from "../components/toaster.tsx";
import { useDesktopNotifications } from "../lib/desktop-notifications.ts";
import { useRestorePendingUpdate, useUpdateAnnouncement } from "../lib/desktop-updates.ts";
import { useOnboarding } from "../lib/onboarding.ts";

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
  const onboarding = useOnboarding();
  return (
    <ToastProvider>
      <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] [--app-header-height:3.5rem]">
        {onboarding.state === "active" ? (
          <Onboarding onDone={onboarding.finish} />
        ) : onboarding.state === "checking" ? (
          <AppHeader center={<span />} />
        ) : (
          <>
            <AppHeader />
            <AppContent>
              <Outlet />
            </AppContent>
          </>
        )}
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

import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet, useLocation } from "@tanstack/react-router";
import { isTauri } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { AppContent } from "../components/app-content.tsx";
import { AppHeader } from "../components/app-header.tsx";
import { NotFound } from "../components/not-found.tsx";
import { Onboarding } from "../components/onboarding.tsx";
import { QuitDialog } from "../components/quit-dialog.tsx";
import { Spinner } from "../components/spinner.tsx";
import { TextContextMenu } from "../components/text-context-menu.tsx";
import { ToastProvider } from "../components/toaster.tsx";
import { Button } from "../components/ui/button.tsx";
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
  const { t } = useTranslation("settings");
  useDesktopNotifications();
  useRestorePendingUpdate();
  useUpdateAnnouncement();
  const onboarding = useOnboarding();
  return (
    <ToastProvider>
      <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] [--app-header-height:3.5rem]">
        {onboarding.state === "active" ? (
          <Onboarding
            onDone={onboarding.finish}
            finishing={onboarding.finishing}
            finishError={onboarding.finishError}
          />
        ) : onboarding.state === "checking" ? (
          <AppHeader center={<span />} activity={false} />
        ) : onboarding.state === "error" ? (
          <>
            <AppHeader center={<span />} activity={false} />
            <AppContent>
              <main className="mx-auto max-w-[480px] px-5 pt-16">
                <div role="alert" className="space-y-4 rounded-lg border p-6">
                  <p className="text-sm">{onboarding.error}</p>
                  <Button
                    variant="outline"
                    aria-busy={onboarding.retrying}
                    disabled={onboarding.retrying}
                    onClick={onboarding.retry}
                  >
                    {onboarding.retrying ? <Spinner /> : null}
                    {t("tryAgain")}
                  </Button>
                </div>
              </main>
            </AppContent>
          </>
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

import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { Link, useMatchRoute } from "@tanstack/react-router";
import logo from "../assets/logo.svg";
import { cn } from "../lib/utils.ts";
import { useFullscreen, windowFrame } from "../lib/window-frame.ts";
import { CaptureActivity } from "./capture-activity.tsx";
import { DownloadActivity } from "./download-activity.tsx";
import { toggleVariants } from "./ui/toggle.tsx";
import { toggleGroupVariants } from "./ui/toggle-group.tsx";
import { WindowControls } from "./window-controls.tsx";

const tabClassName = cn(toggleVariants({ variant: "segmented" }), "max-sm:px-2");
const titleBarClassName =
  "z-30 grid grid-cols-[1fr_auto_1fr] grid-rows-[var(--app-header-height)] items-center gap-x-4 bg-background select-none max-sm:has-[>nav]:grid-cols-[1fr_auto] max-sm:[&>nav]:row-start-2 max-sm:[&>nav]:col-span-full max-sm:[&>nav]:mb-3 max-sm:[&>nav]:justify-self-center";

function HeaderActivity({ interactive }: { interactive: boolean }) {
  return (
    <>
      <CaptureActivity />
      <DownloadActivity interactive={interactive} />
    </>
  );
}

export function AppHeader({ center, activity = true }: { center?: ReactNode; activity?: boolean }) {
  const matchRoute = useMatchRoute();
  const onRecording = Boolean(matchRoute({ to: "/media/$mediaId" }));
  if (windowFrame === "controls")
    return (
      <header
        className={cn(
          titleBarClassName,
          "[app-region:drag] [&_:is(a,button)]:[app-region:no-drag] [&>a]:ml-6",
        )}
      >
        <HeaderContent onRecording={onRecording} center={center} />
        <div className="flex h-full items-center gap-4 justify-self-end">
          {activity ? <HeaderActivity interactive={center === undefined} /> : null}
          <WindowControls />
        </div>
      </header>
    );
  if (windowFrame === "inset")
    return <InsetHeader onRecording={onRecording} center={center} activity={activity} />;
  return (
    <header className="z-30 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-background px-4 py-3 sm:grid sm:h-(--app-header-height) sm:grid-cols-[1fr_auto_1fr] sm:px-6 sm:py-0">
      <HeaderContent onRecording={onRecording} center={center} wraps />
      <div className="flex items-center gap-4 justify-self-end max-sm:order-last">
        {activity ? <HeaderActivity interactive={center === undefined} /> : null}
      </div>
    </header>
  );
}

function InsetHeader({
  onRecording,
  center,
  activity,
}: {
  onRecording: boolean;
  center: ReactNode;
  activity: boolean;
}) {
  const fullscreen = useFullscreen();
  return (
    <header
      data-tauri-drag-region="deep"
      className={cn(titleBarClassName, fullscreen ? "[&>a]:ml-6" : "[&>a]:ml-24")}
    >
      <HeaderContent onRecording={onRecording} center={center} />
      <div className="mr-6 flex items-center gap-4 justify-self-end">
        {activity ? <HeaderActivity interactive={center === undefined} /> : null}
      </div>
    </header>
  );
}

function HeaderContent({
  onRecording,
  center,
  wraps = false,
}: {
  onRecording: boolean;
  center: ReactNode;
  wraps?: boolean;
}) {
  const { t } = useTranslation("common");
  const matchRoute = useMatchRoute();
  const insideLibrary = onRecording || Boolean(matchRoute({ to: "/downloads" }));
  return (
    <>
      <Link
        to="/"
        aria-label={t("home")}
        className="flex items-center gap-[7px] justify-self-start rounded-sm text-[17px] font-[650] tracking-[-0.04em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <img src={logo} alt={""} className="h-[22px]" />
        <span className="max-[440px]:hidden">movo</span>
      </Link>
      {center ?? (
        <nav
          aria-label={t("main")}
          className={cn(
            toggleGroupVariants({ variant: "segmented" }),
            wraps && "max-sm:order-last max-sm:mx-auto",
          )}
        >
          <Link
            to="/"
            activeOptions={{ exact: true, includeSearch: false }}
            data-pressed={insideLibrary ? "" : undefined}
            className={tabClassName}
          >
            {t("library")}
          </Link>
          <Link to="/ask" search={{}} className={tabClassName}>
            {t("ask")}
          </Link>
          <Link to="/settings" className={tabClassName}>
            {t("settings")}
          </Link>
        </nav>
      )}
    </>
  );
}

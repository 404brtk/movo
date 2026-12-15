import { useTranslation } from "react-i18next";
import { Link, useMatchRoute } from "@tanstack/react-router";
import logo from "../assets/logo.svg";
import { cn } from "../lib/utils.ts";
import { useFullscreen, windowFrame } from "../lib/window-frame.ts";
import { DownloadActivity } from "./download-activity.tsx";
import { toggleVariants } from "./ui/toggle.tsx";
import { toggleGroupVariants } from "./ui/toggle-group.tsx";
import { WindowControls } from "./window-controls.tsx";

const tabClassName = cn(toggleVariants({ variant: "segmented" }), "max-sm:px-2");
const titleBarClassName =
  "sticky top-0 z-30 grid h-14 grid-cols-[1fr_auto_1fr] items-center gap-x-4 bg-background select-none";

export function AppHeader() {
  const matchRoute = useMatchRoute();
  const onRecording = Boolean(matchRoute({ to: "/media/$mediaId" }));
  if (windowFrame === "controls")
    return (
      <header
        className={cn(
          titleBarClassName,
          "pl-6 [app-region:drag] [&_:is(a,button)]:[app-region:no-drag]",
        )}
      >
        <HeaderContent onRecording={onRecording} />
        <div className="flex h-full items-center gap-4 justify-self-end">
          <DownloadActivity />
          <WindowControls />
        </div>
      </header>
    );
  if (windowFrame === "inset") return <InsetHeader onRecording={onRecording} />;
  return (
    <header
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-background px-4 py-3 sm:grid sm:h-14 sm:grid-cols-[1fr_auto_1fr] sm:px-6 sm:py-0",
        onRecording && "sm:sticky sm:top-0 sm:z-30",
      )}
    >
      <HeaderContent onRecording={onRecording} wraps />
      <DownloadActivity className="justify-self-end max-sm:order-last" />
    </header>
  );
}

function InsetHeader({ onRecording }: { onRecording: boolean }) {
  const fullscreen = useFullscreen();
  return (
    <header
      data-tauri-drag-region="deep"
      className={cn(titleBarClassName, "pr-6", fullscreen ? "pl-6" : "pl-[88px]")}
    >
      <HeaderContent onRecording={onRecording} />
      <DownloadActivity className="justify-self-end" />
    </header>
  );
}

function HeaderContent({ onRecording, wraps = false }: { onRecording: boolean; wraps?: boolean }) {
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
    </>
  );
}

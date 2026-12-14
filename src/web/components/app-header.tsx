import { useTranslation } from "react-i18next";
import { Link, useMatchRoute } from "@tanstack/react-router";
import logo from "../assets/logo.svg";
import { cn } from "../lib/utils.ts";
import { DownloadActivity } from "./download-activity.tsx";
import { toggleVariants } from "./ui/toggle.tsx";
import { toggleGroupVariants } from "./ui/toggle-group.tsx";

const tabClassName = cn(toggleVariants({ variant: "segmented" }), "max-sm:px-2");

export function AppHeader() {
  const { t } = useTranslation("common");
  const matchRoute = useMatchRoute();
  const onRecording = Boolean(matchRoute({ to: "/media/$mediaId" }));
  const insideLibrary = onRecording || Boolean(matchRoute({ to: "/downloads" }));
  return (
    <header
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-background px-4 py-3 sm:grid sm:h-14 sm:grid-cols-[1fr_auto_1fr] sm:px-6 sm:py-0",
        onRecording && "sm:sticky sm:top-0 sm:z-30",
      )}
    >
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
          "max-sm:order-last max-sm:mx-auto",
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
      <DownloadActivity />
    </header>
  );
}

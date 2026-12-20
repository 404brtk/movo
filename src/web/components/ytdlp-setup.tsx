import type { RefObject } from "react";
import { Link01Icon } from "@hugeicons/core-free-icons";
import { useTranslation } from "react-i18next";
import { installYtdlp, ytdlpOptions } from "../lib/api.ts";
import { ToolSetup } from "./tool-setup.tsx";

export function YtdlpSetup({
  returnFocus,
  onClose,
  className,
}: {
  returnFocus?: RefObject<HTMLElement | null>;
  onClose?: () => void;
  className?: string;
}) {
  const { t } = useTranslation(["settings", "errors"]);

  return (
    <ToolSetup
      icon={Link01Icon}
      title="yt-dlp"
      readyTitle={t("downloaderReady")}
      name="yt-dlp"
      description={t("downloaderPurpose")}
      options={ytdlpOptions}
      install={installYtdlp}
      tools={(status) => ({ "yt-dlp": status.ytdlp })}
      manualSetup={t("errors:manualDownloader")}
      readyMessage={t("checkLink")}
      returnFocus={returnFocus}
      onClose={onClose}
      className={className}
    />
  );
}

import { useTranslation } from "react-i18next";
import { installYtdlp, ytdlpOptions } from "../lib/api.ts";
import { ToolSetup } from "./tool-setup.tsx";

export function YtdlpSetup({ onClose, className }: { onClose: () => void; className?: string }) {
  const { t } = useTranslation(["settings", "errors"]);

  return (
    <ToolSetup
      id="ytdlp-setup"
      title={t("downloaderRequired")}
      readyTitle={t("downloaderReady")}
      name="yt-dlp"
      description={t("downloaderIntro")}
      options={ytdlpOptions}
      install={installYtdlp}
      tools={(status) => ({ "yt-dlp": status.ytdlp })}
      provider={t("official")}
      manualSetup={t("errors:manualDownloader")}
      readyMessage={t("downloaderReadyMessage")}
      onClose={onClose}
      className={className}
    />
  );
}

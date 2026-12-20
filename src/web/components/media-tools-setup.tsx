import { useTranslation } from "react-i18next";
import { installMediaTools, mediaToolsOptions } from "../lib/api.ts";
import { ToolSetup } from "./tool-setup.tsx";

export function MediaToolsSetup({
  onClose,
  className,
  readyMessage,
}: {
  onClose: () => void;
  className?: string;
  readyMessage?: string;
}) {
  const { t } = useTranslation(["settings", "errors"]);

  return (
    <ToolSetup
      id="media-tools-setup"
      title={t("mediaToolsRequired")}
      readyTitle={t("mediaToolsReady")}
      name={t("mediaToolsName")}
      description={t("mediaToolsDescription")}
      options={mediaToolsOptions}
      install={installMediaTools}
      tools={(status) => ({ FFprobe: status.ffprobe, FFmpeg: status.ffmpeg })}
      provider={t("independent")}
      manualSetup={t("errors:manualTools")}
      readyMessage={readyMessage ?? t("mediaToolsReadyMessage")}
      onClose={onClose}
      className={className}
    />
  );
}

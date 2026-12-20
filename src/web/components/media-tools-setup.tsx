import type { RefObject } from "react";
import { Wrench01Icon } from "@hugeicons/core-free-icons";
import { useTranslation } from "react-i18next";
import { installMediaTools, mediaToolsOptions } from "../lib/api.ts";
import { ToolSetup } from "./tool-setup.tsx";

export function MediaToolsSetup({
  returnFocus,
  onClose,
  className,
  readyMessage,
}: {
  returnFocus?: RefObject<HTMLElement | null>;
  onClose?: () => void;
  className?: string;
  readyMessage?: string;
}) {
  const { t } = useTranslation(["settings", "errors"]);

  return (
    <ToolSetup
      icon={Wrench01Icon}
      title={onClose ? t("mediaPackage") : t("mediaTools")}
      readyTitle={t("mediaToolsReady")}
      name={t("mediaToolsName")}
      description={t("mediaToolsPurpose")}
      options={mediaToolsOptions}
      install={installMediaTools}
      tools={(status) => ({ FFprobe: status.ffprobe, FFmpeg: status.ffmpeg })}
      manualSetup={t("errors:manualTools")}
      readyMessage={readyMessage ?? t("importReady")}
      returnFocus={returnFocus}
      onClose={onClose}
      className={className}
    />
  );
}

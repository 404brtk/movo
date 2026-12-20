import { Wrench01Icon } from "@hugeicons/core-free-icons";
import { useTranslation } from "react-i18next";
import { installMediaTools, mediaToolsOptions } from "../lib/api.ts";
import { ToolSetup, type ToolSetupContext } from "./tool-setup.tsx";

export function MediaToolsSetup({
  readyMessage,
  ...context
}: ToolSetupContext & { readyMessage?: string }) {
  const { t } = useTranslation(["settings", "errors"]);

  return (
    <ToolSetup
      icon={Wrench01Icon}
      title={context.mode === "settings" ? t("mediaTools") : t("mediaPackage")}
      readyTitle={t("mediaToolsReady")}
      name={t("mediaToolsName")}
      description={t("mediaToolsPurpose")}
      options={mediaToolsOptions}
      install={installMediaTools}
      tools={(status) => ({ FFprobe: status.ffprobe, FFmpeg: status.ffmpeg })}
      manualSetup={t("errors:manualTools")}
      readyMessage={readyMessage ?? t("importReady")}
      {...context}
    />
  );
}

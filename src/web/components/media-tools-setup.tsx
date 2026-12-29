import { Wrench01Icon } from "@hugeicons/core-free-icons";
import { useTranslation } from "react-i18next";
import { installMediaTools, mediaToolsOptions, removeMediaTools } from "../lib/api.ts";
import { ToolSetup, type ToolSetupContext } from "./tool-setup.tsx";

export function MediaToolsSetup(props: ToolSetupContext & { readyMessage?: string }) {
  const { t } = useTranslation(["settings", "errors"]);

  return (
    <ToolSetup
      icon={Wrench01Icon}
      title={props.mode === "settings" ? t("mediaTools") : t("mediaPackage")}
      readyTitle={t("mediaToolsReady")}
      name={t("mediaToolsName")}
      description={t("mediaToolsPurpose")}
      options={mediaToolsOptions}
      install={installMediaTools}
      remove={removeMediaTools}
      tools={(status) => ({ FFprobe: status.ffprobe, FFmpeg: status.ffmpeg })}
      manualSetup={t("errors:manualTools")}
      {...props}
    />
  );
}

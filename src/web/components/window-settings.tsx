import { useId } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { Schema } from "effect";
import { windowPreferencesKey } from "../lib/desktop-closing.ts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select.tsx";
import { Switch } from "./ui/switch.tsx";

const Preferences = Schema.Struct({
  closeAction: Schema.Literals(["ask", "minimize", "quit"]),
  rememberWindow: Schema.Boolean,
});

export function WindowSettings() {
  const { t } = useTranslation("settings");
  const actions = {
    ask: t("closeAction.ask"),
    minimize: t("closeAction.minimize"),
    quit: t("closeAction.quit"),
  };
  const closeId = useId();
  const rememberId = useId();
  const client = useQueryClient();
  const settings = useQuery({
    queryKey: windowPreferencesKey,
    queryFn: async () => Schema.decodeUnknownSync(Preferences)(await invoke("window_preferences")),
    staleTime: Infinity,
  });
  const save = useMutation({
    mutationFn: (preferences: typeof Preferences.Type) =>
      invoke<void>("set_window_preferences", { preferences }),
    onSuccess: (_, preferences) => client.setQueryData(windowPreferencesKey, preferences),
  });
  if (settings.isError) return <p role="alert">{t("windowLoadError")}</p>;
  if (settings.isPending) return null;
  const current = save.isPending ? save.variables : settings.data;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3.5 py-3">
        <div className="min-w-52 flex-1">
          <span id={closeId} className="text-[13.5px] font-medium">
            {t("whenClosing")}
          </span>
          <p
            id={`${closeId}-description`}
            className="mt-px text-xs/[18px] text-pretty text-muted-foreground"
          >
            {t(`closeDescription.${current.closeAction}`)}
          </p>
        </div>
        <Select
          items={actions}
          disabled={save.isPending}
          value={current.closeAction}
          onValueChange={(closeAction) => {
            if (closeAction) save.mutate({ ...current, closeAction });
          }}
        >
          <SelectTrigger
            className="w-56 max-w-full"
            aria-labelledby={closeId}
            aria-describedby={`${closeId}-description`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(actions).map(([key, label]) => (
              <SelectItem key={key} value={key}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center justify-between gap-3.5 py-3">
        <label htmlFor={rememberId} className="text-[13.5px] font-medium">
          {t("rememberWindow")}
        </label>
        <Switch
          id={rememberId}
          checked={current.rememberWindow}
          disabled={save.isPending}
          onCheckedChange={(rememberWindow) => save.mutate({ ...current, rememberWindow })}
        />
      </div>
      {save.isError ? (
        <p role="alert" className="text-xs text-destructive">
          {t("windowSaveError")}
        </p>
      ) : null}
    </>
  );
}

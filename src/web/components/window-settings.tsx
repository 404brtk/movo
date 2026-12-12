import { useId } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { Schema } from "effect";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select.tsx";
import { Switch } from "./ui/switch.tsx";

const Preferences = Schema.Struct({
  closeAction: Schema.Literals(["ask", "minimize", "quit"]),
  rememberWindow: Schema.Boolean,
});
const actions = {
  ask: "Ask every time",
  minimize: "Minimize to tray",
  quit: "Quit application",
};
const descriptions = {
  ask: "Choose whether to quit or keep jobs running in the background.",
  minimize: "Keep jobs running. If the tray is unavailable, movo stays minimized.",
  quit: "Closing the window stops active imports, downloads and transcriptions.",
};
const queryKey = ["desktop", "window"];

export function WindowSettings() {
  const closeId = useId();
  const rememberId = useId();
  const client = useQueryClient();
  const settings = useQuery({
    queryKey,
    queryFn: async () => Schema.decodeUnknownSync(Preferences)(await invoke("window_preferences")),
    staleTime: Infinity,
  });
  const save = useMutation({
    mutationFn: (preferences: typeof Preferences.Type) =>
      invoke<void>("set_window_preferences", { preferences }),
    onSuccess: (_, preferences) => client.setQueryData(queryKey, preferences),
  });
  if (settings.isError) return <p role="alert">Could not load window preferences.</p>;
  if (settings.isPending) return null;
  const current = save.isPending ? save.variables : settings.data;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3.5 py-3">
        <div className="min-w-52 flex-1">
          <span id={closeId} className="text-[13.5px] font-medium">
            When closing the window
          </span>
          <p
            id={`${closeId}-description`}
            className="mt-px text-xs/[18px] text-pretty text-muted-foreground"
          >
            {descriptions[current.closeAction]}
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
            className="w-48"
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
          Remember window size and position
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
          Could not save window preferences.
        </p>
      ) : null}
    </>
  );
}

import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { Schema } from "effect";

const DesktopPreferences = Schema.Struct({
  closeAction: Schema.Literals(["ask", "minimize", "quit"]),
  rememberWindow: Schema.Boolean,
  checkUpdates: Schema.Boolean,
});
export type DesktopPreferences = typeof DesktopPreferences.Type;

export const desktopPreferencesOptions = queryOptions({
  queryKey: ["desktop", "preferences"],
  queryFn: async () =>
    Schema.decodeUnknownSync(DesktopPreferences)(await invoke("window_preferences")),
  staleTime: Infinity,
});

export function useSaveDesktopPreferences() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (preferences: DesktopPreferences) =>
      invoke<void>("set_window_preferences", { preferences }),
    onSuccess: (_, preferences) =>
      client.setQueryData(desktopPreferencesOptions.queryKey, preferences),
  });
}

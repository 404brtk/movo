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
  networkMode: "always",
});

export function useSaveDesktopPreferences() {
  const client = useQueryClient();
  return useMutation({
    scope: { id: "desktop-preferences" },
    networkMode: "always",
    mutationFn: async (change: Partial<DesktopPreferences>) => {
      const current = client.getQueryData(desktopPreferencesOptions.queryKey);
      if (!current) throw new Error("Desktop preferences are not loaded.");
      const preferences = { ...current, ...change };
      await invoke<void>("set_window_preferences", { preferences });
      return preferences;
    },
    onSuccess: (preferences) =>
      client.setQueryData(desktopPreferencesOptions.queryKey, preferences),
  });
}

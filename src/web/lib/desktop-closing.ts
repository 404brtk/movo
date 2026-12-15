import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useEffectEvent } from "react";

export const windowPreferencesKey = ["desktop", "window"] as const;

export type CloseChoice = "quit" | "keepRunning";

export const closeWindow = (choice: CloseChoice, remember: boolean) =>
  invoke<void>("close_window", { choice, remember });

export function useCloseRequests(onRequest: () => Promise<void>) {
  const request = useEffectEvent(onRequest);
  useEffect(() => {
    const listener = listen("close-requested", () => void request().catch(reportError));
    void listener.then(() => invoke("answer_close_requests")).catch(reportError);
    return () => {
      void listener.then((unlisten) => unlisten()).catch(reportError);
    };
  }, []);
}

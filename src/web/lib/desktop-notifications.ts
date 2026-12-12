import { useNavigate } from "@tanstack/react-router";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Schema } from "effect";
import { useEffect } from "react";
import { MediaId } from "../../shared/contracts/media.ts";

const preference = "movo.desktop.notifications";
const Destination = Schema.Struct({
  target: Schema.Literals(["library", "downloads", "settings"]),
  mediaId: Schema.NullOr(MediaId),
});

export function notificationsEnabled() {
  return localStorage.getItem(preference) !== "false";
}

const enable = (enabled: boolean) => invoke<void>("enable_notifications", { enabled });

export async function setNotifications(enabled: boolean) {
  const previous = notificationsEnabled();
  localStorage.setItem(preference, String(enabled));
  try {
    await enable(enabled);
  } catch (cause) {
    localStorage.setItem(preference, String(previous));
    throw new Error("Could not change notifications.", { cause });
  }
}

export function useDesktopNotifications() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!isTauri()) return undefined;
    const listener = listen("notification-click", ({ payload }) => {
      const { target, mediaId } = Schema.decodeUnknownSync(Destination)(payload);
      if (mediaId) void navigate({ to: "/media/$mediaId", params: { mediaId } });
      else
        void navigate({
          to: target === "library" ? "/" : target === "downloads" ? "/downloads" : "/settings",
        });
    });
    void listener.then(() => enable(notificationsEnabled())).catch(reportError);
    return () => {
      void listener.then((unlisten) => unlisten()).catch(reportError);
    };
  }, [navigate]);
}

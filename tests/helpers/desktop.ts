import type { Page } from "@playwright/test";
import { build } from "esbuild";

type Handler = (args: Record<string, unknown>) => unknown;

export const rejection = (value: unknown) => ({ desktopRejection: value });

export async function desktop(
  page: Page,
  handlers: Record<string, Handler> = {},
  windowFrame?: "controls" | "inset",
) {
  const calls: { command: string; args: Record<string, unknown> }[] = [];
  await page.exposeFunction(
    "desktopInvoke",
    (command: string, args: Record<string, unknown> = {}) => {
      calls.push({ command, args });
      const handle = handlers[command];
      if (handle) return handle(args);
      if (command === "pending_update") return null;
      if (command === "capture_support") return { unavailable: null, systemPausesPlayback: false };
      if (command === "capture_status") return { state: "idle" };
      if (command === "capture_microphones") return [];
      if (command === "capture_shortcut")
        return {
          keys: null,
          capturesSystem: false,
          availability: "ready",
          command: "movo --toggle-capture",
        };
      if (
        command === "set_desktop_language" ||
        command === "enable_notifications" ||
        command === "answer_close_requests" ||
        command === "pause_capture_shortcut" ||
        command === "fit_capture_picker" ||
        command === "preview_microphone" ||
        command === "stop_microphone_preview"
      )
        return undefined;
      throw new Error(`Unexpected desktop command: ${command}`);
    },
  );
  const result = await build({
    entryPoints: ["tests/helpers/desktop-bridge.ts"],
    bundle: true,
    write: false,
  });
  const script = result.outputFiles[0];
  if (!script) throw new Error("Missing desktop test bridge");
  if (windowFrame)
    await page.addInitScript((frame) => Reflect.set(window, "movoWindowFrame", frame), windowFrame);
  await page.addInitScript({ content: script.text });
  return {
    callsFor: (command: string) =>
      calls.filter((call) => call.command === command).map((call) => call.args),
    emit: (event: string, payload: unknown) =>
      page.evaluate((message) => window.desktopEmit(message.event, message.payload), {
        event,
        payload,
      }),
  };
}

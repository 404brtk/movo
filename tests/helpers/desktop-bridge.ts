import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { InvokeArgs } from "@tauri-apps/api/core";

declare global {
  interface Window {
    desktopInvoke(command: string, args?: InvokeArgs): Promise<unknown>;
    desktopEmit: typeof emit;
  }
}

Object.assign(window, { isTauri: true, desktopEmit: emit });
mockIPC(
  async (command, args) => {
    const result = await window.desktopInvoke(command, args);
    if (typeof result === "object" && result !== null && "desktopRejection" in result)
      throw result.desktopRejection;
    return result;
  },
  { shouldMockEvents: true },
);
mockWindows("main");

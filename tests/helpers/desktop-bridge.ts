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
mockIPC((command, args) => window.desktopInvoke(command, args), { shouldMockEvents: true });
mockWindows("main");

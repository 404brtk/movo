import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Schema } from "effect";
import { type RefObject, useEffect, useState } from "react";

const WindowFrame = Schema.Literals(["controls", "inset"]);
const MaximizePointer = Schema.Literals(["away", "over", "pressed"]);

const announcedFrame: unknown = Reflect.get(window, "movoWindowFrame");
export const windowFrame =
  announcedFrame === undefined ? null : Schema.decodeUnknownSync(WindowFrame)(announcedFrame);

function useWindowCondition(read: () => Promise<boolean>) {
  const [condition, setCondition] = useState(false);
  useEffect(() => {
    let current = true;
    const sync = async () => {
      try {
        const value = await read();
        if (current) setCondition(value);
      } catch (error) {
        reportError(error);
      }
    };
    void sync();
    const listener = getCurrentWindow().onResized(() => void sync());
    return () => {
      current = false;
      void listener.then((unlisten) => unlisten()).catch(reportError);
    };
  }, [read]);
  return condition;
}

const isMaximized = () => getCurrentWindow().isMaximized();
const isFullscreen = () => getCurrentWindow().isFullscreen();

export const useMaximized = () => useWindowCondition(isMaximized);
export const useFullscreen = () => useWindowCondition(isFullscreen);

export function useWindowFocused() {
  const [focused, setFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const listener = getCurrentWindow().onFocusChanged(({ payload }) => setFocused(payload));
    return () => {
      void listener.then((unlisten) => unlisten()).catch(reportError);
    };
  }, []);
  return focused;
}

export function useMaximizeButton(button: RefObject<HTMLElement | null>) {
  const [pointer, setPointer] = useState<typeof MaximizePointer.Type>("away");
  useEffect(() => {
    const listener = listen("maximize-button", ({ payload }) =>
      setPointer(Schema.decodeUnknownSync(MaximizePointer)(payload)),
    );
    return () => {
      void listener.then((unlisten) => unlisten()).catch(reportError);
    };
  }, []);
  useEffect(() => {
    const element = button.current;
    if (!element) return undefined;
    const place = (bounds: Record<"x" | "y" | "width" | "height", number> | null) =>
      void invoke("place_maximize_button", { bounds }).catch(reportError);
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const area = element.getBoundingClientRect();
        const scale = window.devicePixelRatio;
        const left = Math.round(area.left * scale);
        const top = Math.round(area.top * scale);
        const width = Math.round(area.right * scale) - left;
        const height = Math.round(area.bottom * scale) - top;
        place(width > 0 && height > 0 ? { x: left, y: top, width, height } : null);
      });
    };
    let resolution = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    const rescale = () => {
      resolution.removeEventListener("change", rescale);
      resolution = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      resolution.addEventListener("change", rescale);
      measure();
    };
    resolution.addEventListener("change", rescale);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measure);
      resolution.removeEventListener("change", rescale);
      place(null);
    };
  }, [button]);
  return pointer;
}

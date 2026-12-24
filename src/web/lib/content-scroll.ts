export const contentId = "app-content";

export function contentViewport() {
  const viewport = document.getElementById(contentId);
  if (!viewport) throw new Error("Application viewport is missing");
  return viewport;
}

const scrollbarIdleMs = 850;
const middleButton = 1;
const scrollKeys = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);
const editableTargets = "input, textarea, select, [contenteditable]";

const scrollsPage = (event: KeyboardEvent) =>
  !event.defaultPrevented &&
  scrollKeys.has(event.key) &&
  !(event.target instanceof Element && event.target.closest(editableTargets)) &&
  !(event.key === " " && event.target instanceof HTMLButtonElement);

const isContentScrollbar = (target: EventTarget | null) =>
  target instanceof Element && Boolean(target.closest("[data-content-scrollbar]"));

export function bindContentScroll(area: HTMLDivElement | null) {
  if (!area) return undefined;
  const viewport = contentViewport();
  let hideTimer: number | undefined;
  const showScrollbar = () => {
    area.toggleAttribute("data-scroll-active", true);
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(
      () => area.removeAttribute("data-scroll-active"),
      scrollbarIdleMs,
    );
  };
  const finishDrag = (event: PointerEvent) => {
    if (isContentScrollbar(event.target)) showScrollbar();
  };
  const focusOnScroll = (event: KeyboardEvent) => {
    if (!scrollsPage(event) || viewport.scrollHeight <= viewport.clientHeight) return;
    const target = event.target;
    const fromHeader =
      target instanceof HTMLAnchorElement && target.closest("header") && !area.contains(target);
    if (target !== document.body && !fromHeader) return;
    viewport.focus({ preventScroll: true });
    if (document.activeElement !== viewport) return;
    viewport.dataset.scrollFocus = "";
    viewport.addEventListener("blur", () => delete viewport.dataset.scrollFocus, { once: true });
  };
  document.addEventListener("keydown", focusOnScroll);
  viewport.addEventListener("scroll", showScrollbar, { passive: true });
  area.addEventListener("lostpointercapture", finishDrag);
  return () => {
    document.removeEventListener("keydown", focusOnScroll);
    viewport.removeEventListener("scroll", showScrollbar);
    area.removeEventListener("lostpointercapture", finishDrag);
    window.clearTimeout(hideTimer);
  };
}

const isSidePanel = (target: EventTarget | null) =>
  target instanceof Element && Boolean(target.closest("[data-side-panel]"));

export function onManualContentScroll(stop: () => void) {
  const viewport = contentViewport();
  const area = viewport.parentElement;
  if (!area) throw new Error("Missing scroll area");
  const stopOnWheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !isSidePanel(event.target)) stop();
  };
  const stopOnTouch = (event: TouchEvent) => {
    if (!isSidePanel(event.target)) stop();
  };
  const stopOnKey = (event: KeyboardEvent) => {
    if (viewport.contains(document.activeElement) && scrollsPage(event)) stop();
  };
  const stopOnScrollGesture = (event: PointerEvent) => {
    if (isSidePanel(event.target)) return;
    if (event.button === middleButton || (event.button === 0 && isContentScrollbar(event.target)))
      stop();
  };
  area.addEventListener("wheel", stopOnWheel, { passive: true });
  area.addEventListener("touchmove", stopOnTouch, { passive: true });
  window.addEventListener("keydown", stopOnKey);
  area.addEventListener("pointerdown", stopOnScrollGesture);
  return () => {
    area.removeEventListener("wheel", stopOnWheel);
    area.removeEventListener("touchmove", stopOnTouch);
    window.removeEventListener("keydown", stopOnKey);
    area.removeEventListener("pointerdown", stopOnScrollGesture);
  };
}

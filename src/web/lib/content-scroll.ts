export const contentId = "app-content";

export function contentViewport() {
  const viewport = document.getElementById(contentId);
  if (!viewport) throw new Error("Application viewport is missing");
  return viewport;
}

const scrollKeys = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);
const editableTargets = "input, textarea, select, [contenteditable]";

export const scrollsPage = (event: KeyboardEvent) =>
  !event.defaultPrevented &&
  scrollKeys.has(event.key) &&
  !(event.target instanceof Element && event.target.closest(editableTargets)) &&
  !(event.key === " " && event.target instanceof HTMLButtonElement);

export function enableKeyboardScroll(viewport: HTMLDivElement | null) {
  if (!viewport) return undefined;
  const focusOnScroll = (event: KeyboardEvent) => {
    if (
      event.target === document.body &&
      scrollsPage(event) &&
      viewport.scrollHeight > viewport.clientHeight
    ) {
      viewport.focus({ preventScroll: true });
      if (document.activeElement === viewport) {
        viewport.dataset.scrollFocus = "";
        viewport.addEventListener("blur", () => delete viewport.dataset.scrollFocus, {
          once: true,
        });
      }
    }
  };
  document.addEventListener("keydown", focusOnScroll);
  return () => document.removeEventListener("keydown", focusOnScroll);
}

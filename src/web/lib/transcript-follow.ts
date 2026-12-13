import { type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";

const scrollKeys = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);
const middleButton = 1;
const editableTargets = "input, textarea, select, [contenteditable]";

const scrollsPage = (event: KeyboardEvent) =>
  !event.defaultPrevented &&
  scrollKeys.has(event.key) &&
  !(event.target instanceof Element && event.target.closest(editableTargets)) &&
  !(event.key === " " && event.target instanceof HTMLButtonElement);

export const pinnedHeight = () =>
  Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;

export const pinTranscriptBelow = (element: HTMLElement | null) => {
  if (!element) return undefined;
  const root = document.documentElement;
  const stuckTop = () => Number.parseFloat(getComputedStyle(element).top) || 0;
  const markCovering = () =>
    element.toggleAttribute(
      "data-covering",
      window.scrollY > 0 && element.getBoundingClientRect().top <= stuckTop() + 0.5,
    );
  const update = () => {
    root.style.setProperty("--pinned-transcript", `${stuckTop() + element.offsetHeight}px`);
    markCovering();
  };
  const observer = new ResizeObserver(update);
  observer.observe(element);
  window.addEventListener("resize", update);
  window.addEventListener("scroll", markCovering, { passive: true });
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", update);
    window.removeEventListener("scroll", markCovering);
    root.style.removeProperty("--pinned-transcript");
  };
};

const currentPassageIn = (list: RefObject<HTMLElement | null>) =>
  list.current?.querySelector('[aria-current="time"]') ?? null;

const isOffscreen = (element: Element | null) => {
  const bounds = element?.getBoundingClientRect();
  return !bounds || bounds.bottom < pinnedHeight() || bounds.top > window.innerHeight;
};

const scrollToCurrent = (list: RefObject<HTMLElement | null>) =>
  currentPassageIn(list)?.scrollIntoView({ block: "start", behavior: scrollBehavior() });

export const scrollBehavior = (): ScrollBehavior =>
  matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

export function useTranscriptFollow({
  list,
  passage,
  openingPassage,
  following,
  playing,
  jumps,
  searching,
  suspended,
  onFollowingChange,
}: {
  list: RefObject<HTMLElement | null>;
  passage: number | undefined;
  openingPassage: number | undefined;
  following: boolean;
  playing: boolean;
  jumps: number;
  searching: boolean;
  suspended: boolean;
  onFollowingChange: ((following: boolean) => void) | undefined;
}) {
  const [currentPlace, setCurrentPlace] = useState<"above" | "below" | "visible">("visible");
  const followed = useRef({ following, passage: openingPassage, jumps });
  const wasSuspended = useRef(suspended);
  const previousActivity = useRef({ playing, searching });

  useEffect(() => {
    const previous = followed.current;
    followed.current = { following, passage, jumps };
    if (!following || passage === undefined) return;
    const jumped = previous.jumps !== jumps;
    if (!jumped && (suspended || (previous.following && previous.passage === passage))) return;
    scrollToCurrent(list);
  }, [list, following, suspended, passage, jumps]);

  const resumeIfVisible = useEffectEvent(() => {
    const spokenNext = currentPassageIn(list) ?? list.current?.firstElementChild ?? null;
    if (following || isOffscreen(spokenNext)) return;
    followed.current = { following: true, passage, jumps };
    onFollowingChange?.(true);
  });

  useEffect(() => {
    const previous = previousActivity.current;
    previousActivity.current = { playing, searching };
    const started = playing && !previous.playing;
    const closedSearch = previous.searching && !searching;
    if (started || closedSearch) resumeIfVisible();
  }, [playing, searching]);

  useEffect(() => {
    const resumed = wasSuspended.current && !suspended;
    wasSuspended.current = suspended;
    if (!resumed || !following || passage === undefined) return;
    if (isOffscreen(currentPassageIn(list))) onFollowingChange?.(false);
  }, [list, following, suspended, passage, onFollowingChange]);

  useEffect(() => {
    if (!following || !onFollowingChange) return undefined;
    const stop = () => onFollowingChange(false);
    const stopOnWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) stop();
    };
    const stopOnKey = (event: KeyboardEvent) => {
      if (scrollsPage(event)) stop();
    };
    const stopOnScrollGesture = (event: PointerEvent) => {
      if (event.button === middleButton || event.target === document.documentElement) stop();
    };
    window.addEventListener("wheel", stopOnWheel, { passive: true });
    window.addEventListener("touchmove", stop, { passive: true });
    window.addEventListener("keydown", stopOnKey);
    window.addEventListener("pointerdown", stopOnScrollGesture);
    return () => {
      window.removeEventListener("wheel", stopOnWheel);
      window.removeEventListener("touchmove", stop);
      window.removeEventListener("keydown", stopOnKey);
      window.removeEventListener("pointerdown", stopOnScrollGesture);
    };
  }, [following, onFollowingChange]);

  useEffect(() => {
    if ((following && !suspended) || passage === undefined) return undefined;
    const locate = () => {
      const current = currentPassageIn(list);
      if (!current || !isOffscreen(current)) setCurrentPlace("visible");
      else
        setCurrentPlace(
          current.getBoundingClientRect().bottom < pinnedHeight() ? "above" : "below",
        );
    };
    locate();
    window.addEventListener("scroll", locate, { passive: true });
    window.addEventListener("resize", locate);
    return () => {
      window.removeEventListener("scroll", locate);
      window.removeEventListener("resize", locate);
    };
  }, [list, following, suspended, passage]);

  const returnToCurrent = () => {
    followed.current = { following: true, passage, jumps };
    onFollowingChange?.(true);
    scrollToCurrent(list);
  };

  return { currentPlace, returnToCurrent };
}

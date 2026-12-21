import { useLayoutEffect, useState, type CSSProperties, type RefObject } from "react";

export function useThumb(group: RefObject<HTMLElement | null>, items: string, index: number) {
  const [thumb, setThumb] = useState<CSSProperties>();
  useLayoutEffect(() => {
    const element = group.current;
    if (!element) throw new Error("Missing group for the selection thumb");
    const glide = () => {
      const item = element.querySelectorAll<HTMLElement>(items)[index];
      setThumb(
        item
          ? {
              width: item.offsetWidth,
              height: item.offsetHeight,
              transform: `translate(${item.offsetLeft}px,${item.offsetTop}px)`,
            }
          : undefined,
      );
    };
    glide();
    const observer = new ResizeObserver(glide);
    observer.observe(element);
    return () => observer.disconnect();
  }, [group, items, index]);
  return thumb;
}

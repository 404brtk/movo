import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";

export function MenuIcon({ icon }: { icon: IconSvgElement }) {
  return <HugeiconsIcon icon={icon} aria-hidden="true" className="text-muted-foreground" />;
}

export const openChevron =
  "transition-transform duration-150 ease-snappy in-aria-expanded:rotate-180 motion-reduce:transition-none";

import type { ComponentProps } from "react";
import { HugeiconsIcon } from "@hugeicons/react";

export function Icon({
  icon,
  position,
}: {
  icon: ComponentProps<typeof HugeiconsIcon>["icon"];
  position?: "inline-start" | "inline-end";
}) {
  return <HugeiconsIcon icon={icon} className="i" data-icon={position} aria-hidden="true" />;
}

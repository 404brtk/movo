import { cn } from "../lib/utils.ts";
import { buttonVariants } from "./ui/button.tsx";

const slotText = "gap-2 text-xs font-normal tabular-nums";

export const activityButton = cn(buttonVariants({ variant: "ghost", size: "sm" }), slotText);
export const failedActivityButton = cn(
  activityButton,
  "text-destructive hover:text-destructive aria-expanded:text-destructive",
);
export const activityStatus = cn("inline-flex h-7 items-center px-2.5", slotText);

import { cn } from "cn";
import { platform } from "../../lib/platform.ts";
import { shortcutLabels } from "../../lib/shortcut-keys.ts";
import { Kbd } from "./kbd.tsx";

export function Shortcut({
  keys,
  size,
  className,
  ...props
}: React.ComponentProps<"span"> & {
  keys: string;
  size?: React.ComponentProps<typeof Kbd>["size"];
}) {
  return (
    <span aria-hidden="true" className={cn("inline-flex items-center gap-1", className)} {...props}>
      {shortcutLabels(keys, platform).map((label) => (
        <Kbd key={label} size={size}>
          {label}
        </Kbd>
      ))}
    </span>
  );
}

import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { platform } from "../../lib/platform.ts";
import { shortcutLabels, shortcutText } from "../../lib/shortcut-keys.ts";

const keycapStyles = cva(
  "inline-flex -translate-y-px items-center justify-center bg-linear-to-b from-background to-subtle font-sans font-medium text-foreground shadow-key select-none",
  {
    variants: {
      size: {
        sm: "h-[18px] min-w-[18px] rounded-[5px] px-[5px] text-[10.5px]/none",
        md: "h-[22px] min-w-[22px] rounded-md px-1.5 text-[11.5px]/none",
      },
    },
    defaultVariants: { size: "sm" },
  },
);

type ShortcutProps = Omit<React.ComponentProps<"span">, "children"> & { keys: string };

function Shortcut({
  keys,
  size,
  className,
  ...props
}: ShortcutProps & VariantProps<typeof keycapStyles>) {
  return (
    <span aria-hidden="true" className={cn("inline-flex items-center gap-1", className)} {...props}>
      {shortcutLabels(keys, platform).map((label) => (
        <kbd key={label} data-slot="kbd" className={keycapStyles({ size })}>
          {label}
        </kbd>
      ))}
    </span>
  );
}

function MenuShortcut({ keys, className, ...props }: ShortcutProps) {
  return (
    <span
      aria-hidden="true"
      data-slot="menu-shortcut"
      className={cn(
        "ml-auto shrink-0 pl-3 text-[11.5px] whitespace-nowrap tabular-nums pointer-coarse:hidden",
        className,
      )}
      {...props}
    >
      {shortcutText(keys, platform)}
    </span>
  );
}

export { MenuShortcut, Shortcut };

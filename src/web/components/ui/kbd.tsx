import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const kbdStyles = cva(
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

function Kbd({
  className,
  size,
  ...props
}: React.ComponentProps<"kbd"> & VariantProps<typeof kbdStyles>) {
  return <kbd data-slot="kbd" className={cn(kbdStyles({ size }), className)} {...props} />;
}

export { Kbd };

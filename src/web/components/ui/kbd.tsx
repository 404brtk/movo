import { cn } from "cn";

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "inline-flex h-[18px] min-w-[18px] -translate-y-px items-center justify-center rounded-[5px] bg-linear-to-b from-background to-subtle px-[5px] font-sans text-[10.5px]/none font-medium text-foreground shadow-key select-none",
        className,
      )}
      {...props}
    />
  );
}

export { Kbd };

import { cn } from "cn";

export function BrandLogo({ src, className }: { src: string; className?: string | undefined }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block size-5 bg-current mask-size-[83.333%] mask-center mask-no-repeat",
        className,
      )}
      style={{ maskImage: `url("${src}")` }}
    />
  );
}

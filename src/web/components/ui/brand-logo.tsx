import { cn } from "cn";

export function BrandLogo({
  src,
  scale = 1,
  inColor = false,
  className,
}: {
  src: string;
  scale?: number | undefined;
  inColor?: boolean | undefined;
  className?: string | undefined;
}) {
  const image = `url("${src}")`;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block size-5",
        inColor
          ? "bg-size-[calc(83.333%*var(--brand-logo-scale))] bg-center bg-no-repeat"
          : "bg-current mask-size-[calc(83.333%*var(--brand-logo-scale))] mask-center mask-no-repeat",
        className,
      )}
      style={{
        "--brand-logo-scale": scale,
        ...(inColor ? { backgroundImage: image } : { maskImage: image }),
      }}
    />
  );
}

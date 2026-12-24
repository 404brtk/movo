import { Meter } from "@base-ui/react/meter";

export function LevelMeter({
  label,
  level,
  className,
}: {
  label: string;
  level: number;
  className?: string;
}) {
  return (
    <Meter.Root value={Math.min(level, 1) * 100} aria-label={label} className={className}>
      <Meter.Track className="block h-1.5 overflow-hidden rounded-[3px] bg-muted shadow-[inset_0_1px_1px_oklch(0.2_0.01_262/0.08)]">
        <Meter.Indicator className="block h-full rounded-[3px] bg-linear-to-b from-primary-from to-primary-to transition-[width] duration-100 ease-out motion-reduce:transition-none" />
      </Meter.Track>
    </Meter.Root>
  );
}

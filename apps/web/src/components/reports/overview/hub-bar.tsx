import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/** Hatched green: this year's projected income (the colour rule's "projection"). */
export const INCOME_PROJECTION_CLASS =
  "bg-[repeating-linear-gradient(135deg,var(--success)_0_1px,transparent_1px_5px)] shadow-[inset_0_0_0_1px_var(--success)]";

/** Hatched ink: the part of the taxable amount above the allowance (neutral, never red). */
export const TAX_EXCESS_CLASS =
  "bg-[repeating-linear-gradient(135deg,var(--foreground)_0_1px,transparent_1px_5px)] shadow-[inset_0_0_0_1px_var(--line-strong)]";

export interface HubBarSegment {
  key: string;
  /** The segment's share, any unit (only the ratio between segments counts). */
  value: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * The one thin bar of a hub box: segments side by side in proportion, on an empty track, so a
 * bar that fills only part of the track (`fill` < 1) still reads against the whole. Decorative:
 * every amount it draws is written next to it.
 */
export function HubBar({
  segments,
  fill = 1,
  className,
}: {
  segments: readonly HubBarSegment[];
  /** How much of the track the segments fill together (0..1). */
  fill?: number;
  className?: string;
}) {
  const shown = segments.filter((s) => s.value > 0);
  const width = `${Math.max(0, Math.min(1, fill)) * 100}%`;
  return (
    <div
      aria-hidden
      data-slot="hub-bar"
      className={cn("flex h-2 w-full overflow-hidden rounded-pill bg-muted", className)}
    >
      <div className="flex h-full gap-px" style={{ width }}>
        {shown.map((s) => (
          <span
            key={s.key}
            data-segment={s.key}
            className={cn("h-full first:rounded-l-pill last:rounded-r-pill", s.className)}
            style={{ flex: `${s.value} 0 0`, ...s.style }}
          />
        ))}
      </div>
    </div>
  );
}

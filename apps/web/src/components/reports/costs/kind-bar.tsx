import type { FeeTotals } from "@portfolio/api-client";
import { kindSegments } from "@/lib/reports/costs";
import { neutralStepStyle } from "@/lib/reports/report-colour";
import { cn } from "@/lib/utils";

/**
 * A horizontal bar of one total stacked by kind, in the neutral steps (costs are never green or
 * red). `scale` is the bar's share of the full width (a row scaled to the largest row); the
 * track behind it stays empty. Decorative: the amounts are written next to it.
 */
export function KindBar({
  totals,
  scale = 1,
  className,
}: {
  totals: FeeTotals;
  scale?: number;
  className?: string;
}) {
  const segments = kindSegments(totals);
  const width = `${Math.max(0, Math.min(1, scale)) * 100}%`;
  return (
    <div
      aria-hidden
      data-slot="kind-bar"
      className={cn("flex h-2 w-full overflow-hidden rounded-pill bg-muted", className)}
    >
      <div className="flex h-full gap-px" style={{ width }}>
        {segments.map((s) => (
          <span
            key={s.kind}
            data-kind={s.kind}
            className="h-full first:rounded-l-pill last:rounded-r-pill"
            style={{ flex: `${s.value} 0 0`, ...neutralStepStyle(s.index) }}
          />
        ))}
      </div>
    </div>
  );
}

/** One kind's neutral swatch (decorative). */
export function KindSwatch({ index }: { index: number }) {
  return (
    <span
      aria-hidden
      className="size-2.5 shrink-0 rounded-xs shadow-[inset_0_0_0_1px_var(--line)]"
      style={neutralStepStyle(index)}
    />
  );
}

/** The legend of the kinds, with the same neutral swatches. */
export function KindLegend({
  label,
  kinds,
  className,
}: {
  label: string;
  kinds: { kind: string; index: number; name: string }[];
  className?: string;
}) {
  return (
    <ul
      aria-label={label}
      className={cn("flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground", className)}
    >
      {kinds.map((k) => (
        <li key={k.kind} className="flex items-center gap-1.5">
          <KindSwatch index={k.index} />
          {k.name}
        </li>
      ))}
    </ul>
  );
}

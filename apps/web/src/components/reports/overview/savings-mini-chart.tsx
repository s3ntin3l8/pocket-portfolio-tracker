import type { ContributionValuePoint } from "@/lib/chart-series";

/** At most this many points are drawn: the chart is ~400px wide. */
const MAX_POINTS = 160;

/** Every n-th point, always keeping the last (today's value). */
export function thinPoints(points: readonly ContributionValuePoint[], max = MAX_POINTS) {
  if (points.length <= max) return [...points];
  const step = Math.ceil(points.length / max);
  const out = points.filter((_, i) => i % step === 0);
  if (out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]!);
  return out;
}

/**
 * The Savings box's small chart: value (ink line) against what went in (dashed line), with the
 * band between them green where the value is above it and red where below (money earned or
 * lost). The same merged series the Savings page draws (`mergeContributionValue`); nothing new
 * is derived. Decorative: the box writes the value, the gain and the contributed total.
 */
export function SavingsMiniChart({
  points,
  label,
}: {
  points: readonly ContributionValuePoint[];
  label: string;
}) {
  const pts = thinPoints(points);
  if (pts.length < 2) return null;
  const max = Math.max(...pts.map((p) => Math.max(p.value, p.contributed)), 0);
  const min = Math.min(...pts.map((p) => Math.min(p.value, p.contributed)), 0);
  const span = max - min || 1;
  const x = (i: number) => (i / (pts.length - 1)) * 1000;
  const y = (v: number) => 96 - ((v - min) / span) * 92;
  const line = (pick: (p: ContributionValuePoint) => number) =>
    pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(pick(p)).toFixed(2)}`).join("");
  // One quad per step, coloured by the sign of the gap at its two ends.
  const bands = pts.slice(1).map((p, k) => {
    const a = pts[k]!;
    const gap = a.value - a.contributed + (p.value - p.contributed);
    const d = `M${x(k).toFixed(1)} ${y(a.value).toFixed(2)}L${x(k + 1).toFixed(1)} ${y(p.value).toFixed(2)}L${x(k + 1).toFixed(1)} ${y(p.contributed).toFixed(2)}L${x(k).toFixed(1)} ${y(a.contributed).toFixed(2)}Z`;
    return { d, gain: gap >= 0, key: p.date };
  });
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 1000 100"
      preserveAspectRatio="none"
      className="h-20 w-full overflow-visible"
      data-slot="savings-mini-chart"
    >
      {bands.map((b) => (
        <path
          key={b.key}
          d={b.d}
          className={b.gain ? "fill-success/20" : "fill-destructive/20"}
          stroke="none"
        />
      ))}
      <path
        d={line((p) => p.contributed)}
        fill="none"
        className="stroke-muted-foreground"
        strokeWidth={1.5}
        strokeDasharray="5 4"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={line((p) => p.value)}
        fill="none"
        className="stroke-foreground"
        strokeWidth={1.75}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

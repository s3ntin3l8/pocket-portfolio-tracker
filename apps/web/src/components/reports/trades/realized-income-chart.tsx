import { cn } from "@/lib/utils";
import {
  INCOME_OUTLINE_BAR_CLASS,
  gainLossBarClass,
  gainLossTextClass,
} from "@/lib/reports/report-colour";

export interface RealizedIncomeYear {
  year: number;
  /** Realized gain (positive) or loss (negative) that year; null when nothing was realized. */
  realized: number | null;
  /** Income received from trades that year; null when none. */
  income: number | null;
}

/**
 * Realized P&L and income per year as paired bars in one chart (STRUCTURE-reports, Realized
 * P&L): per year a realized bar (gain green, loss red) beside an income bar (pale green with a
 * green outline, so the two kinds of money earned stay apart).
 *
 * Both series share ONE scale and a ZERO baseline: a loss grows downward instead of being drawn
 * as an upward bar of the same height as an equal gain, the largest magnitude fills the plot
 * area (no floor), and a year without an amount draws no bar. With a loss in the data the
 * baseline sits where the loss side gets the share of the scale its largest loss needs.
 *
 * The amounts are listed under the chart (one line per year, newest first), so the chart
 * itself is decorative for assistive technology.
 */
export function RealizedIncomeChart({
  rows,
  formatSigned,
  formatMoney,
  yearLabel,
}: {
  /** One row per year, oldest first. */
  rows: RealizedIncomeYear[];
  formatSigned: (amount: number) => string;
  formatMoney: (amount: number) => string;
  /** The short year label under a column (e.g. "’24"). */
  yearLabel: (year: number) => string;
}) {
  const values = rows.flatMap((r) => [r.realized ?? 0, r.income ?? 0]);
  const maxUp = Math.max(0, ...values);
  const maxDown = Math.max(0, ...values.map((v) => -v));
  const span = maxUp + maxDown;
  // Where the zero line sits, measured from the bottom of the plot area (percent).
  const baselinePct = span > 0 ? (maxDown / span) * 100 : 0;
  const heightPct = (v: number) => (span > 0 ? (Math.abs(v) / span) * 100 : 0);

  const bar = (
    amount: number | null,
    testId: string,
    year: number,
    className: (amount: number) => string,
  ) => {
    if (amount === null || amount === 0) return <div className="flex-1" />;
    const up = amount > 0;
    return (
      <div className="relative h-full flex-1">
        <div
          data-testid={testId}
          data-year={String(year)}
          data-direction={up ? "up" : "down"}
          data-amount={String(amount)}
          className={cn(
            "absolute inset-x-0 mx-auto w-full max-w-8",
            up ? "rounded-t-xs" : "rounded-b-xs",
            className(amount),
          )}
          style={
            up
              ? { bottom: `${baselinePct}%`, height: `${heightPct(amount)}%` }
              : { top: `${100 - baselinePct}%`, height: `${heightPct(amount)}%` }
          }
        />
      </div>
    );
  };

  return (
    <div className="grid gap-3">
      <div aria-hidden className="grid gap-1.5">
        <div className="relative h-40">
          <div
            className="absolute inset-x-0 border-t border-line"
            style={{ bottom: `${baselinePct}%` }}
          />
          <div className="absolute inset-0 flex gap-2 tab:gap-4">
            {rows.map((r) => (
              <div key={r.year} className="flex h-full flex-1 gap-1">
                {bar(r.realized, "realized-bar", r.year, gainLossBarClass)}
                {bar(r.income, "income-bar", r.year, () => INCOME_OUTLINE_BAR_CLASS)}
              </div>
            ))}
          </div>
        </div>
        <div className="flex gap-2 tab:gap-4">
          {rows.map((r) => (
            <span key={r.year} className="flex-1 text-center text-micro text-muted-foreground">
              {yearLabel(r.year)}
            </span>
          ))}
        </div>
      </div>
      <ul className="grid gap-x-6 gap-y-1 tab:grid-cols-2" data-testid="realized-income-list">
        {[...rows].reverse().map((r) => (
          <li key={r.year} className="tabular text-body-sm text-muted-foreground">
            <span className="font-medium text-foreground">{r.year}</span>{" "}
            <span className={gainLossTextClass(r.realized)}>
              {r.realized === null ? "—" : formatSigned(r.realized)}
            </span>
            {" · "}
            <span className="text-foreground">
              {r.income === null ? "—" : formatMoney(r.income)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The chart's legend: realized gain, realized loss, income. */
export function RealizedIncomeLegend({
  gain,
  loss,
  income,
}: {
  gain: string;
  loss: string;
  income: string;
}) {
  const swatch = "inline-block size-2.5 shrink-0 rounded-cell";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <i aria-hidden className={cn(swatch, gainLossBarClass(1))} />
        {gain}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <i aria-hidden className={cn(swatch, gainLossBarClass(-1))} />
        {loss}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <i aria-hidden className={cn(swatch, INCOME_OUTLINE_BAR_CLASS)} />
        {income}
      </span>
    </div>
  );
}

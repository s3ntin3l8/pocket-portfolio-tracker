import type { CSSProperties } from "react";
import { signToneClass, toneBgClass, toneOf } from "@/lib/tone";

/**
 * The one colour rule of the report pages (STRUCTURE-reports round 6, "One colour rule"):
 *
 * - **Green and red only for money earned or lost**: realized and unrealized gains and losses,
 *   and income received (income is money earned, so its bars are green, but an income amount is
 *   unsigned, so its text stays ink). Use `gainLossTextClass` / `gainLossBarClass` for a signed
 *   figure and `INCOME_BAR_CLASS` for received income. A projection of this year's income is
 *   the same green, hatched (the page draws the hatch); forecasts and announced-but-unpaid
 *   payments are neutral.
 * - **Depot colours only identify a depot**: draw them through `DepotCode`
 *   (`components/depot-code.tsx`), never as a series colour for something else.
 * - **Everything else is neutral ink at stepped opacity**: contributions, values, costs, tax,
 *   allowances, coverage, kinds stacked in one bar. The five steps are `NEUTRAL_STEPS`
 *   (100/62/40/24/12% of the ink); `neutralStepStyle(i)` gives the fill for the i-th kind.
 * - Icons that are not about money (warnings, the FX-missing banner) are ink, not red.
 *
 * Tax is never a gain or loss: it is ink. Costs are never red: they are neutral steps.
 */

/** Ink opacity of the neutral steps, strongest first: one per kind in a stacked bar. */
export const NEUTRAL_STEPS = [1, 0.62, 0.4, 0.24, 0.12] as const;

/** The i-th neutral step's opacity; past the last kind it stays on the faintest step. */
export function neutralStep(index: number): number {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return NEUTRAL_STEPS[Math.min(i, NEUTRAL_STEPS.length - 1)]!;
}

/**
 * The fill of the i-th neutral step: the ink colour mixed toward transparent, so it reads the
 * same on a card and on the page ground in both themes. A whole-number percentage keeps the
 * value stable across renders.
 */
export function neutralStepStyle(index: number): CSSProperties {
  const pct = Math.round(neutralStep(index) * 100);
  return {
    backgroundColor:
      pct === 100
        ? "var(--foreground)"
        : `color-mix(in srgb, var(--foreground) ${pct}%, transparent)`,
  };
}

/** Text colour of a signed gain or loss (zero and unknown stay ink; see `lib/tone.ts`). */
export const gainLossTextClass = (amount: number | null | undefined): string =>
  signToneClass(amount);

/** Bar fill of a signed gain or loss (zero is muted). */
export const gainLossBarClass = (amount: number | null | undefined): string =>
  toneBgClass(toneOf(amount));

/** Bar fill of income received: money earned, so green. Its amount text stays ink. */
export const INCOME_BAR_CLASS = "bg-success";

/**
 * Bar fill of income received when it is drawn BESIDE realized gains in one chart (Realized
 * P&L's per-year pairs): the same green, pale with a green outline, so the two kinds of money
 * earned stay apart while both read as earned.
 */
export const INCOME_OUTLINE_BAR_CLASS = "bg-success/30 shadow-[inset_0_0_0_1px_var(--success)]";

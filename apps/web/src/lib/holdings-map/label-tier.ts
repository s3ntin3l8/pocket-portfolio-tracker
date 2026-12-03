/**
 * How much text a holdings-map cell can show (DESIGN.md "Holdings map", Labels), from its
 * pixel size. Thresholds come from the design sketch's container queries (1rem = 16px):
 *
 * | tier         | shows                                   | from (width × height)          |
 * | ------------ | --------------------------------------- | ------------------------------ |
 * | `none`       | nothing                                 | below `ticker`                 |
 * | `ticker`     | ticker                                  | 53 × 25                        |
 * | `one-line`   | ticker, value and gain in one row       | 208 × 27, up to 46 high        |
 * | `two-line`   | ticker, then value and gain on one line | 123 × 46                       |
 * | `three-line` | ticker, value, gain stacked             | 86 × 66                        |
 * | `full`       | ticker, name, value, gain               | 176 × 128                      |
 *
 * The best tier that fits wins, in this order: `full`, `three-line`, `two-line`, `one-line`,
 * `ticker`, `none`. A ticker longer than four characters needs 96px of width
 * for any label; narrower, the cell shows nothing (its accessible name still carries it).
 */

/**
 * What a cell can show. `two-line` (from 123 × 46) needs more width but less height than
 * `three-line` (from 86 × 66), so neither threshold contains the other: putting value and gain
 * side by side on one line needs width, stacking them needs height. Where both fit,
 * `three-line` wins, since its figures can grow with the cell.
 */
export type LabelTier = "none" | "ticker" | "one-line" | "two-line" | "three-line" | "full";

/** Minimum cell sizes (px) per tier; exported so the map's tests and CSS can share them. */
export const LABEL_TIER_MIN = {
  ticker: { width: 53, height: 25 },
  "one-line": { width: 208, height: 27 },
  "two-line": { width: 123, height: 46 },
  "three-line": { width: 86, height: 66 },
  full: { width: 176, height: 128 },
} as const;

/** The tallest cell (px) that still uses `one-line`; a taller wide cell stacks its figures. */
export const ONE_LINE_MAX_HEIGHT = 46;
/** Width (px) a ticker longer than {@link SHORT_TICKER} characters needs to show at all. */
export const LONG_TICKER_MIN_WIDTH = 96;
/** The longest ticker that fits the smallest tier. */
export const SHORT_TICKER = 4;

const fits = (w: number, h: number, min: { width: number; height: number }) =>
  w >= min.width && h >= min.height;

/** The label tier for a cell of `width` × `height` px showing a ticker of `tickerLength`. */
export function labelTier(width: number, height: number, tickerLength: number): LabelTier {
  if (tickerLength > SHORT_TICKER && width < LONG_TICKER_MIN_WIDTH) return "none";
  if (fits(width, height, LABEL_TIER_MIN.full)) return "full";
  if (fits(width, height, LABEL_TIER_MIN["three-line"])) return "three-line";
  if (fits(width, height, LABEL_TIER_MIN["two-line"])) return "two-line";
  if (fits(width, height, LABEL_TIER_MIN["one-line"]) && height <= ONE_LINE_MAX_HEIGHT)
    return "one-line";
  if (fits(width, height, LABEL_TIER_MIN.ticker)) return "ticker";
  return "none";
}

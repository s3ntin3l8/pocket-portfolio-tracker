/**
 * Where each Tax box sits on the bento grid (DESIGN.md "Layout", the agreed Tax sketch).
 *
 * - Phone (below 760px): one column, in the order the boxes are rendered.
 * - Tablet (`tab:`, 760px): two columns. The small boxes pair up (an odd one out spans both);
 *   harvest suggestions and every table span both, so a table never sits in half the width.
 * - Desktop (page column 72rem and wider, a container query on {@link TAX_CONTAINER}, as on
 *   Holdings): 14 columns.
 *   - German regime: estimated tax 4 · coverage 5 · FSA distribution 5, then Vorabpauschale 4 ·
 *     expected income 5 · loss carry-forward 5, then harvest suggestions across, realized gains 8
 *     beside investment income 6, and the by-year table across.
 *   - Indonesian regime: estimated tax 5 beside share sales 9, investment income across, then
 *     foreign income 7 beside by year 7.
 *   A box that is left out (no FSA distribution, no forecast, no foreign income …) hands its
 *   columns to the others in its row, so no row has a gap.
 *
 * Every class is a literal string so Tailwind sees it.
 */

export const TAX_CONTAINER = "@container";

export const TAX_GRID = "grid grid-cols-1 gap-3 tab:grid-cols-2 @min-[72rem]:grid-cols-14";

const FULL = "tab:col-span-2 @min-[72rem]:col-span-14";

/** Desktop spans of a row of small boxes, by how many it holds. */
const ROW_SPANS: Record<number, readonly string[]> = {
  1: ["@min-[72rem]:col-span-14"],
  2: ["@min-[72rem]:col-span-6", "@min-[72rem]:col-span-8"],
  3: ["@min-[72rem]:col-span-4", "@min-[72rem]:col-span-5", "@min-[72rem]:col-span-5"],
};

export interface TaxDePresence {
  distribution: boolean;
  forecast: boolean;
  carryForward: boolean;
}

export interface TaxDePlacement {
  hero: string;
  coverage: string;
  distribution: string;
  vorab: string;
  forecast: string;
  carryForward: string;
  harvest: string;
  disposals: string;
  income: string;
  byYear: string;
  footnote: string;
}

/**
 * Tablet: the small boxes run two to a row in render order; with an odd count the last one
 * spans both columns so the row closes.
 */
function tabletSpans(count: number): string[] {
  return Array.from({ length: count }, (_, i) =>
    count % 2 === 1 && i === count - 1 ? "tab:col-span-2" : "",
  );
}

export function taxDePlacement(p: TaxDePresence): TaxDePlacement {
  const row1 = ["hero", "coverage", ...(p.distribution ? ["distribution"] : [])];
  const row2 = [
    "vorab",
    ...(p.forecast ? ["forecast"] : []),
    ...(p.carryForward ? ["carryForward"] : []),
  ];
  const small = [...row1, ...row2];
  const tab = tabletSpans(small.length);
  const place: Record<string, string> = {};
  small.forEach((key, i) => {
    const row = i < row1.length ? row1 : row2;
    const j = i < row1.length ? i : i - row1.length;
    place[key] = `${tab[i]} ${ROW_SPANS[row.length]![j]}`.trim();
  });
  return {
    hero: place.hero!,
    coverage: place.coverage!,
    distribution: place.distribution ?? "",
    vorab: place.vorab!,
    forecast: place.forecast ?? "",
    carryForward: place.carryForward ?? "",
    harvest: FULL,
    disposals: "tab:col-span-2 @min-[72rem]:col-span-8",
    income: "tab:col-span-2 @min-[72rem]:col-span-6",
    byYear: FULL,
    footnote: FULL,
  };
}

export interface TaxIdPresence {
  foreign: boolean;
  byYear: boolean;
}

export interface TaxIdPlacement {
  hero: string;
  sales: string;
  income: string;
  foreign: string;
  byYear: string;
  notes: string;
}

export function taxIdPlacement(p: TaxIdPresence): TaxIdPlacement {
  // Side by side on a desktop only when both are shown; a five-column table needs the width.
  const half = p.foreign && p.byYear ? "@min-[72rem]:col-span-7" : "@min-[72rem]:col-span-14";
  return {
    hero: "tab:col-span-2 @min-[72rem]:col-span-5",
    sales: "tab:col-span-2 @min-[72rem]:col-span-9",
    income: FULL,
    foreign: `tab:col-span-2 ${half}`,
    byYear: `tab:col-span-2 ${half}`,
    notes: FULL,
  };
}

import { createHash } from "node:crypto";
import { toDateKey } from "@portfolio/core";

/**
 * A demo row's id, derived from the seed's own email and the row's name instead of a random
 * UUID, so the same demo always gets the same ids. The web orders depots and their owners by id
 * to assign depot codes (`apps/web/src/lib/holdings-map/depot-code.ts`): with random ids every
 * fresh demo coloured them differently, and the visual check saw that as a change. Shaped as a
 * version-4 UUID.
 *
 * Transactions and instruments need it too. Transactions of the same instant are ordered by id
 * (`compareLedgerOrder`), so a random id changes their order, and with it the figures. Instrument
 * ids change tie order elsewhere: the holdings map orders cells by id, which contains
 * `instrumentId` (`apps/web/src/components/holdings-map/model.ts`), and the bento rows sort value
 * ties by instrument id (`apps/web/src/lib/holdings-bento.ts`) — so a random instrument id
 * shuffles those rows too.
 */
export function demoId(...parts: string[]): string {
  const h = createHash("sha256").update(parts.join("\u0000")).digest("hex");
  const variant = ((parseInt(h[16]!, 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** A seed transaction row's fields the fixed id is derived from (see {@link assignDemoTransactionIds}). */
export interface SeedTransactionIdRow {
  id?: string | null;
  portfolioId: string;
  instrumentId?: string | null;
  type: string;
  executedAt?: Date | null;
  quantity?: string | null;
  price?: string | null;
  fees?: string | null;
  tax?: string | null;
  currency: string;
}

/**
 * Give every seed transaction row that has no id a fixed one (see {@link demoId}), built from the
 * row's content so that adding a differently shaped row elsewhere does not move the others' ids;
 * `seen` numbers rows that are otherwise equal.
 */
export function assignDemoTransactionIds(rows: SeedTransactionIdRow[], seedEmail: string): void {
  const seen = new Map<string, number>();
  for (const row of rows) {
    if (row.id) continue;
    const content = [
      row.portfolioId,
      row.instrumentId ?? "",
      row.type,
      row.executedAt!.toISOString(),
      row.quantity ?? "",
      row.price ?? "",
      row.fees ?? "",
      row.tax ?? "",
      row.currency,
    ];
    const key = content.join("|");
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    row.id = demoId(seedEmail, "transaction", ...content, String(n));
  }
}

/** A fund with no ticker: its whole name is its symbol (see `seedDemo`). */
export const LONG_SYMBOL_FUND = "Reksa Dana Pasar Uang Nusantara Likuid Syariah";

// --- date/number helpers --------------------------------------------------
export function createDateHelpers(now: Date) {
  /** `n` days before `now`, at a fixed intraday hour so ordering is stable. */
  function daysAgo(n: number, hour = 10): Date {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - n);
    d.setUTCHours(hour, 0, 0, 0);
    return d;
  }

  /**
   * `monthsAgo` calendar months before `now`, with the day capped at 28 so shifting across
   * short months (e.g. February) never overflows or skips a month.
   */
  function monthsAgoDate(monthsAgo: number, hour = 10): Date {
    const d = new Date(now);
    const day = Math.min(d.getUTCDate(), 28);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - monthsAgo);
    d.setUTCDate(day);
    d.setUTCHours(hour, 0, 0, 0);
    return d;
  }

  /**
   * The 10th of the month `offsetMonths` from `now` — Indonesian retail floating-rate
   * bonds (SBR/ST) pay their monthly coupon on the 10th.
   */
  function couponDateTime(offsetMonths: number, hour = 9): Date {
    const d = new Date(now);
    // Pin the day to 1 before shifting the month: `setUTCMonth` on a 31st overflows into
    // the next month (Jan 31 → Mar 3), which would move the coupon date off the 10th.
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + offsetMonths);
    d.setUTCDate(10);
    d.setUTCHours(hour, 0, 0, 0);
    return d;
  }

  /** The same date as a `YYYY-MM-DD` key. */
  function couponDate(offsetMonths: number): string {
    return toDateKey(couponDateTime(offsetMonths));
  }

  return { daysAgo, monthsAgoDate, couponDateTime, couponDate };
}

export const isoDate = toDateKey;

export function dec(n: number, digits = 2): string {
  return n.toFixed(digits);
}

/** Deterministic pseudo-random in [0, 1), seeded by index — stable across runs for
 *  the same seed input so re-running produces the same-shaped (not identical-value,
 *  since dates shift) chart without a real RNG dependency. */
export function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Deterministic daily close series for a demo instrument, bridged in log space so the last
 * row (`end`) equals `previousClose` verbatim and the path stays smooth for sparklines.
 * `ytdTarget` is the approximate return from `start` to `end` (negative for losses).
 */
export function demoPriceSeries(args: {
  start: string;
  end: string;
  previousClose: string;
  ytdTarget: number;
  noise: number;
  seed: number;
}): { date: string; close: string }[] {
  const DAY_MS = 86_400_000;
  const startMs = Date.parse(`${args.start}T00:00:00.000Z`);
  const endMs = Date.parse(`${args.end}T00:00:00.000Z`);
  const days = Math.round((endMs - startMs) / DAY_MS);
  if (days < 0) return [];
  const endClose = Number(args.previousClose);
  if (days === 0 || endClose <= 0) {
    return [{ date: args.end, close: args.previousClose }];
  }
  const startLog = Math.log(endClose / (1 + args.ytdTarget));
  const endLog = Math.log(endClose);
  const cum: number[] = [0];
  for (let i = 1; i <= days; i++) {
    const shock = args.noise * (pseudoRandom(args.seed + i * 31) - 0.5);
    cum.push(cum[i - 1]! + Math.log(1 + shock));
  }
  const out: { date: string; close: string }[] = [];
  for (let i = 0; i <= days; i++) {
    const date = toDateKey(new Date(startMs + i * DAY_MS));
    if (i === days) {
      out.push({ date, close: args.previousClose });
      continue;
    }
    const f = i / days;
    const targetLog = startLog + (endLog - startLog) * f;
    const bridge = targetLog - cum[days]! * f;
    out.push({ date, close: dec(Math.exp(cum[i]! + bridge), 2) });
  }
  return out;
}

/**
 * The demo's shared daily market shock in [−0.5, 0.5), keyed by days before `NOW` like
 * the walks' noise (#1029). The seeded ^GSPC closes move with it, and every noisy
 * portfolio walk loads on it with {@link MARKET_LOADING}, so the Insights correlation
 * lands where a real equity portfolio against a broad index would, instead of the ≈0 of
 * two independent series. The offset keeps it clear of the walks' own seeds.
 */
export function marketShock(daysAgoN: number): number {
  return pseudoRandom(daysAgoN + 50_000) - 0.5;
}

/**
 * Share of a walk's noise that is the market shock; the rest, `√(1 − β²)`, is the
 * walk's own, so the noise keeps its variance whatever β is.
 */
export const MARKET_LOADING = 0.6;

/**
 * One portfolio's demo value path (#1020), daily from its first boundary flow to `today`:
 * `V_t = V_{t−1} · (1 + drift + noise(t)) + F_t`, where `F_t` is the day's net
 * contribution (the negated sum of that day's XIRR-convention `flows`) and `drift` is
 * solved by bisection so the final value equals `target` (the live valuation). Returns
 * one `{ date, value, flow }` per day; `flow` is `F_t`.
 *
 * Throws when no drift in a wide band reaches `target`, or when the path would dip below
 * zero (a withdrawal larger than the simulated balance) — a seed that can't be modelled
 * is a seed bug, not something to paper over.
 */
export function demoSnapshotWalk(args: {
  flows: { amount: number | string; date: Date }[];
  today: string;
  target: number;
  /** Daily return noise around the drift, keyed by days before `today`. */
  noise: (daysAgo: number) => number;
  label: string;
}): { date: string; value: number; flow: number }[] {
  const DAY_MS = 86_400_000;
  const byDay = new Map<string, number>();
  for (const f of args.flows) {
    const key = toDateKey(f.date);
    byDay.set(key, (byDay.get(key) ?? 0) - Number(f.amount));
  }
  if (byDay.size === 0) {
    throw new Error(`seed-demo: ${args.label} has no boundary flows to build a history from`);
  }
  const firstMs = Date.parse(`${[...byDay.keys()].sort()[0]}T00:00:00.000Z`);
  const days = Math.round((Date.parse(`${args.today}T00:00:00.000Z`) - firstMs) / DAY_MS);
  if (days < 0) {
    throw new Error(`seed-demo: ${args.label}'s first flow is after ${args.today}`);
  }
  const grid = Array.from({ length: days + 1 }, (_, i) => {
    const date = toDateKey(new Date(firstMs + i * DAY_MS));
    return { date, flow: byDay.get(date) ?? 0, noise: args.noise(days - i) };
  });
  const path = (annual: number) => {
    const drift = (1 + annual) ** (1 / 365) - 1;
    let value = 0;
    return grid.map(({ date, flow, noise }) => {
      value = value * (1 + drift + noise) + flow;
      return { date, value, flow };
    });
  };
  const endValue = (annual: number) => path(annual).at(-1)!.value;
  let lo = -0.9;
  let hi = 5;
  if (!(endValue(lo) <= args.target && args.target <= endValue(hi))) {
    throw new Error(`seed-demo: no drift takes ${args.label} to its live value ${args.target}`);
  }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (endValue(mid) < args.target) lo = mid;
    else hi = mid;
  }
  const out = path((lo + hi) / 2);
  const negative = out.find((p) => p.value < 0);
  if (negative) {
    throw new Error(`seed-demo: ${args.label}'s history dips below zero on ${negative.date}`);
  }
  return out;
}

/**
 * Real ^GSPC year-end closes (USD, price index), the demo benchmark's yearly anchors: each
 * seeded calendar year returns what the real index did (2021 +27%, 2022 −19%, 2023 +24%,
 * 2024 +23%, 2025 +16%) instead of whatever a year of pseudo-random shocks sums to.
 * Keyed by year; the anchor is that year's 31 December.
 */
export const DEMO_GSPC_YEAR_END_CLOSES: Readonly<Record<number, number>> = {
  2019: 3230.78,
  2020: 3756.07,
  2021: 4766.18,
  2022: 3839.5,
  2023: 4769.83,
  2024: 5881.63,
  2025: 6845.5,
};

/**
 * The demo benchmark's close today: about the real index's level (`close`) on a dated real
 * session (`asOf`, ISO; the 6 Oct 2026 close was 7,819). One record, so the level and its
 * date are edited together. Refresh it with the table above each January: the seed-demo
 * test fails once the newest year-end is more than a year (plus a month's grace) old, or
 * when the table has a year-end on or after `asOf`.
 */
export const DEMO_GSPC_TODAY: Readonly<{ asOf: string; close: number }> = {
  asOf: "2026-10-06",
  close: 7800,
};

/**
 * The demo's ^GSPC closes, one per calendar day from `start` through `today` (#1029):
 * the shared-shock daily noise, bridged so the path passes exactly through each pin —
 * every year-end close in `yearEnds` strictly inside the range, plus `todayClose` today.
 * The opening close is the year-end anchors' log-linear interpolation at `start`, so
 * the series opens on a plausible level whatever date the demo is seeded on.
 *
 * In log space, `L_t = N_t + B_t`: `N_t` is the cumulative log of `1 + noise`, and `B_t`
 * interpolates `log(pin) − N` linearly between consecutive pins. Within a segment that is
 * a constant extra daily drift, so the day-to-day noise (and the correlation it carries)
 * is untouched while each year ends on its anchor. Each point carries that day's `drift`
 * (the bridge's log increment, 0 on the first day): the market regime the portfolio
 * walks load on too, so a year the index fell is a weaker year for them as well.
 */
export function demoBenchmarkWalk(args: {
  start: string;
  today: string;
  yearEnds: Readonly<Record<number, number>>;
  todayClose: number;
  /** Daily return noise, keyed by days before `today`. */
  noise: (daysAgo: number) => number;
}): { date: string; close: number; drift: number }[] {
  const DAY_MS = 86_400_000;
  const startMs = Date.parse(`${args.start}T00:00:00.000Z`);
  const days = Math.round((Date.parse(`${args.today}T00:00:00.000Z`) - startMs) / DAY_MS);
  if (days < 1) throw new Error(`seed-demo: ^GSPC needs a start before ${args.today}`);
  const dayOf = (date: string) =>
    Math.round((Date.parse(`${date}T00:00:00.000Z`) - startMs) / DAY_MS);

  const anchors = Object.entries(args.yearEnds)
    .map(([year, close]) => ({ day: dayOf(`${year}-12-31`), logClose: Math.log(close) }))
    .sort((a, b) => a.day - b.day);
  if (anchors.length === 0) throw new Error("seed-demo: ^GSPC needs at least one year-end close");
  // Log-linear between the year-ends around `start`; the nearest one's level outside them.
  const before = anchors.filter((a) => a.day <= 0).at(-1);
  const after = anchors.find((a) => a.day > 0);
  const startLog =
    before && after
      ? before.logClose +
        ((after.logClose - before.logClose) * -before.day) / (after.day - before.day)
      : (before ?? after)!.logClose;
  const pins = [
    { day: 0, logClose: startLog },
    ...anchors.filter((a) => a.day > 0 && a.day < days),
    { day: days, logClose: Math.log(args.todayClose) },
  ];

  const cum: number[] = [0];
  for (let i = 1; i <= days; i++) cum.push(cum[i - 1]! + Math.log(1 + args.noise(days - i)));
  const out: { date: string; close: number; drift: number }[] = [];
  let seg = 0;
  let prevBridge = 0;
  for (let i = 0; i <= days; i++) {
    while (seg < pins.length - 2 && pins[seg + 1]!.day <= i) seg++;
    const a = pins[seg]!;
    const b = pins[seg + 1]!;
    const gapA = a.logClose - cum[a.day]!;
    const gapB = b.logClose - cum[b.day]!;
    const bridge = gapA + ((gapB - gapA) * (i - a.day)) / (b.day - a.day);
    out.push({
      date: toDateKey(new Date(startMs + i * DAY_MS)),
      close: Math.exp(cum[i]! + bridge),
      drift: i === 0 ? 0 : bridge - prevBridge,
    });
    prevBridge = bridge;
  }
  return out;
}

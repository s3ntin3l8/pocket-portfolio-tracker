/**
 * Time-weighted return (TWR) calculation for portfolio performance charts.
 *
 * TWR formula per day t:
 *   1 + r_t = (V_t − effectiveFlow_t) / V_{t-1}
 *   Index_t = Index_{t-1} · (1 + r_t)   base 100; pct = index/base − 1
 *
 * V = holdings MARKET VALUE only (not net worth — robust to unrecorded cash).
 * effectiveFlow_t = buysCost − sellsProceeds − income(realSeries only) + transfersValue
 *   = -Σ cashFlow(tx) for buy/savings_plan/sell + income(realSeries) on day t
 *     + Σ {@link transferValueFlow} for depot transfers on day t
 *
 * Depot transfers (transfer_in/transfer_out, legacy bonus+kind:"transfer_in") move
 * shares — and therefore V — without any cash, so they are booked at the market value
 * they add/remove that day, making the transfer day exactly return-neutral (audit B1).
 * This is the securities-sleeve TWR flow ONLY: the contribution/XIRR boundary walk in
 * contributions.ts deliberately keeps valuing transfers at carried cost — do not share
 * or collapse the two definitions (see CLAUDE.md, transfer_in/transfer_out bullet).
 *
 * Split-adjustment: store RAW closes in prices; adjust at read time:
 *   adjustedClose(d) = rawClose(d) / splitAdjustmentFactor(cas, id, d)
 * where the factor is the product of ratios for CAs with exDate > d.
 */
import type { Decimal } from "decimal.js";
import { D, ZERO } from "./decimal.js";
import { isTradeType } from "./categorization.js";
import { computeHoldings, createHoldingsCursor, marketValue } from "./holdings.js";
import { cashFlow } from "./cash.js";
import { SINGLE_DAY_MAX_PCT, V_PAIR_TOLERANCE } from "./sanity-gates.js";
import { convert, type FxRateFn } from "./networth.js";
import { toDateKey } from "./date-utils.js";
import type { CoreTransaction, CorporateAction, Holding } from "./types.js";

/** Classification of an instrument's price series for income-netting decisions. */
export type PriceSeriesKind =
  /** Real exchange-listed series: price drops on ex-date → net income OUT. */
  | "realSeries"
  /** Flat proxy (bond par / NAV carried-back flat): income NOT netted — would manufacture fake gain. */
  | "flatProxy"
  /** No price (instrument-less interest): excluded from V and flows. */
  | "none";

/** Per-date holdings market value and effective capital flow, in `baseCurrency`. */
export interface DailyValueFlow {
  date: string; // YYYY-MM-DD
  /** Sum of priced holdings market value in baseCurrency. */
  marketValue: string;
  /**
   * Effective capital flow = buysCost − sellsProceeds − income(realSeries only)
   * + market value moved by depot transfers ({@link transferValueFlow}).
   * Equals -Σ cashFlow(tx) for buy/savings_plan/sell/realSeries-income txns on this day,
   * plus the transfers' own value change. FX-converted to baseCurrency at the day's rate.
   */
  effectiveFlow: string;
}

/** A single point on the chained TWR index series. */
export interface IndexPoint {
  date: string; // YYYY-MM-DD
  /** Chained total-return index, base 100. */
  index: string;
  /** (index/100 − 1) × 100: percentage return since inception. */
  pct: string;
}

/**
 * Split-adjustment factor for a price on a given date.
 *
 * adjustedClose(d) = rawClose(d) / splitAdjustmentFactor(cas, id, d)
 *
 * Product of ratios for CAs with exDate STRICTLY AFTER d.
 * ratioOf(split) = ratio; ratioOf(bonus) = 1 + ratio; rights = no-op.
 */
export function splitAdjustmentFactor(
  cas: CorporateAction[],
  instrumentId: string,
  date: string,
): Decimal {
  let factor = D(1);
  for (const ca of cas) {
    if (ca.instrumentId !== instrumentId) continue;
    const caDate = ca.exDate instanceof Date ? toDateKey(ca.exDate) : String(ca.exDate);
    if (caDate > date) {
      if (ca.type === "split") {
        factor = factor.mul(D(ca.ratio));
      } else if (ca.type === "bonus") {
        factor = factor.mul(D(1).add(D(ca.ratio)));
      }
      // rights: no price adjustment
    }
  }
  return factor;
}

/**
 * Whether a row is a depot transfer for the TWR securities-sleeve flow: a first-class
 * `transfer_in`/`transfer_out`, or a legacy `bonus` row tagged `kind:"transfer_in"`
 * (the pre-#309 pattern, until those rows are migrated). A plain `bonus` (free shares)
 * is NOT a transfer — it is return and stays flow-free.
 */
export function isDepotTransfer(tx: CoreTransaction): boolean {
  if (!tx.instrumentId) return false;
  if (tx.type === "transfer_in" || tx.type === "transfer_out") return true;
  return tx.type === "bonus" && tx.kind === "transfer_in";
}

/**
 * Securities-sleeve TWR flow for one depot transfer (audit B1): the change in the
 * instrument's end-of-day market value caused by this transfer alone — the instrument's
 * value with every transaction up to `asOf`, minus its value with this one row left out.
 * Positive for an inbound transfer, negative for an outbound one.
 *
 * `valueHolding` is the caller's own per-holding valuation rule in the base currency —
 * the SAME rule its market-value series uses — so the flow always offsets exactly the
 * value change the transfer causes there: `qty × close` (FX-converted) when priced; the
 * carried cost basis (the row's `qty × price + fees` for an inbound transfer, the running
 * average cost of the shares leaving for an outbound one) when the caller values an
 * unpriced holding at cost; and 0 when the caller excludes the holding from value
 * altogether. Quantities come from `computeHoldings`, so they are split-consistent with
 * the market-value side by construction.
 *
 * Deliberately NOT the contribution/XIRR transfer valuation (`boundaryFlowPoints` /
 * `transferFlowPoints`, carried cost) — see the module header.
 */
export function transferValueFlow(
  tx: CoreTransaction,
  transactions: CoreTransaction[],
  corporateActions: CorporateAction[],
  asOf: Date,
  valueHolding: (h: Holding) => Decimal,
  holdingsWithTx: Holding[] = computeHoldings(transactions, corporateActions, asOf),
  /**
   * Optional fast path for the "left out" side: given the row, the instrument's holding
   * without it (`null` = absent, `undefined` = unknown → full replay). The incremental
   * backfill passes `HoldingsCursor.holdingWithout`, which replays one instrument's events
   * instead of the whole history.
   */
  holdingWithout?: (tx: CoreTransaction) => Holding | null | undefined,
): Decimal {
  const id = tx.instrumentId;
  if (!id) return ZERO;
  const valueOf = (hs: Holding[]): Decimal => {
    const h = hs.find((x) => x.instrumentId === id);
    return h && !D(h.quantity).isZero() ? valueHolding(h) : ZERO;
  };
  const fast = holdingWithout?.(tx);
  const without =
    fast !== undefined
      ? fast === null
        ? []
        : [fast]
      : computeHoldings(
          transactions.filter((t) => t !== tx),
          corporateActions,
          asOf,
        );
  return valueOf(holdingsWithTx).sub(valueOf(without));
}

export interface BuildDailyValueFlowsInput {
  transactions: CoreTransaction[];
  corporateActions: CorporateAction[];
  /** YYYY-MM-DD strings, sorted ascending. */
  dates: string[];
  /**
   * Returns the split-adjusted close and its native currency for an instrument on a date.
   * Return null if the instrument has no usable price on that date (excluded from MV,
   * unless {@link hasEverPriced} says it should fall back to cost — see there).
   */
  priceAt: (instrumentId: string, date: string) => { close: string; currency: string } | null;
  /**
   * Whether the instrument has ANY stored price at or before this date, independent of
   * `priceAt`'s own staleness/carry-forward bound. Used only to decide what a null from
   * `priceAt` MEANS: `false` here means the instrument has never had a price up to this
   * point — nothing economic happened when its feed went silent, so it's valued at cost
   * basis instead of excluded (issue #744). `true` means `priceAt`'s own carry-forward
   * already looked and declined to fill this date (a gap larger than its bound) — that
   * keeps today's exclude-from-MV semantics unchanged, since a genuinely-priced
   * instrument with a data gap dropping to cost and bouncing back on the next price
   * would be a new artifact on instruments that were never the problem. Omit to preserve
   * pre-#744 behavior (every null from `priceAt` excludes the holding from MV).
   */
  hasEverPriced?: (instrumentId: string, date: string) => boolean;
  /** Returns an FxRateFn for converting any currency to baseCurrency on the given date. */
  fxAt: (date: string) => FxRateFn;
  baseCurrency: string;
  /** Returns the price-series classification for the instrument. */
  kindOf: (instrumentId: string) => PriceSeriesKind;
  /**
   * Maps a transaction to the date (YYYY-MM-DD) its flow should be attributed to.
   * Defaults to tx.executedAt (YYYY-MM-DD). Override to map dividend/coupon txns
   * to their ex-date for accurate income-netting.
   */
  flowDateOf?: (tx: CoreTransaction) => string;
  /**
   * Called once per date with the end-of-day holdings this pass already computed, so a
   * caller that needs the same per-day holdings (the backfill's net-worth column) reuses
   * them instead of replaying every transaction a second time per day (audit D6).
   */
  onHoldings?: (date: string, holdings: Holding[]) => void;
}

/**
 * Build the per-day (marketValue, effectiveFlow) series for a portfolio.
 * Pure — no DB access. The caller injects split-adjusted prices and FX rates.
 */
export function buildDailyValueFlows(input: BuildDailyValueFlowsInput): DailyValueFlow[] {
  const {
    transactions,
    corporateActions,
    dates,
    priceAt,
    hasEverPriced,
    fxAt,
    baseCurrency,
    kindOf,
    flowDateOf = (tx) => toDateKey(tx.executedAt),
    onHoldings,
  } = input;

  // Pre-build a date → transactions map using the (possibly remapped) flow date.
  const flowsByDate = new Map<string, CoreTransaction[]>();
  for (const tx of transactions) {
    const d = flowDateOf(tx);
    const list = flowsByDate.get(d) ?? [];
    list.push(tx);
    flowsByDate.set(d, list);
  }

  const result: DailyValueFlow[] = [];

  // One forward-only pass over the history instead of a full computeHoldings replay per
  // day (issue #896); snapshot() is equivalent to computeHoldings(…, asOf) (parity-tested).
  const cursor = createHoldingsCursor(transactions, corporateActions);

  for (const date of dates) {
    const fx = fxAt(date);
    // Holdings at end of this date. CAs always applied; txns filtered to ≤ date.
    const asOf = new Date(`${date}T23:59:59.999Z`);
    cursor.advanceTo(asOf);
    const holdings = cursor.snapshot();
    onHoldings?.(date, holdings);

    // Market value: Σ qty × adjustedClose × FX. An instrument with no usable price
    // AND no price at all before this date is valued at cost basis instead of
    // excluded (issue #744) — see hasEverPriced's doc comment for why an in-series
    // gap is deliberately NOT treated the same way.
    const valueHolding = (h: Holding): Decimal => {
      const p = priceAt(h.instrumentId, date);
      if (p !== null) {
        return D(convert(marketValue(h.quantity, p.close), p.currency, baseCurrency, fx));
      }
      if (h.costCurrency && hasEverPriced && !hasEverPriced(h.instrumentId, date)) {
        return D(convert(h.costBasis, h.costCurrency, baseCurrency, fx));
      }
      return ZERO;
    };
    let mv = ZERO;
    for (const h of holdings) {
      if (D(h.quantity).isZero()) continue;
      mv = mv.add(valueHolding(h));
    }

    // Effective flow: -Σ cashFlow(tx) for qualifying txns whose flow lands on this date.
    let flow = ZERO;
    const dayTxns = flowsByDate.get(date) ?? [];
    for (const tx of dayTxns) {
      const { type } = tx;
      if (isDepotTransfer(tx)) {
        // Shares moved in/out with no cash: book the value they add/remove as a flow so
        // the transfer day is return-neutral (audit B1). Checked before the trade/bonus
        // branches so a legacy bonus+kind:"transfer_in" row lands here too.
        flow = flow.add(
          transferValueFlow(tx, transactions, corporateActions, asOf, valueHolding, holdings, (t) =>
            cursor.holdingWithout(t, asOf),
          ),
        );
      } else if (isTradeType(type)) {
        // effectiveFlow -= cashFlow(tx)
        // buy: cashFlow < 0 → -cashFlow > 0 (cost added to flow)
        // sell: cashFlow > 0 → -cashFlow < 0 (proceeds subtracted from flow)
        const cf = cashFlow(tx);
        flow = flow.sub(D(convert(cf.toString(), tx.currency, baseCurrency, fx)));
      } else if ((type === "dividend" || type === "coupon") && tx.instrumentId) {
        // Only net income for realSeries — flatProxy price doesn't drop on ex-date.
        if (kindOf(tx.instrumentId) === "realSeries") {
          const cf = cashFlow(tx);
          flow = flow.sub(D(convert(cf.toString(), tx.currency, baseCurrency, fx)));
        }
      }
      // deposit/withdrawal/fee/interest/loan_*/split/rights: don't affect holdings MV →
      // no effectiveFlow contribution. A plain `bonus` (free shares) does raise MV, but
      // that is return, not capital — also no flow.
    }

    result.push({
      date,
      marketValue: mv.toString(),
      effectiveFlow: flow.toString(),
    });
  }

  return result;
}

const BASE = 100;

/**
 * Chain the TWR index from a (marketValue, effectiveFlow) series.
 * V_{t-1} = 0: r_t = 0, index carries forward (no reset).
 *
 * Guards against data artifacts:
 * - r_t ≤ −1 (a ≥100% single-day loss): carried forward — a held, long-only position
 *   cannot legitimately lose 100%+ of its value in one day; this only happens when a
 *   snapshot's marketValue was recorded as ~0 with no offsetting flow (a stale/missing
 *   price, not a real return).  Applying it would multiply the index by ≤0, permanently
 *   zeroing (or flipping the sign of) every subsequent point.
 * - |r_t| > MAX_SINGLE_DAY_RETURN (default SINGLE_DAY_MAX_PCT, 50%): also carried
 *   forward — a diversified portfolio cannot gain or lose more than 50% in a single
 *   day; values beyond this threshold indicate a stale/missing price in one or more
 *   snapshots that would otherwise corrupt the entire index chain, drawdown, and
 *   volatility metrics.
 *
 * Caveat: SINGLE_DAY_MAX_PCT is tuned for diversified multi-holding books.  Concentrated
 * single-name portfolios can see real >50% days (takeover gap, limit move, M&A close)
 * — those days will be silently dropped, and TWR/drawdown will understate the move.
 * Callers serving single-stock portfolios should pass a per-caller override.
 */
export function chainIndex(
  series: DailyValueFlow[],
  base = BASE,
  maxSingleDayReturn: number = SINGLE_DAY_MAX_PCT / 100,
): IndexPoint[] {
  // Daily growth 1 + r_t, or null where there is no usable previous value (first point,
  // previous value zero): the index just carries there.
  const rawGrowths: (Decimal | null)[] = series.map((point, i) => {
    if (i === 0) return null;
    const prevMv = D(series[i - 1]!.marketValue);
    if (prevMv.isZero()) return null;
    return D(point.marketValue).sub(D(point.effectiveFlow)).div(prevMv);
  });
  const { growths, pairs } = neutralizeVPairs(rawGrowths, maxSingleDayReturn);
  logVPairs(
    pairs.map((i) => ({
      dates: [series[i]!.date, series[i + 1]!.date],
      growths: [rawGrowths[i]!, rawGrowths[i + 1]!],
    })),
  );

  const result: IndexPoint[] = [];
  let index = D(base);

  for (let i = 0; i < series.length; i++) {
    const point = series[i]!;
    const growth = growths[i];

    if (growth) {
      // r_t = (V_t − flow_t) / V_{t-1} − 1
      const rt = growth.sub(1);
      // Guard: growth ≤ 0 (≥100% loss) or |rt| > threshold (suspect single-day move).
      // Both indicate data artifacts (stale/missing prices), not real returns.
      if (growth.gt(0) && rt.abs().lte(maxSingleDayReturn)) {
        index = index.mul(growth);
      } else if (typeof process !== "undefined" && process.stderr) {
        // Log dropped days so artifact prices become visible in logs instead of
        // silently vanishing — aids debugging stale/missing price data.
        process.stderr.write(
          JSON.stringify({
            level: "warn",
            msg: "[twr] dropped artifact day",
            date: point.date,
            rt: rt.toString(),
            reason: growth.lte(0) ? "negative_growth" : "exceeds_max_single_day_return",
          }) + "\n",
        );
      }
    }
    // growth === null: first point or previous value zero — index carries forward.

    const pct = index.div(base).sub(1).mul(100);
    result.push({ date: point.date, index: index.toString(), pct: pct.toString() });
  }
  return result;
}

/**
 * Find V-pairs in a series of daily growths (`1 + r`, `null` = no growth that day) and
 * neutralize them (both growths → 1).  A V-pair is two ADJACENT days (i, i+1) where day i
 * passes the single-day guard (`growth > 0 && |r| ≤ cap`), day i+1 fails it on size
 * (`|r| > cap`), and the two growths cancel: `|g_i × g_{i+1} − 1| ≤ V_PAIR_TOLERANCE`.
 *
 * Why: the guard is asymmetric in effect — an artifact that removes 33–50 % in one day is
 * accepted, while the rebound that undoes it (+50 % … +100 %) is dropped, leaving the
 * artifact step in the index forever.  Only a pair that cancels is neutralized; a lone large
 * move, or a large move followed by an unrelated one, behaves exactly as before.  The cap
 * itself is deliberately NOT made symmetric (single-asset books have real −33 %…−50 % days).
 *
 * Shared by `chainIndex` and `aggregateValueFlows` — keep the rule in this one place.
 * Returns the (copied) growths and the index `i` of each pair's first day.
 */
export function neutralizeVPairs(
  growths: readonly (Decimal | null)[],
  maxSingleDayReturn: number = SINGLE_DAY_MAX_PCT / 100,
): { growths: (Decimal | null)[]; pairs: number[] } {
  const out = [...growths];
  const pairs: number[] = [];
  for (let i = 0; i + 1 < growths.length; i++) {
    const g1 = growths[i];
    const g2 = growths[i + 1];
    if (!g1 || !g2) continue;
    const passes = g1.gt(0) && g1.sub(1).abs().lte(maxSingleDayReturn);
    const fails = g2.gt(0) && g2.sub(1).abs().gt(maxSingleDayReturn);
    if (!passes || !fails) continue;
    if (g1.mul(g2).sub(1).abs().lte(V_PAIR_TOLERANCE)) {
      out[i] = D(1);
      out[i + 1] = D(1);
      pairs.push(i);
      i++; // day i+1 is spent; it cannot start another pair
    }
  }
  return { growths: out, pairs };
}

function logVPairs(found: { dates: [string, string]; growths: [Decimal, Decimal] }[]): void {
  if (typeof process === "undefined" || !process.stderr) return;
  for (const p of found) {
    process.stderr.write(
      JSON.stringify({
        level: "warn",
        msg: "[twr] neutralized V-shaped artifact pair",
        dates: p.dates,
        growths: p.growths.map((g) => g.toString()),
      }) + "\n",
    );
  }
}

/**
 * Sum per-portfolio (marketValue, effectiveFlow) series across portfolios per date, over the
 * UNION of dates any portfolio has a point on, then sort by date. Use this before `chainIndex`
 * for the aggregate view — you cannot average per-portfolio indices.
 *
 * Each portfolio's own series is sanitized against its own history BEFORE summing (not after,
 * unlike `chainIndex`'s aggregate-level guard) — a single portfolio's data artifact must not
 * corrupt every other portfolio's genuine return on the same day:
 *
 * - **Missing row** (no point for this portfolio on a date another portfolio has a point on):
 *   carry the portfolio's last known value forward, contributing zero flow. Before the
 *   portfolio's first-ever point it contributes nothing at all (unchanged from prior
 *   behaviour) — that is not a gap, the portfolio simply doesn't exist yet.
 * - **Present but implausible row**: carry the prior value forward and accumulate the row's
 *   flow in a per-leg pending amount. The pending flow is booked once in `entry.flow` on the
 *   day the leg next accepts a value (a plausible day or the re-anchor day), then reset. If
 *   the leg's series ends before it accepts another value, its last raw value and the pending
 *   flow are accepted together on its last present date and that value is carried on every
 *   later aggregate date where the leg has no row, so value and flow agree and a recorded
 *   flow is never booked against a stale anchor. The plausibility test nets out both
 *   today's flow and deferred flows; for an inflow (or a day with a deferred flow) it measures
 *   the residual gain against the prior value plus the net flow.
 * - **Present, implausible, AND exactly zero**: treated as a genuine termination (the position
 *   was liquidated, or its transactions were deleted/moved out) rather than a data artifact —
 *   any deferred flows are settled. Without a recorded flow for the day, a deferred outflow
 *   is booked on its own; otherwise the prior value is booked as an *outflow* to account for
 *   the disappearance. A later reappearance is accepted
 *   unconditionally, mirroring `chainIndex`'s own reset-proof handling of `prevMv.isZero()`.
 * - **Implausible for more than MAX_IMPLAUSIBLE_STREAK_BEFORE_REANCHOR consecutive days**: the carried-forward
 *   anchor is deliberately never updated on a single implausible day (so a one-day glitch that
 *   recovers doesn't drag the baseline along with it), but that alone would freeze a leg forever
 *   if it never lands back within range of the pre-glitch anchor — a genuine large move, or a
 *   price feed resuming at a rebased level, would never be re-accepted. After the streak limit,
 *   the current value is accepted as the new baseline unconditionally.
 */
export function aggregateValueFlows(
  perPortfolio: DailyValueFlow[][],
  maxSingleDayReturn: number = SINGLE_DAY_MAX_PCT / 100,
): DailyValueFlow[] {
  const dates = [...new Set(perPortfolio.flatMap((series) => series.map((p) => p.date)))].sort();

  const byDate = new Map<string, { mv: Decimal; flow: Decimal }>();
  for (const date of dates) byDate.set(date, { mv: ZERO, flow: ZERO });

  // A leg stuck rejecting every day against a stale anchor would freeze forever if a
  // genuine, sustained move (a correction, a provider fix, a real rebase) never lands
  // back within range of that old anchor — see MAX_IMPLAUSIBLE_STREAK_BEFORE_REANCHOR below.
  //
  // Deliberate trade-off: once the streak limit is hit, a leg still frozen on genuinely
  // bad data (not a real move) will un-freeze into that bad value instead of staying
  // frozen. Bounded wrongness (at most this many days of an artifact reaching the
  // aggregate) was chosen over unbounded freezing (a leg silently vanishing from the
  // aggregate forever) — do not "fix" this back to freezing indefinitely.
  //
  // Carry at most this many consecutive implausible days before re-anchoring.
  const MAX_IMPLAUSIBLE_STREAK_BEFORE_REANCHOR = 3;

  for (const series of perPortfolio) {
    const byRawDate = new Map(series.map((p) => [p.date, p]));
    let lastGoodMv: Decimal | null = null;
    let pendingFlow = ZERO;
    let implausibleStreak = 0;

    // V-pairs within this leg (same shared rule as chainIndex), keyed by the artifact day.
    const rows = [...series].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
    const rawGrowths = rows.map((p, i) => {
      if (i === 0) return null;
      const prev = D(rows[i - 1]!.marketValue);
      if (prev.isZero()) return null;
      return D(p.marketValue).sub(D(p.effectiveFlow)).div(prev);
    });
    const vPairs = neutralizeVPairs(rawGrowths, maxSingleDayReturn).pairs;
    logVPairs(
      vPairs.map((i) => ({
        dates: [rows[i]!.date, rows[i + 1]!.date],
        growths: [rawGrowths[i]!, rawGrowths[i + 1]!],
      })),
    );
    const artifactDays = new Set(vPairs.map((i) => rows[i]!.date));

    for (const date of dates) {
      const raw = byRawDate.get(date);
      const entry = byDate.get(date)!;

      if (!raw) {
        // No point for this portfolio today. Carry its last known value forward once it
        // exists; before its first-ever point it simply isn't part of the aggregate yet.
        if (lastGoodMv !== null) entry.mv = entry.mv.add(lastGoodMv);
        continue;
      }

      const mv = D(raw.marketValue);
      const flow = D(raw.effectiveFlow);

      if (lastGoodMv === null || lastGoodMv.isZero()) {
        // First point ever for this leg, or resuming after a termination: no meaningful
        // prior baseline to sanity-check against (dividing by zero) — accept as-is.
        entry.mv = entry.mv.add(mv);
        entry.flow = entry.flow.add(flow);
        lastGoodMv = mv;
        implausibleStreak = 0;
        continue;
      }

      const netFlow = pendingFlow.add(flow);
      const netMv = mv.sub(netFlow);
      const capital = lastGoodMv.add(netFlow);
      const rt: Decimal =
        (flow.gt(0) || !pendingFlow.isZero()) && !capital.isZero()
          ? netMv.sub(lastGoodMv).div(capital)
          : netMv.div(lastGoodMv).sub(1);
      const growth = D(1).add(rt);
      const plausible: boolean = growth.gt(0) && rt.abs().lte(maxSingleDayReturn);

      if (!plausible && mv.isZero()) {
        // Settle deferred flows once. With a recorded flow, book the net flow; with none,
        // a deferred outflow is booked alone, otherwise the prior value is an inferred outflow.
        entry.flow = entry.flow.add(
          flow.isZero() ? (pendingFlow.lt(0) ? pendingFlow : pendingFlow.sub(lastGoodMv)) : netFlow,
        );
        lastGoodMv = ZERO;
        pendingFlow = ZERO;
        implausibleStreak = 0;
        continue;
      }

      if (!plausible && implausibleStreak < MAX_IMPLAUSIBLE_STREAK_BEFORE_REANCHOR) {
        implausibleStreak++;
        entry.mv = entry.mv.add(lastGoodMv);
        pendingFlow = netFlow;
        continue;
      }

      // On the first day of a V-pair, book a neutral move so the rebound is judged
      // against the corrected anchor. Otherwise accept the value, including on re-anchor.
      lastGoodMv = plausible && artifactDays.has(date) ? lastGoodMv.add(netFlow) : mv;
      entry.mv = entry.mv.add(lastGoodMv);
      entry.flow = entry.flow.add(netFlow);
      pendingFlow = ZERO;
      implausibleStreak = 0;
    }

    // The leg's series ended while a flow was still deferred: accept its last raw value
    // together with the pending flow on its last present date, so the flow is not booked
    // against a stale carried value (which would read as a return on the aggregate).
    if (!pendingFlow.isZero() && rows.length > 0) {
      const lastRaw = rows[rows.length - 1]!;
      const accepted = D(lastRaw.marketValue);
      const delta = accepted.sub(lastGoodMv!);
      // Correct the last present date's contribution and every later date where this leg
      // has no row and would otherwise carry the stale anchor forward.
      for (const date of dates) {
        if (date < lastRaw.date) continue;
        const entry = byDate.get(date)!;
        entry.mv = entry.mv.add(delta);
      }
      byDate.get(lastRaw.date)!.flow = byDate.get(lastRaw.date)!.flow.add(pendingFlow);
    }
  }

  return dates.map((date) => {
    const { mv, flow } = byDate.get(date)!;
    return { date, marketValue: mv.toString(), effectiveFlow: flow.toString() };
  });
}

/** Alias: chain-index the summed aggregate flows. Same as chainIndex. */
export const chainAggregateIndex = chainIndex;

/**
 * The TWR fields of one history row: the index level and the percentage, or **neither**
 * when the date has no index point.
 *
 * A missing percentage is not 0 %. Substituting 0 draws a −100 % cliff on a base-100
 * rebased chart — the number the row does not have, drawn as if it had it (audit R4-E5).
 * Leaving the fields off says "no value here", and the chart breaks the line there.
 */
export function twrFields(
  indexById: Map<string, IndexPoint>,
  date: string,
): { index?: string; pct?: string } {
  const point = indexById.get(date);
  return point ? { index: point.index, pct: point.pct } : {};
}

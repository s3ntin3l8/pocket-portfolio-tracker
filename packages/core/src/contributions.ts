import { Decimal } from "decimal.js";
import { D } from "./decimal.js";
import { isAcquisitionType, isTransferType } from "./categorization.js";
import { cashFlow } from "./cash.js";
import { financingCost } from "./loans.js";
import { convert, type FxRateFn } from "./networth.js";
import { toDateKey } from "./date-utils.js";
import { applyShareCorporateAction } from "./holdings.js";
import { mergerCarry } from "./contribution-merger.js";
import type { CoreTransaction, CorporateAction } from "./types.js";

/**
 * Acquisition `kind`s that are NOT the user's own external money and therefore
 * never count as a contribution, even though they buy shares (broker-credited
 * reinvestment). `roundup` is deliberately NOT here — round-ups are the user's
 * own spare change. `reinvestment` is a dividend reinvestment (TR "Reinvestition
 * der Dividende") booked as a `buy` funded by the dividend (return), not external
 * capital — so it's excluded here while still building the average-cost pool.
 * `merger` is the buy leg of a fund merger (Fondsverschmelzung): the new shares
 * replace old ones rather than being newly-funded, so they are not contributed
 * capital (its sell leg is likewise kept out of `outflow` — see {@link outsideDays}). A later
 * sale of the new fund withdraws the contributed cost carried over from the old one, not the
 * buy leg's price, which a taxable merger steps up to market value.
 */
const EXCLUDED_ACQUISITION_KINDS = new Set(["saveback", "merger", "reinvestment", "crypto_bonus"]);

export interface ContributionInput {
  txns: CoreTransaction[];
  displayCurrency: string;
  fx: FxRateFn;
  now?: Date;
  /**
   * Where this portfolio's investment boundary sits (see CLAUDE.md "one boundary
   * per portfolio"). Each boundary counts exactly one side, never both — which is
   * what avoids double-counting the same money.
   * - "inside" (cash counts — Tagesgeld/Festgeld/savings depot): contribution is
   *   net external cash, `deposit − withdrawal` per month. Buys are internal
   *   reallocations of cash already inside the boundary and never count.
   * - "outside" (cash excluded — mixed/checking, invest-only): contribution is net
   *   invested capital — externally-funded acquisitions (`buy`/`savings_plan`, and
   *   `transfer_in` share transfers) at cost, minus sells at average cost. Income
   *   (dividend/coupon/interest) and broker-credited reinvestment (`saveback`,
   *   bonus shares) are return, never contribution. A financed purchase contributes the
   *   investor's own money only: every financing leg ({@link isFinancingLeg}) counts at its
   *   cash amount, so the drawdown nets the buy down to the down payment and each repayment
   *   (principal + margin) counts when paid (docs/loans.md).
   */
  boundary?: "inside" | "outside";
  /**
   * Split/bonus corporate actions for the instruments in `txns`. The average-cost pool
   * both walks keep is rescaled on each action's ex-date (same rule as
   * `computeHoldings`), so a sell after a 10:1 split removes the right fraction of cost
   * (audit B9). Omitted → no actions (pre-B9 behavior).
   */
  corporateActions?: CorporateAction[];
}

export interface ContributionStats {
  displayCurrency: string;
  totalContributed: string;
  totalWithdrawn: string;
  netContributed: string;
  /** Count of calendar months from the first contribution month through the current
   * month (inclusive). Used as the denominator for monthlyAverage so idle months
   * dilute the average correctly. */
  monthsElapsed: number;
  /** Count of distinct calendar months that had non-zero net contribution activity.
   * Kept for existing consumers; use monthsElapsed for the per-month average. */
  monthsActive: number;
  /** Net contribution divided by monthsElapsed (all months since first transaction). */
  monthlyAverage: string;
  /** Net contribution per calendar month, ascending by `month` (YYYY-MM). */
  series: { month: string; contributed: string }[];
  /** Net contribution per calendar DAY, ascending by `date` (YYYY-MM-DD). Day-resolution
   * companion to `series`; `series` is the month rollup of these same buckets. Used by the
   * overlay chart so the contributed step lands on the actual transaction day. */
  dailySeries: { date: string; contributed: string }[];
}

interface FlowAgg {
  inflow: Decimal;
  outflow: Decimal;
}

/** UTC year-month-day bucket key, e.g. "2026-06-28". Day resolution so the contributed
 * step aligns with the daily value series (`portfolioSnapshots.date` is likewise UTC). */
const dayKey = toDateKey;

/**
 * Count of inclusive calendar months from `firstKey` ("YYYY-MM") through the
 * month containing `now`. Returns at least 1 so the denominator is never zero.
 * Example: first="2025-08", now=2026-06 → (2026-2025)*12 + (6-8) + 1 = 11 months.
 */
function elapsedMonths(firstKey: string, now: Date): number {
  const [fy, fm] = firstKey.split("-").map(Number);
  const ny = now.getUTCFullYear();
  const nm = now.getUTCMonth() + 1; // 1-based
  return Math.max(1, (ny - fy) * 12 + (nm - fm) + 1);
}

/** Cash amount of a deposit landing inside the boundary (fees reduce what lands). */
function depositInflow(tx: CoreTransaction, fx: FxRateFn, display: string): Decimal {
  const amount = D(tx.price).sub(D(tx.fees));
  return D(convert(amount.toString(), tx.currency, display, fx));
}

/** Outflow magnitude of a withdrawal (cash leaving, including fees). */
function withdrawalOutflow(tx: CoreTransaction, fx: FxRateFn, display: string): Decimal {
  const amount = D(tx.price).add(D(tx.fees));
  return D(convert(amount.toString(), tx.currency, display, fx));
}

/** Whether an acquisition is the user's own external capital (outside boundary). */
function isExternalAcquisition(tx: CoreTransaction): boolean {
  // Reward-funded (cash_neutral) acquisitions still build the cost-basis pool but are
  // not the user's own capital — never a contribution.
  if (tx.status === "cash_neutral") return false;
  if (tx.kind && EXCLUDED_ACQUISITION_KINDS.has(tx.kind)) return false;
  if (isAcquisitionType(tx.type)) return true;
  // First-class transfer_in: shares owned elsewhere arrive at carried cost.
  // They represent capital the user already deployed — count as contributed.
  if (tx.type === "transfer_in") return true;
  // `bonus` rows are zero-cash share receipts (corporate actions, reinvested
  // dividends) — only a legacy transfer_in-tagged row is contributed capital.
  if (tx.type === "bonus") return tx.kind === "transfer_in";
  return false;
}

/**
 * Whether a row is a leg of a financed purchase that moves money between the investor and the
 * loan: the drawdown, a repayment (principal + margin), or a loan's own `fee` leg (admin fee, or a
 * negative one for a discount). A repayment counts whether or not it is linked to a loan, the same
 * as `liabilityBalances` reduces the liability for every one (docs/loans.md).
 */
export function isFinancingLeg(tx: Pick<CoreTransaction, "type" | "loanId">): boolean {
  if (tx.type === "loan_drawdown" || tx.type === "loan_repayment") return true;
  return tx.type === "fee" && tx.loanId != null;
}

/**
 * The investor's own money a financing leg moves into a cash-OUTSIDE boundary (signed: the
 * drawdown is borrowed money, so it is negative and nets the financed buy down to the down
 * payment; a repayment's principal + margin and a loan fee leg are positive). Its cash amount
 * `−cashFlow`, the same figure the XIRR flow list takes (`flows.ts`), so value − contribution =
 * the asset's gain − the financing costs paid (docs/loans.md).
 */
function financingContribution(tx: CoreTransaction, fx: FxRateFn, display: string): Decimal {
  return D(convert(cashFlow(tx).neg().toString(), tx.currency, display, fx));
}

/**
 * Cash amount of a securities transfer landing inside the boundary (at carried cost).
 * Fees add to the carried basis, same as an acquisition's cost basis (`qty × price + fees`)
 * — a transfer's fee is a real cost incurred to move the shares, not something that
 * reduces what "landed".
 */
function transferInflow(tx: CoreTransaction, fx: FxRateFn, display: string): Decimal {
  const gross = D(tx.quantity).abs().mul(D(tx.price)).add(D(tx.fees));
  return D(convert(gross.toString(), tx.currency, display, fx));
}

/**
 * A single dated, signed cash-flow crossing the boundary, in XIRR convention: negative =
 * capital entering the boundary (a contribution), positive = capital leaving it (a
 * withdrawal/return of capital). This is the per-transaction view of the same walk
 * {@link insideDays}/{@link outsideDays} do at day resolution — kept in lockstep with
 * them (see {@link walkInsideDays}/{@link walkOutsideDays}) so contributions and the
 * transfer valuation both come from one boundary walk, never two divergent ones.
 * `isTransfer` tags points sourced from `transfer_in`/`transfer_out` (or the legacy
 * `bonus`+`kind:"transfer_in"` pattern) so {@link transferFlowPoints} can pull just
 * those out — the walk's cost-basis valuation for a transfer is correct for every
 * consumer, but its cost-basis valuation of a `sell` (used for contribution tracking)
 * is NOT the same thing a cash-flow-based consumer like XIRR needs (that wants sale
 * proceeds, not cost-of-sold) — see `services/api`'s `flows.ts` for how the two are
 * composed back together.
 */
interface FlowPoint {
  date: Date;
  amount: Decimal;
  isTransfer: boolean;
}

interface DayWalkResult {
  days: Map<string, FlowAgg>;
  points: FlowPoint[];
}

// ---------------------------------------------------------------------------
// Average-cost pool — shared by both boundary walks
// ---------------------------------------------------------------------------

/** A running average-cost position for one instrument, in its cost (trade) currency. */
interface PoolPosition {
  qty: Decimal;
  /** Tax-basis cost: what a `transfer_out` carries to the receiving depot. */
  cost: Decimal;
  /** The pool's contributed capital: what a `sell` withdraws. Differs from `cost` only
   * after a merger buy leg priced away from the carried cost. */
  contributed: Decimal;
  costCurrency: string;
}

/** Transaction types that add to the average-cost pool (at `qty × price + fees`). */
function isPoolAcquisition(tx: CoreTransaction): boolean {
  return (
    tx.type === "buy" ||
    tx.type === "savings_plan" ||
    tx.type === "bonus" ||
    tx.type === "transfer_in"
  );
}

/**
 * Returns an `advance(to)` that applies, in ex-date order, every split/bonus action with
 * `exDate` strictly before `to` to the pool's quantities (cost unchanged). Strictly
 * before = a transaction at the action's exact instant is processed first, matching
 * `computeHoldings`' stable event order. Call it with each transaction's `executedAt`
 * while replaying the pool chronologically.
 */
function corporateActionCursor(
  pool: Map<string, PoolPosition>,
  corporateActions: CorporateAction[],
): (to: Date) => void {
  const pending = corporateActions
    .filter((ca) => ca.type === "split" || ca.type === "bonus")
    .slice()
    .sort((a, b) => a.exDate.getTime() - b.exDate.getTime());
  let i = 0;
  return (to: Date) => {
    while (i < pending.length && pending[i]!.exDate.getTime() < to.getTime()) {
      const ca = pending[i++]!;
      const p = pool.get(ca.instrumentId);
      if (p) p.qty = applyShareCorporateAction(p.qty, ca);
    }
  };
}

/**
 * Instruments whose pool-building acquisitions span more than one currency. Their cost
 * basis is meaningless (currency-blind), so both walks drop them rather than crash the
 * whole summary. `warn` emits the structured warning once per instrument.
 */
function mixedCurrencyInstruments(sorted: CoreTransaction[], warn: boolean): Set<string> {
  const skipped = new Set<string>();
  const acquisitionCurrencies = new Map<string, Set<string>>();
  for (const tx of sorted) {
    if (!tx.instrumentId || !isPoolAcquisition(tx)) continue;
    const set = acquisitionCurrencies.get(tx.instrumentId) ?? new Set<string>();
    set.add(tx.currency);
    acquisitionCurrencies.set(tx.instrumentId, set);
  }
  for (const [instrumentId, ccys] of acquisitionCurrencies) {
    if (ccys.size > 1) {
      skipped.add(instrumentId);
      if (warn) {
        process.stderr.write(
          JSON.stringify({
            level: "warn",
            event: "contributions_mixed_currency_instrument",
            instrumentId,
            currencies: [...ccys].sort(),
          }) + "\n",
        );
      }
    }
  }
  return skipped;
}

/** Add an acquisition to the pool; returns its gross cost (`qty × price + fees`, costCurrency). */
function poolAcquire(pool: Map<string, PoolPosition>, tx: CoreTransaction): Decimal {
  const id = tx.instrumentId!;
  let p = pool.get(id);
  if (!p) {
    p = { qty: D(0), cost: D(0), contributed: D(0), costCurrency: tx.currency };
    pool.set(id, p);
  }
  const gross = D(tx.quantity).abs().mul(D(tx.price)).add(D(tx.fees));
  p.qty = p.qty.add(D(tx.quantity).abs());
  p.cost = p.cost.add(gross);
  p.contributed = p.contributed.add(gross);
  return gross;
}

/**
 * Remove `tx.quantity` (clamped to the held quantity) from the pool at the running average
 * cost; returns that cost (tax basis and contributed capital) in the pool's costCurrency, or
 * null when nothing is held.
 */
function poolRemove(
  pool: Map<string, PoolPosition>,
  tx: CoreTransaction,
): { cost: Decimal; contributed: Decimal; costCurrency: string } | null {
  const p = pool.get(tx.instrumentId!);
  if (!p || p.qty.lte(0)) return null;
  const qty = Decimal.min(D(tx.quantity).abs(), p.qty);
  const cost = p.cost.div(p.qty).mul(qty);
  const contributed = p.contributed.div(p.qty).mul(qty);
  p.qty = p.qty.sub(qty);
  p.cost = p.cost.sub(cost);
  p.contributed = p.contributed.sub(contributed);
  return { cost, contributed, costCurrency: p.costCurrency };
}

/**
 * Carried cost of every `transfer_out` row: the running average cost of the shares leaving,
 * replayed chronologically through the same pool the outside walk uses (audit B4). Rows
 * with nothing held (or on a mixed-currency instrument) are absent — no value leaves.
 */
function transferOutCarriedCosts(
  txns: CoreTransaction[],
  corporateActions: CorporateAction[],
): Map<CoreTransaction, { cost: Decimal; costCurrency: string }> {
  const out = new Map<CoreTransaction, { cost: Decimal; costCurrency: string }>();
  if (!txns.some((tx) => tx.type === "transfer_out")) return out;
  const sorted = [...txns].sort((a, b) => a.executedAt.getTime() - b.executedAt.getTime());
  const skipped = mixedCurrencyInstruments(sorted, false);
  const pool = new Map<string, PoolPosition>();
  const advanceCorporateActions = corporateActionCursor(pool, corporateActions);
  for (const tx of sorted) {
    advanceCorporateActions(tx.executedAt);
    if (!tx.instrumentId || skipped.has(tx.instrumentId)) continue;
    if (isPoolAcquisition(tx)) {
      poolAcquire(pool, tx);
    } else if (tx.type === "sell") {
      poolRemove(pool, tx);
    } else if (tx.type === "transfer_out") {
      const removed = poolRemove(pool, tx);
      if (removed) out.set(tx, removed);
    }
  }
  return out;
}

/**
 * Add a financing leg's cost ({@link financingCost}: a repayment's margin, a loan fee leg) to the
 * pool cost of the instrument its loan financed, leaving the quantity alone. Only in the
 * cash-outside walk: inside the boundary financing costs leave the value through cash and are
 * never contributed, so they don't belong in the carried cost of shares leaving. A leg whose loan
 * financed no instrument, or whose currency isn't the pool's, adds nothing.
 */
function addFinancingToPool(
  pool: Map<string, PoolPosition>,
  tx: CoreTransaction,
  loanInstrument: Map<string, string>,
  skippedInstruments: Set<string>,
): void {
  const cost = financingCost(tx);
  if (cost === null || cost.isZero()) return;
  const id = loanInstrument.get(tx.loanId!);
  if (!id || skippedInstruments.has(id)) return;
  let p = pool.get(id);
  if (!p) {
    // A leg sorted ahead of its buy (same instant): open the position at zero quantity.
    p = { qty: D(0), cost: D(0), contributed: D(0), costCurrency: tx.currency };
    pool.set(id, p);
  }
  if (p.costCurrency !== tx.currency) return;
  p.cost = p.cost.add(cost);
  p.contributed = p.contributed.add(cost);
}

/**
 * Walks the INSIDE-boundary rules (net external cash) once, producing both the
 * day-bucketed view {@link insideDays} needs and the per-transaction point view
 * {@link boundaryFlowPoints} needs — same amounts, same inclusion rules, two shapes.
 */
function walkInsideDays(
  txns: CoreTransaction[],
  fxAt: FxAt,
  display: string,
  corporateActions: CorporateAction[] = [],
): DayWalkResult {
  const months = new Map<string, FlowAgg>();
  const points: FlowPoint[] = [];
  const transferOutCosts = transferOutCarriedCosts(txns, corporateActions);
  for (const tx of txns) {
    const fx = fxAt(tx.executedAt);
    const key = dayKey(tx.executedAt);
    const m = months.get(key) ?? { inflow: D(0), outflow: D(0) };
    if (tx.type === "deposit") {
      const amount = depositInflow(tx, fx, display);
      m.inflow = m.inflow.add(amount);
      points.push({ date: tx.executedAt, amount: amount.neg(), isTransfer: false });
    } else if (tx.type === "withdrawal") {
      const amount = withdrawalOutflow(tx, fx, display);
      m.outflow = m.outflow.add(amount);
      points.push({ date: tx.executedAt, amount, isTransfer: false });
    } else if (tx.type === "transfer_in") {
      // Inbound transfer: shares arrive at carried cost — that value crosses the boundary
      // as contributed capital (same logic as a deposit for an inside-boundary portfolio).
      const amount = transferInflow(tx, fx, display);
      m.inflow = m.inflow.add(amount);
      points.push({ date: tx.executedAt, amount: amount.neg(), isTransfer: true });
    } else if (tx.type === "transfer_out") {
      // Outbound transfer: capital leaves the boundary at carried cost basis — the running
      // average cost of the shares leaving, never the row's own price (audit B4: broker
      // feeds carry transfer_out at price 0, which made the outflow 0 while the value
      // dropped). Nothing held → nothing leaves.
      const carried = transferOutCosts.get(tx);
      if (!carried) continue;
      const amount = D(convert(carried.cost.toString(), carried.costCurrency, display, fx));
      m.outflow = m.outflow.add(amount);
      points.push({ date: tx.executedAt, amount, isTransfer: true });
    } else {
      continue;
    }
    months.set(key, m);
  }
  return { days: months, points };
}

/** Per-day {inflow, outflow} when cash is INSIDE the boundary: net external cash. */
function insideDays(
  txns: CoreTransaction[],
  fx: FxRateFn,
  display: string,
  corporateActions: CorporateAction[],
): Map<string, FlowAgg> {
  return walkInsideDays(txns, () => fx, display, corporateActions).days;
}

/**
 * Per-day {inflow, outflow} when cash is OUTSIDE the boundary: net invested
 * capital. Inflow = externally-funded acquisitions at cost; outflow = sells at
 * running average contributed cost (so the cumulative net equals the cost basis still
 * deployed, pairing correctly with the securities-only value used downstream).
 * All real acquisitions (incl. broker-credited ones) build the average-cost pool;
 * only externally-funded ones count toward `inflow`.
 */
function walkOutsideDays(
  txns: CoreTransaction[],
  fxAt: FxAt,
  display: string,
  corporateActions: CorporateAction[] = [],
): DayWalkResult {
  const sorted = [...txns].sort((a, b) => a.executedAt.getTime() - b.executedAt.getTime());
  // Pool is denominated in costCurrency (the trade currency of the instrument's
  // buys) — mirror of computeHoldings. Mixing currencies for one instrument is
  // meaningless (cost basis is currency-blind). Rather than crash the entire
  // summary (the original behavior) or skip-and-refund mid-loop, we pre-scan
  // for instruments whose acquisitions span more than one currency and drop
  // them entirely — every tx for that instrument is skipped in the main loop.
  const skippedInstruments = mixedCurrencyInstruments(sorted, true);
  const pool = new Map<string, PoolPosition>();
  const months = new Map<string, FlowAgg>();
  const points: FlowPoint[] = [];
  // Splits/bonus issues rescale pool quantities on their ex-date (audit B9) — without
  // this a sale after a 10:1 split drew cost at the pre-split per-share average.
  const advanceCorporateActions = corporateActionCursor(pool, corporateActions);
  // The instrument each loan financed (its buy leg carries both ids), so a leg's financing
  // cost joins that instrument's pool — same mapping as `financingByInstrument`.
  const loanInstrument = new Map<string, string>();
  for (const tx of sorted) {
    if (tx.loanId != null && tx.instrumentId != null)
      loanInstrument.set(tx.loanId, tx.instrumentId);
  }

  const merger = mergerCarry(sorted, corporateActions);

  for (const tx of merger.ordered) {
    advanceCorporateActions(tx.executedAt);
    if (isFinancingLeg(tx)) {
      // A financed purchase contributes the investor's own money only (docs/loans.md, #1459):
      // the buy above counts in full, the drawdown nets it down to the down payment, and each
      // repayment (principal + margin) and loan fee leg counts when paid — mirroring the
      // outstanding principal the value side nets out (`liabilityBalances`). Booked as a
      // signed `inflow`, so `totalContributed` is own money and `totalWithdrawn` stays sells.
      const fx = fxAt(tx.executedAt);
      const key = dayKey(tx.executedAt);
      const m = months.get(key) ?? { inflow: D(0), outflow: D(0) };
      const amount = financingContribution(tx, fx, display);
      m.inflow = m.inflow.add(amount);
      points.push({ date: tx.executedAt, amount: amount.neg(), isTransfer: false });
      months.set(key, m);
      // The financing cost (margin, admin fee, discount) is capital still deployed in the
      // financed position — like an order fee in a buy's gross cost — so it joins that
      // instrument's pool cost (not its quantity) and a sell draws it out pro rata with the
      // shares. Without this an exited position left the costs in net contributed for good.
      addFinancingToPool(pool, tx, loanInstrument, skippedInstruments);
      continue;
    }
    if (!tx.instrumentId) continue;
    if (skippedInstruments.has(tx.instrumentId)) continue;
    const fx = fxAt(tx.executedAt);
    const key = dayKey(tx.executedAt);
    const m = months.get(key) ?? { inflow: D(0), outflow: D(0) };

    if (isPoolAcquisition(tx)) {
      // Acquisitions add to the pool in costCurrency (NOT pre-converted to display).
      // The previous code accumulated in display, which forced a redundant conversion
      // at outflow time using tx.currency (the depot's base) — wrong for cross-currency
      // holdings where buys were priced in a non-base currency.
      const gross = poolAcquire(pool, tx);
      // A merger's buy leg is no new money: it takes over the contributed cost its sell leg(s)
      // drew, whatever price it carries (a taxable merger prices it at market value).
      const carried = merger.carried(tx);
      if (carried) {
        const p = pool.get(tx.instrumentId)!;
        p.contributed = p.contributed.sub(gross).add(carried);
      }
      if (isExternalAcquisition(tx)) {
        // Convert from costCurrency to display only at the inflow boundary.
        const amount = D(convert(gross.toString(), tx.currency, display, fx));
        m.inflow = m.inflow.add(amount);
        // isExternalAcquisition only returns true here for transfer_in or the legacy
        // bonus+kind:"transfer_in" pattern (buy/savings_plan are always external and
        // therefore not transfers) — see isExternalAcquisition's own branches.
        const isTransfer =
          isTransferType(tx.type) || (tx.type === "bonus" && tx.kind === "transfer_in");
        points.push({ date: tx.executedAt, amount: amount.neg(), isTransfer });
      }
    } else if (tx.type === "transfer_out") {
      // Outbound transfer removes from the avg-cost pool and counts as outflow
      // (capital leaving the boundary), analogous to a sell but with no P&L.
      const removed = poolRemove(pool, tx);
      if (!removed) continue;
      // Convert from costCurrency → display (B4 fix). Previously this used
      // `tx.currency` (= depot base), which double-converted when the pool was in
      // display, or silently zero-converted when the depot base equalled display.
      const amount = D(convert(removed.cost.toString(), removed.costCurrency, display, fx));
      m.outflow = m.outflow.add(amount);
      points.push({ date: tx.executedAt, amount, isTransfer: true });
    } else if (tx.type === "sell") {
      const p = pool.get(tx.instrumentId);
      const removed = poolRemove(pool, tx);
      // A merger's sell leg removes the old position but returns no capital — its contributed
      // cost moves into the new instrument's buy leg, and a later real sale of that fund
      // withdraws it (not the stepped-up tax basis). Draw the pool, skip outflow.
      if (tx.kind === "merger") {
        if (removed) merger.draw(tx, removed);
      } else if (p) {
        const contributed = removed?.contributed ?? D(0); // in costCurrency
        const amount = D(convert(contributed.toString(), p.costCurrency, display, fx));
        m.outflow = m.outflow.add(amount);
        points.push({ date: tx.executedAt, amount, isTransfer: false });
      }
    }
    months.set(key, m);
  }
  return { days: months, points };
}

/** Per-day {inflow, outflow} when cash is OUTSIDE the boundary: net invested
 * capital. See {@link walkOutsideDays} for the full rules. */
function outsideDays(
  txns: CoreTransaction[],
  fx: FxRateFn,
  display: string,
  corporateActions: CorporateAction[],
): Map<string, FlowAgg> {
  return walkOutsideDays(txns, () => fx, display, corporateActions).days;
}

/**
 * The FX rates in effect on a given date. A boundary walk converts each row with the
 * rates of that row's own `executedAt`, so a flow list can be paired with values that
 * were themselves converted at their own dates (per-year XIRR, #1020). Every consumer
 * that values the terminal amount at today's rate passes a constant (`() => fx`).
 */
export type FxAt = (date: Date) => FxRateFn;

/** One dated, signed cash-flow crossing a portfolio's investment boundary, in XIRR
 * convention (negative = contribution, positive = withdrawal/return of capital). */
export interface BoundaryFlowPoint {
  amount: number;
  date: Date;
}

/**
 * Per-transaction view of the SAME boundary walk {@link contributionStats} uses
 * ({@link walkInsideDays}/{@link walkOutsideDays}) — one dated, signed amount per
 * included transaction instead of a day-bucketed total. Values every row the way
 * `contributionStats` does: a `transfer_in` at carried cost, a `transfer_out` at
 * carried cost (inside) / running average cost (outside), a `sell` at cost-of-sold
 * (outside only — contributions track capital still deployed, not cash proceeds).
 *
 * **On the inside boundary this IS the complete, correct XIRR flow list** — deposit/
 * withdrawal/transfer_in/transfer_out are the only rows that ever cross an
 * inside boundary, and cost-basis valuation and cash-received valuation coincide for
 * all four (a deposit's cash-in *is* its cost). Consumers that need the inside
 * boundary's flows for XIRR/`totalReturnPct` can call this directly (as `flows.ts`
 * does).
 *
 * **On the outside boundary this is NOT the XIRR flow list** — a `sell` valued at
 * cost-of-sold discards the realized gain, and dividends aren't part of the walk at
 * all (they're return, never contribution — CLAUDE.md). A cash-flow-based consumer
 * (XIRR, `totalReturnPct`) needs sells at proceeds and dividends included; only the
 * *transfer* rows in this walk are what such a consumer was getting wrong before
 * (valued ≈0 via `cashFlow()` — issue #736). Use {@link transferFlowPoints} to pull
 * just those out and compose them with a proceeds/income-based flow list for the
 * non-transfer rows — see `services/api`'s `flows.ts`.
 */
export function boundaryFlowPoints(
  txns: CoreTransaction[],
  boundary: "inside" | "outside",
  displayCurrency: string,
  fx: FxRateFn,
  corporateActions: CorporateAction[] = [],
  /** Per-date rates (see {@link FxAt}); when given, each row converts at its own date's
   *  rate and `fx` is unused. */
  fxAt?: FxAt,
): BoundaryFlowPoint[] {
  // Archived + draft rows are excluded from every derivation — mirror contributionStats.
  const relevant = txns.filter((t) => t.status !== "archived" && t.status !== "draft");
  const at = fxAt ?? (() => fx);
  const { points } =
    boundary === "outside"
      ? walkOutsideDays(relevant, at, displayCurrency, corporateActions)
      : walkInsideDays(relevant, at, displayCurrency, corporateActions);
  return points
    .slice()
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map((p) => ({ amount: Number(p.amount.toString()), date: p.date }));
}

/**
 * Just the transfer-sourced points (`transfer_in`/`transfer_out`, or the legacy
 * `bonus`+`kind:"transfer_in"` pattern) from the same boundary walk
 * {@link boundaryFlowPoints} draws on — valued at carried/average cost, which is
 * correct for a transfer on EITHER boundary (a transfer moves shares, not cash; cost
 * basis is the only meaningful "amount" for it). Exists so a cash-flow-based consumer
 * on the outside boundary (XIRR, `totalReturnPct`) can take its non-transfer rows from
 * a proceeds/income-based valuation (`cashFlow()`) and its transfer rows from here,
 * rather than getting transfers wrong (as `cashFlow()` does — issue #736) or getting
 * every other row wrong (as delegating wholesale to {@link boundaryFlowPoints} would).
 */
export function transferFlowPoints(
  txns: CoreTransaction[],
  boundary: "inside" | "outside",
  displayCurrency: string,
  fx: FxRateFn,
  corporateActions: CorporateAction[] = [],
  /** Per-date rates (see {@link FxAt}); when given, each row converts at its own date's
   *  rate and `fx` is unused. */
  fxAt?: FxAt,
): BoundaryFlowPoint[] {
  const relevant = txns.filter((t) => t.status !== "archived" && t.status !== "draft");
  const at = fxAt ?? (() => fx);
  const { points } =
    boundary === "outside"
      ? walkOutsideDays(relevant, at, displayCurrency, corporateActions)
      : walkInsideDays(relevant, at, displayCurrency, corporateActions);
  return points
    .filter((p) => p.isTransfer)
    .slice()
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map((p) => ({ amount: Number(p.amount.toString()), date: p.date }));
}

/**
 * Derives contribution analytics (total/average money invested, per-month series)
 * from the raw transactions of one portfolio. No state is stored; everything is
 * computed from the source-of-truth transactions. See {@link ContributionInput.boundary}
 * for what counts as a contribution.
 */
export function contributionStats(input: ContributionInput): ContributionStats {
  const fx: FxRateFn = input.fx;
  const display = input.displayCurrency;
  const boundary = input.boundary ?? "inside";

  // Archived + draft rows are excluded from every derivation.
  const txns = input.txns.filter((t) => t.status !== "archived" && t.status !== "draft");
  const cas = input.corporateActions ?? [];
  const days =
    boundary === "outside"
      ? outsideDays(txns, fx, display, cas)
      : insideDays(txns, fx, display, cas);

  // Day-resolution series: non-zero net days, ascending. Drives the overlay chart so the
  // contributed step lands on the actual transaction day.
  const dailySeries: { date: string; contributed: string }[] = [];
  for (const key of [...days.keys()].sort()) {
    const { inflow, outflow } = days.get(key)!;
    const net = inflow.sub(outflow);
    if (!net.isZero()) dailySeries.push({ date: key, contributed: net.toString() });
  }

  // Roll day buckets up to month buckets — single source of truth, so every monthly stat
  // below is byte-identical to bucketing by month directly (Decimal addition is associative).
  const months = new Map<string, FlowAgg>();
  for (const [day, agg] of days) {
    const mk = day.slice(0, 7);
    const m = months.get(mk) ?? { inflow: D(0), outflow: D(0) };
    m.inflow = m.inflow.add(agg.inflow);
    m.outflow = m.outflow.add(agg.outflow);
    months.set(mk, m);
  }

  let totalContributed = D(0);
  let totalWithdrawn = D(0);
  const series: { month: string; contributed: string }[] = [];

  for (const key of [...months.keys()].sort()) {
    const { inflow, outflow } = months.get(key)!;
    const net = inflow.sub(outflow);
    totalContributed = totalContributed.add(inflow);
    totalWithdrawn = totalWithdrawn.add(outflow);
    if (!net.isZero()) series.push({ month: key, contributed: net.toString() });
  }

  const netContributed = totalContributed.sub(totalWithdrawn);
  const monthsActive = series.length;
  // Use elapsed calendar months (first bucket → now) as the denominator so that
  // idle months dilute the average correctly rather than being silently dropped.
  const now = input.now ?? new Date();
  const firstKey = [...months.keys()].sort()[0];
  const monthsElapsed = firstKey ? elapsedMonths(firstKey, now) : 1;
  const monthlyAverage = firstKey ? netContributed.div(monthsElapsed).toString() : "0";

  return {
    displayCurrency: display,
    totalContributed: totalContributed.toString(),
    totalWithdrawn: totalWithdrawn.toString(),
    netContributed: netContributed.toString(),
    monthsElapsed,
    monthsActive,
    monthlyAverage,
    series,
    dailySeries,
  };
}

/**
 * Merge several portfolios' {@link ContributionStats} (each already computed in the same
 * display currency, possibly under different boundaries) into one aggregate. Per-month net
 * series are summed by month and the totals re-derived — so each portfolio keeps its own
 * boundary instead of being collapsed into one cross-portfolio bucket.
 */
export function mergeContributionStats(
  stats: ContributionStats[],
  displayCurrency: string,
  now?: Date,
): ContributionStats {
  const byMonth = new Map<string, Decimal>();
  const byDay = new Map<string, Decimal>();
  let totalContributed = D(0);
  let totalWithdrawn = D(0);
  for (const s of stats) {
    totalContributed = totalContributed.add(s.totalContributed);
    totalWithdrawn = totalWithdrawn.add(s.totalWithdrawn);
    for (const pt of s.series) {
      byMonth.set(pt.month, (byMonth.get(pt.month) ?? D(0)).add(pt.contributed));
    }
    for (const pt of s.dailySeries) {
      byDay.set(pt.date, (byDay.get(pt.date) ?? D(0)).add(pt.contributed));
    }
  }
  const series = [...byMonth.keys()]
    .sort()
    .map((month) => ({ month, contributed: byMonth.get(month)!.toString() }))
    .filter((pt) => !D(pt.contributed).isZero());
  const dailySeries = [...byDay.keys()]
    .sort()
    .map((date) => ({ date, contributed: byDay.get(date)!.toString() }))
    .filter((pt) => !D(pt.contributed).isZero());
  const netContributed = totalContributed.sub(totalWithdrawn);
  const monthsActive = series.length;
  // Anchor on the earliest month visible in the merged series (note: each portfolio's
  // series is already filtered to non-zero-net months, so the anchor is approximate —
  // an idle first month can shift it forward slightly, which is acceptable).
  const effectiveNow = now ?? new Date();
  const firstKey = [...byMonth.keys()].sort()[0];
  const monthsElapsed = firstKey ? elapsedMonths(firstKey, effectiveNow) : 1;
  const monthlyAverage = firstKey ? netContributed.div(monthsElapsed).toString() : "0";
  return {
    displayCurrency,
    totalContributed: totalContributed.toString(),
    totalWithdrawn: totalWithdrawn.toString(),
    netContributed: netContributed.toString(),
    monthsElapsed,
    monthsActive,
    monthlyAverage,
    series,
    dailySeries,
  };
}

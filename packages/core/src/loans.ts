import { compareLedgerOrder } from "./date-utils.js";
import { Decimal } from "decimal.js";
import { D, ZERO } from "./decimal.js";
import { isAcquisitionType } from "./categorization.js";
import { applyShareCorporateAction } from "./holdings.js";
import { convert, type FxRateFn } from "./networth.js";
import { DEFAULT_POSITION_DUST } from "./sanity-gates.js";
import type { CoreTransaction, CorporateAction } from "./types.js";

/**
 * Outstanding principal per loan, derived from the financing legs:
 * `Σ loan_drawdown.price − Σ loan_repayment.price`. Never stored — the balance
 * is always re-derived so it cannot drift from the transactions.
 */
export function loanBalances(transactions: CoreTransaction[]): Record<string, string> {
  const totals = new Map<string, Decimal>();
  for (const tx of transactions) {
    if (tx.loanId == null) continue;
    if (tx.type === "loan_drawdown") {
      totals.set(tx.loanId, (totals.get(tx.loanId) ?? D(0)).add(tx.price));
    } else if (tx.type === "loan_repayment") {
      totals.set(tx.loanId, (totals.get(tx.loanId) ?? D(0)).sub(tx.price));
    }
  }
  const out: Record<string, string> = {};
  for (const [id, total] of totals) out[id] = total.toString();
  return out;
}

/** Outstanding loan principal per currency — the netting term for net worth. */
export function liabilityBalances(transactions: CoreTransaction[]): Record<string, string> {
  const totals = new Map<string, Decimal>();
  for (const tx of transactions) {
    if (tx.type === "loan_drawdown") {
      totals.set(tx.currency, (totals.get(tx.currency) ?? D(0)).add(tx.price));
    } else if (tx.type === "loan_repayment") {
      totals.set(tx.currency, (totals.get(tx.currency) ?? D(0)).sub(tx.price));
    }
  }
  const out: Record<string, string> = {};
  for (const [ccy, total] of totals) out[ccy] = total.toString();
  return out;
}

/** Total outstanding liabilities, FX-converted to the display currency. */
export function totalLiabilities(
  transactions: CoreTransaction[],
  displayCurrency: string,
  fx: FxRateFn,
): string {
  const f: FxRateFn = fx;
  let total = new Decimal(0);
  for (const [ccy, amount] of Object.entries(liabilityBalances(transactions))) {
    total = total.add(convert(amount, ccy, displayCurrency, f));
  }
  return total.toString();
}

/**
 * The financing cost one transaction carries, or null when it carries none: a loan's
 * admin/discount `fee` leg (its `price`; a discount is a negative fee) or the financing margin
 * booked in a `loan_repayment`'s `fees`. Shared by the total-paid cost basis
 * ({@link financingSplitByInstrument}) and the fees report (`fees.ts`).
 */
export function financingCost(
  tx: Pick<CoreTransaction, "loanId" | "type" | "price" | "fees">,
): Decimal | null {
  if (tx.loanId == null) return null;
  if (tx.type === "fee") return D(tx.price);
  if (tx.type === "loan_repayment") return D(tx.fees);
  return null;
}

/**
 * Lifetime financing cost per financed instrument, before allocation to shares. Derived purely
 * from the loan's legs: admin/discount `fee` legs (discount is a negative fee,
 * so it subtracts) plus the financing margin carried in each booked
 * `loan_repayment.fees`. Attributed to the instrument of the loan's buy leg.
 */
export function financingByInstrument(transactions: CoreTransaction[]): Record<string, string> {
  const loanInstrument = financedInstruments(transactions);
  const byLoan = new Map<string, Decimal>();
  for (const tx of transactions) {
    const cost = financingCost(tx);
    if (cost === null) continue;
    byLoan.set(tx.loanId!, (byLoan.get(tx.loanId!) ?? D(0)).add(cost));
  }

  const out: Record<string, Decimal> = {};
  for (const [loanId, amount] of byLoan) {
    const instrumentId = loanInstrument.get(loanId);
    if (!instrumentId) continue;
    out[instrumentId] = (out[instrumentId] ?? D(0)).add(amount);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.toString()]));
}

function financedInstruments(transactions: CoreTransaction[]): Map<string, string> {
  const loanInstrument = new Map<string, string>();
  for (const tx of transactions) {
    if (tx.loanId != null && tx.instrumentId != null) {
      loanInstrument.set(tx.loanId, tx.instrumentId);
    }
  }
  return loanInstrument;
}

interface FinancingSplit {
  open: Decimal;
  released: Decimal;
  /** Realized financing keyed by the share transaction whose trade episode bears it. */
  releasedByTradeEvent: Map<CoreTransaction, Decimal>;
}

type FinancingEvent =
  { at: Date; tx: CoreTransaction; cost: Decimal | null } | { at: Date; action: CorporateAction };

function financingEventOrder(event: FinancingEvent): number {
  if ("action" in event) return 2;
  return event.cost === null ? 0 : 1;
}

/**
 * Replay financing against the instrument's shares, including any synthetic merger
 * legs already in the ledger. Shares leaving carry out proportional financing.
 * Sales realize it, transfers remove it, and charges booked while flat are realized
 * immediately. At the same timestamp, share transactions run before financing
 * charges so a contract's booking order cannot strand its fee outside the buy.
 * All transactions at an action's ex-date still run before the action.
 */
export function financingSplitByInstrument(
  transactions: CoreTransaction[],
  corporateActions: CorporateAction[] = [],
  dust = D(DEFAULT_POSITION_DUST),
): Map<string, FinancingSplit> {
  const active = transactions.filter((tx) => tx.status !== "archived" && tx.status !== "draft");
  const loanInstrument = financedInstruments(active);
  const eventsByInstrument = new Map<string, FinancingEvent[]>(
    [...loanInstrument.values()].map((id) => [id, []]),
  );
  for (const tx of active) {
    const cost = financingCost(tx);
    const instrument = cost !== null ? loanInstrument.get(tx.loanId!) : tx.instrumentId;
    if (instrument) {
      eventsByInstrument.get(instrument)?.push({ at: tx.executedAt, tx, cost });
    }
  }
  for (const action of corporateActions) {
    eventsByInstrument.get(action.instrumentId)?.push({ at: action.exDate, action });
  }

  const result = new Map<string, FinancingSplit>();
  for (const [instrument, events] of eventsByInstrument) {
    events.sort(
      (a, b) =>
        a.at.getTime() - b.at.getTime() ||
        financingEventOrder(a) - financingEventOrder(b) ||
        ("tx" in a && "tx" in b ? compareLedgerOrder(a.tx, b.tx) : 0),
    );
    let quantity = ZERO;
    let open = ZERO;
    let released = ZERO;
    let beforeEntry = ZERO;
    let lastExit: CoreTransaction | undefined;
    const releasedByTradeEvent = new Map<CoreTransaction, Decimal>();
    const assignRelease = (tx: CoreTransaction, amount: Decimal) => {
      releasedByTradeEvent.set(tx, (releasedByTradeEvent.get(tx) ?? ZERO).add(amount));
    };

    for (const event of events) {
      if ("action" in event) {
        quantity = applyShareCorporateAction(quantity, event.action);
        continue;
      }

      const { tx, cost } = event;
      if (cost !== null) {
        if (quantity.gt(0)) {
          open = open.add(cost);
        } else {
          released = released.add(cost);
          // A charge while flat belongs to the episode that exited. If it predates
          // any holding, assign it to the first acquisition when that arrives.
          if (lastExit) assignRelease(lastExit, cost);
          else beforeEntry = beforeEntry.add(cost);
        }
      } else if (isAcquisitionType(tx.type) || tx.type === "bonus" || tx.type === "transfer_in") {
        quantity = quantity.add(tx.quantity);
        if (!beforeEntry.isZero() && quantity.gt(0)) {
          assignRelease(tx, beforeEntry);
          beforeEntry = ZERO;
        }
      } else if ((tx.type === "sell" || tx.type === "transfer_out") && quantity.gt(0)) {
        const removed = Decimal.min(tx.quantity, quantity);
        const remaining = quantity.sub(removed);
        const closed = remaining.lte(dust);
        const financing = closed ? open : open.mul(removed).div(quantity);
        open = open.sub(financing);
        quantity = closed ? ZERO : remaining;
        if (closed) lastExit = tx;
        if (tx.type === "sell") {
          released = released.add(financing);
          assignRelease(tx, financing);
        }
      }
    }
    result.set(instrument, { open, released, releasedByTradeEvent });
  }
  return result;
}

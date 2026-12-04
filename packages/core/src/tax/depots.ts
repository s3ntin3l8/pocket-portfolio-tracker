import { Decimal } from "decimal.js";
import { D, ZERO } from "../decimal.js";
import type { TradeLog } from "../trade-log.js";
import { allowanceUsageYTD } from "./compute.js";

/** One depot of a holder: its id, its Freistellungsauftrag allocation and its own trade log. */
export interface DepotAllowanceInput {
  portfolioId: string;
  /** `portfolios.taxAllowanceAnnual` in EUR; null when the depot has no allocation. */
  allocated: string | null;
  /** This depot's own trade log (not the holder's merged one), in the view's currency. */
  tradeLog: TradeLog;
}

/** How much of one depot's Freistellungsauftrag its own bookings have used (docs/tax.md). */
export interface DepotAllowanceUsage {
  portfolioId: string;
  /** The depot's allocation, EUR decimal string ("0.00" when unset). */
  allocated: string;
  /** min(what this depot's pots count, its allocation), EUR; null without an EUR rate. */
  used: string | null;
  /** What this depot's pots count beyond its allocation, EUR; above zero = over its
   *  allocation. null without an EUR rate. */
  taxableExcess: string | null;
}

export interface DepotAllowanceUsageInput {
  depots: DepotAllowanceInput[];
  tfRates: Record<string, string | number>;
  assetClasses?: Record<string, string>;
  year: number;
  /**
   * The holder's loss carry-forward in the trade log's currency. Applied only when `depots`
   * holds exactly one depot (the holder's only one): one certificate figure can't be netted
   * against each of several allocations. Ignored otherwise.
   */
  lossCarryForward?: { stock?: string; general?: string };
  /** EUR → trade-log currency, and back with the same rate; null when there is no EUR rate. */
  fx: { toLog: (eur: string) => string; toEur: (amount: string) => string } | null;
}

/**
 * Per-depot FSA usage, the bank's view: each depot nets only its own bookings against only
 * its own allocation. It is {@link allowanceUsageYTD} run per depot, so it shares every rule
 * (Teilfreistellung, one-way pot netting, Vorabpauschale accrual and credit) with the holder
 * figure. The two do not sum: the holder figure nets across depots against one cap
 * (docs/tax.md, "Per-depot FSA usage").
 */
export function depotAllowanceUsage(input: DepotAllowanceUsageInput): DepotAllowanceUsage[] {
  const soleDepot = input.depots.length === 1;
  return input.depots.map((depot) => {
    const allocatedEur = Decimal.max(ZERO, D(depot.allocated ?? "0"));
    const allocated = allocatedEur.toFixed(2);
    if (!input.fx) {
      return { portfolioId: depot.portfolioId, allocated, used: null, taxableExcess: null };
    }
    const { toLog, toEur } = input.fx;
    const usage = allowanceUsageYTD({
      tradeLog: depot.tradeLog,
      tfRates: input.tfRates,
      allowanceAnnual: toLog(allocatedEur.toString()),
      year: input.year,
      ...(input.assetClasses ? { assetClasses: input.assetClasses } : {}),
      ...(soleDepot && input.lossCarryForward ? { lossCarryForward: input.lossCarryForward } : {}),
    });
    const excessLog = D(usage.taxableExcess);
    const over = excessLog.gt(ZERO);
    // Over its allocation, the depot has used exactly its allocation: report the EUR figure
    // itself rather than a round trip through the rate.
    const used = over ? allocated : Decimal.min(allocatedEur, D(toEur(usage.usedYtd))).toFixed(2);
    return {
      portfolioId: depot.portfolioId,
      allocated,
      used,
      taxableExcess: over ? D(toEur(usage.taxableExcess)).toFixed(2) : "0.00",
    };
  });
}

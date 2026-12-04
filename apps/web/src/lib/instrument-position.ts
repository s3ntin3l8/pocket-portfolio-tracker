import Decimal from "decimal.js";
import type { LotView, NetWorthPortfolio, Portfolio } from "@portfolio/api-client";
import { depotCode, type DepotCode } from "@/lib/holdings-map/depot-code";
import { parseDecimal } from "@/lib/holdings-map/decimal";

/**
 * Pure view-model helpers for the instrument page's position and lots boxes. Everything here is
 * derived from what the API already sent (the scope's valuation and the holding's lots); nothing
 * is re-valued.
 */

/** One depot that holds the instrument: what the "Held in" row prints. */
export interface InstrumentDepot {
  portfolioId: string;
  name: string;
  accountHolder: string | null;
  country: string | null;
  /** The depot's code among ALL the user's portfolios, so it matches every other page. */
  code: DepotCode;
  /** The quantity this depot holds (decimal string), when the scope has a per-depot split. */
  quantity: string | null;
  /** The depot's trade (cost) currency for this instrument, when the split carries it. */
  costCurrency: string | null;
}

/**
 * True when the depots holding the instrument bought it in different currencies. The merged
 * all-portfolios row then adds their native cost bases and average costs as if they were one
 * currency, so those native figures (and a lots total built the same way) must not be shown;
 * the display-currency figures are converted per depot and stay correct.
 */
export function mixedCostCurrency(depots: readonly InstrumentDepot[]): boolean {
  return new Set(depots.map((d) => d.costCurrency).filter((c) => c !== null)).size > 1;
}

const isOpen = (quantity: string | null | undefined) => {
  const q = parseDecimal(quantity ?? null);
  return q !== null && !q.isZero();
};

/**
 * The depots of the scope that hold `instrumentId`. With a per-depot split (`/networth`'s
 * `byPortfolio`), every depot with an open position, in the API's order; without one (a single
 * portfolio's summary), the selected portfolio when the scope holds the instrument at all.
 * Depot codes read the FULL portfolio list, as the Holdings page does.
 */
export function instrumentDepots({
  instrumentId,
  held,
  byPortfolio,
  portfolios,
  selectedPortfolioId,
}: {
  instrumentId: string;
  /** Whether the scope's merged row has an open position. */
  held: boolean;
  byPortfolio: readonly NetWorthPortfolio[] | undefined;
  portfolios: readonly Portfolio[];
  selectedPortfolioId: string | null;
}): InstrumentDepot[] {
  if (!held) return [];
  const codeInput = portfolios.map((p) => ({
    id: p.id,
    accountHolderId: p.accountHolderId,
    country: p.country,
  }));
  const byId = new Map(portfolios.map((p) => [p.id, p]));

  if (byPortfolio && byPortfolio.length > 0) {
    return byPortfolio.flatMap((d) => {
      const row = d.holdings.find((h) => h.instrumentId === instrumentId);
      if (!row || !isOpen(row.quantity)) return [];
      return [
        {
          portfolioId: d.portfolioId,
          name: d.name,
          accountHolder: byId.get(d.portfolioId)?.accountHolder ?? null,
          country: d.country,
          code: depotCode(
            { id: d.portfolioId, accountHolderId: d.accountHolderId, country: d.country },
            codeInput,
          ),
          quantity: row.quantity,
          costCurrency: row.costCurrency,
        },
      ];
    });
  }

  const p = selectedPortfolioId ? byId.get(selectedPortfolioId) : undefined;
  if (!p) return [];
  return [
    {
      portfolioId: p.id,
      name: p.name,
      accountHolder: p.accountHolder ?? null,
      country: p.country,
      code: depotCode(p, codeInput),
      quantity: null,
      costCurrency: null,
    },
  ];
}

/**
 * The lots table's footer: total quantity, average unit cost and total cost of the lots, as
 * decimal strings (it crosses into a client component, so no `Decimal` objects).
 */
export interface LotsTotal {
  qty: string;
  avgUnitCost: string;
  cost: string;
}

/**
 * The lots' own totals, in exact decimals. Shown only when they agree with the position the box
 * sits beside: the lots are FIFO while the holding's cost basis follows the cost-basis setting
 * (an average-cost pool after a partial sale, fees in or out), so a total that differs from the
 * holding's quantity or cost basis would read as a second, contradicting cost basis. Null then,
 * or when a figure does not parse.
 */
export function lotsTotal(
  lots: readonly LotView[],
  holding: { quantity: string; costBasis: string },
): LotsTotal | null {
  if (lots.length < 2) return null;
  let qty = new Decimal(0);
  let cost = new Decimal(0);
  for (const lot of lots) {
    const q = parseDecimal(lot.qty);
    const c = parseDecimal(lot.cost);
    if (q === null || c === null) return null;
    qty = qty.plus(q);
    cost = cost.plus(c);
  }
  const heldQty = parseDecimal(holding.quantity);
  const heldCost = parseDecimal(holding.costBasis);
  if (heldQty === null || heldCost === null || qty.isZero()) return null;
  // Cent-level agreement: the lots are rounded per lot, the holding once.
  if (!qty.eq(heldQty) || cost.minus(heldCost).abs().gt("0.01")) return null;
  return { qty: qty.toString(), avgUnitCost: cost.div(qty).toString(), cost: cost.toString() };
}

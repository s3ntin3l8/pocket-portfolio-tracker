import type { NetWorth, Portfolio } from "@portfolio/api-client";
import type { CashDepotRow } from "@/components/savings/cash-on-hand-card";

/** What `loadNetWorth` answers on success, narrowed to what the cash card reads. */
type CashSource = Pick<
  NetWorth,
  "displayCurrency" | "cashDisplay" | "cashTracked" | "byPortfolio" | "fxMissingCurrencies"
>;

export interface SavingsCash {
  displayCurrency: string;
  rows: CashDepotRow[];
  /** Cash in these currencies has no FX rate and is left out of `rows`. */
  fxMissingCurrencies: string[];
}

/**
 * The cash card's rows, one per depot and currency, in the display currency. A multi-depot scope
 * reads `/networth`'s `byPortfolio[].cashDisplay`. A one-depot scope is a portfolio summary
 * without `byPortfolio`, so its single row comes from the summary's own `cashDisplay` and the
 * selected depot (`scopePortfolios`), the same fallback the holdings map uses. Null when neither
 * the split nor a depot to attach the cash to is known.
 */
export function savingsCashOf(
  netWorth: CashSource,
  scopePortfolios: Portfolio[] | undefined,
): SavingsCash | null {
  const fxMissingCurrencies = netWorth.fxMissingCurrencies ?? [];
  if (netWorth.byPortfolio) {
    return {
      displayCurrency: netWorth.displayCurrency,
      fxMissingCurrencies,
      rows: netWorth.byPortfolio.flatMap((p) =>
        Object.entries(p.cashDisplay).map(([currency, amount]) => ({
          depotId: p.portfolioId,
          name: p.name,
          currency,
          amount,
          cashCounted: p.cashCounted,
        })),
      ),
    };
  }
  const only = scopePortfolios?.length === 1 ? scopePortfolios[0]! : null;
  if (!only) return null;
  return {
    displayCurrency: netWorth.displayCurrency,
    fxMissingCurrencies,
    rows: netWorth.cashTracked
      ? Object.entries(netWorth.cashDisplay).map(([currency, amount]) => ({
          depotId: only.id,
          name: only.name,
          currency,
          amount,
          cashCounted: only.cashCounted,
        }))
      : [],
  };
}

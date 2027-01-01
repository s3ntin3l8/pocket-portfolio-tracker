import type { NetWorth, Portfolio } from "@portfolio/api-client";
import type { CashDepotRow } from "@/components/savings/cash-on-hand-card";

/** What `loadNetWorth` answers on success, narrowed to what the cash card reads. */
type CashSource = Pick<
  NetWorth,
  | "displayCurrency"
  | "cash"
  | "cashDisplay"
  | "cashTracked"
  | "byPortfolio"
  | "idleCash"
  | "idleCashDisplay"
>;

export interface SavingsCash {
  displayCurrency: string;
  rows: CashDepotRow[];
  /** Cash in these currencies has no FX rate and is left out of `rows`. */
  fxMissingCurrencies: string[];
}

/** Currencies holding a positive native idle balance that its display map lacks (no FX rate). */
function idleFxMissing(
  idleCash: Record<string, string> | undefined,
  idleCashDisplay: Record<string, string> | undefined,
): string[] {
  return Object.entries(idleCash ?? {})
    .filter(([currency, amount]) => Number(amount) > 0 && !(currency in (idleCashDisplay ?? {})))
    .map(([currency]) => currency);
}

/**
 * The cash card's rows, one per depot and currency, in the display currency. A multi-depot scope
 * reads `/networth`'s `byPortfolio[].cashDisplay` (inside the boundary) and
 * `byPortfolio[].idleCashDisplay` (outside it, `cashCounted: false`). A one-depot scope is a
 * portfolio summary without `byPortfolio`, so its rows come from the summary's own `cashDisplay`
 * and `idleCashDisplay` and the selected depot (`scopePortfolios`), the same fallback the
 * holdings map uses. Null when neither the split nor a depot to attach the cash to is known.
 * Each row carries its depot's stored `cashInterestRatePct`, looked up in `allPortfolios` for
 * the multi-depot split.
 */
export function savingsCashOf(
  netWorth: CashSource,
  scopePortfolios: Portfolio[] | undefined,
  allPortfolios: Portfolio[] | undefined = scopePortfolios,
): SavingsCash | null {
  // `netWorth.fxMissingCurrencies` also names holding, income and liability currencies; only a
  // currency holding a positive native cash balance that its display map lacks is cash left out.
  const cashDisplay = netWorth.cashDisplay ?? {};
  const fxMissingCurrencies = [
    ...Object.entries(netWorth.cash ?? {})
      .filter(([currency, amount]) => Number(amount) > 0 && !(currency in cashDisplay))
      .map(([currency]) => currency),
    ...idleFxMissing(netWorth.idleCash, netWorth.idleCashDisplay),
    ...(netWorth.byPortfolio ?? []).flatMap((p) => idleFxMissing(p.idleCash, p.idleCashDisplay)),
  ];
  // Each currency is named once even when the native balance appears in more than one map.
  const fxMissing = [...new Set(fxMissingCurrencies)];
  if (netWorth.byPortfolio) {
    const rates = new Map(allPortfolios?.map((p) => [p.id, p.cashInterestRatePct]));
    return {
      displayCurrency: netWorth.displayCurrency,
      fxMissingCurrencies: fxMissing,
      rows: netWorth.byPortfolio.flatMap((p) => [
        ...Object.entries(p.cashDisplay ?? {}).map(([currency, amount]) => ({
          depotId: p.portfolioId,
          name: p.name,
          currency,
          amount,
          cashCounted: p.cashCounted,
          ratePct: rates.get(p.portfolioId) ?? null,
        })),
        ...Object.entries(p.idleCashDisplay ?? {}).map(([currency, amount]) => ({
          depotId: p.portfolioId,
          name: p.name,
          currency,
          amount,
          cashCounted: false,
          ratePct: rates.get(p.portfolioId) ?? null,
        })),
      ]),
    };
  }
  const only = scopePortfolios?.length === 1 ? scopePortfolios[0]! : null;
  if (!only) return null;
  return {
    displayCurrency: netWorth.displayCurrency,
    fxMissingCurrencies: fxMissing,
    rows: [
      ...(netWorth.cashTracked
        ? Object.entries(cashDisplay).map(([currency, amount]) => ({
            depotId: only.id,
            name: only.name,
            currency,
            amount,
            cashCounted: only.cashCounted,
            ratePct: only.cashInterestRatePct ?? null,
          }))
        : []),
      ...Object.entries(netWorth.idleCashDisplay ?? {}).map(([currency, amount]) => ({
        depotId: only.id,
        name: only.name,
        currency,
        amount,
        cashCounted: false,
        ratePct: only.cashInterestRatePct ?? null,
      })),
    ],
  };
}

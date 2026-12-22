import type { HoldingValuation } from "@portfolio/api-client";
import type { DepotGroup } from "@/lib/holdings-bento";

/** Column order of the holdings CSV; every row builder below emits exactly this many fields. */
export const HOLDINGS_EXPORT_HEADERS = [
  "Depot",
  "Symbol",
  "Name",
  "AssetClass",
  "Quantity",
  "Unit",
  "AvgCost",
  "AvgCostCurrency",
  "Price",
  "PriceCurrency",
  "MarketValue",
  "UnrealizedPnL",
  "Currency",
] as const;

/**
 * Per-unit AvgCost is in the cost currency (AvgCostCurrency), Price in the quote currency
 * (PriceCurrency); position value/P&L are in the display currency (the trailing Currency).
 */
export function holdingExportRow(
  h: Pick<
    HoldingValuation,
    | "instrument"
    | "quantity"
    | "avgCost"
    | "costCurrency"
    | "costCurrencyMixed"
    | "currency"
    | "price"
    | "marketValueDisplay"
    | "unrealizedPnLDisplay"
  >,
  currency: string,
  depot = "",
): (string | number)[] {
  return [
    depot,
    h.instrument?.symbol ?? "",
    h.instrument?.name ?? "",
    h.instrument?.assetClass ?? "",
    Number(h.quantity),
    h.instrument?.unit ?? "",
    // Mixed cost currencies across depots: the native avg cost is not one amount (#1302).
    h.costCurrencyMixed ? "" : h.avgCost,
    h.costCurrencyMixed ? "" : (h.costCurrency ?? h.currency ?? currency),
    h.price ?? "",
    h.currency ?? currency,
    h.marketValueDisplay ?? "",
    h.unrealizedPnLDisplay ?? "",
    currency,
  ];
}

/**
 * Cash row: Quantity is the native balance (an amount, not a share count), PriceCurrency names
 * its currency, MarketValue/Currency are in the display currency (empty without an FX rate, as
 * for an fxMissing holding — the native amount there would carry the wrong currency).
 */
export function cashExportRow(
  label: string,
  ccy: string,
  balance: string,
  displayValue: string | undefined,
  currency: string,
  depot = "",
): (string | number)[] {
  return [
    depot,
    "Cash",
    label,
    "cash",
    balance,
    "",
    "",
    "",
    "",
    ccy,
    displayValue ?? "",
    "",
    currency,
  ];
}

/**
 * The CSV of exactly the rows the Holdings positions list shows: one row per position per depot
 * (a position held in two depots is two rows, told apart by the Depot column), each depot's cash,
 * then the scope's cash without an FX rate (no depot carries it, as it has no display value).
 *
 * A depot's cash arrives in the display currency only. Its native balance (Quantity) is printed
 * when it is unambiguous: the balance is already in the display currency, or one depot alone
 * holds that currency, so the scope's native total is that depot's. Otherwise it stays empty
 * rather than guessed.
 */
export function positionsExportRows({
  depots,
  cash,
  cashDisplay,
  currency,
  cashLabel,
}: {
  depots: readonly DepotGroup[];
  /** The scope's native cash per currency. */
  cash: Record<string, string>;
  /** The scope's cash in the display currency; a currency without an FX rate is absent. */
  cashDisplay: Record<string, string>;
  currency: string;
  cashLabel: string;
}): (string | number)[][] {
  const holdersOf = (ccy: string) =>
    depots.filter((d) => d.rows.some((r) => r.kind === "cash" && r.currency === ccy)).length;
  const rows: (string | number)[][] = [];
  for (const d of depots) {
    const name = d.name ?? "";
    for (const r of d.rows) {
      if (r.kind === "holding") {
        rows.push(holdingExportRow(r.holding, currency, name));
        continue;
      }
      const native =
        r.currency === currency
          ? r.value
          : holdersOf(r.currency) === 1
            ? (cash[r.currency] ?? "")
            : "";
      rows.push(cashExportRow(cashLabel, r.currency, native, r.value, currency, name));
    }
  }
  for (const [ccy, balance] of Object.entries(cash)) {
    if (Number(balance) === 0 || cashDisplay[ccy] !== undefined || ccy === currency) continue;
    rows.push(cashExportRow(cashLabel, ccy, balance, undefined, currency));
  }
  return rows;
}

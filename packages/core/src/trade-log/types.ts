import type { Decimal } from "decimal.js";
import type { CoreTransaction, CorporateAction } from "../types.js";
import type { CashFlowPoint } from "../xirr.js";
import type { CostBasisMode } from "../valuation.js";
import type { FxRateFn } from "../networth.js";

export type TradeMethod = "average" | "fifo";

/** A matched disposal slice — FIFO: one consumed lot; average: the whole sell at episode-entry. */
export interface TradeLeg {
  /** Acquisition date of the matched lot (FIFO) or the episode entry (average). */
  acqDate: string; // YYYY-MM-DD
  sellDate: string; // YYYY-MM-DD
  quantity: string;
  cost: string; // display currency
  proceeds: string; // display currency, fee-net — performance only
  /** Statutory sale value for this slice: consumed quantity × price, fees excluded.
   *  Same currency as `proceeds`. Optional — omitted on fixtures predating this field;
   *  computeTrades always sets it. The Indonesian 0.1% uses this, not `proceeds`. */
  grossProceeds?: string;
  /** Recorded withholding on this slice (`transactions.tax`), scaled to the quantity
   *  actually sold and to this slice. Same currency as `proceeds`. Omitted when none
   *  was recorded (a missing or zero tax is not an exemption). */
  recordedSalesTax?: string;
  /** `grossProceeds` before FX, in `nativeCurrency`. The Indonesian report converts
   *  this at the sale date. Performance keeps using `grossProceeds`. */
  nativeGrossProceeds?: string;
  /** `cleanCost` before FX, in `nativeCurrency`. */
  nativeCleanCost?: string;
  /** `recordedSalesTax` before FX, in `nativeCurrency`. */
  nativeRecordedSalesTax?: string;
  /** Currency of the `native*` amounts (the sell's currency). */
  nativeCurrency?: string;
  /** Acquisition cost of this slice excluding fees (quantity × buy price). Same
   *  currency as `cost`, which includes fees. Optional on older fixtures. */
  cleanCost?: string;
  gain: string; // display currency
  holdingDays: number;
  longTerm: boolean;
  taxYear: number;
  /** Vorabpauschale drawdown for this slice (§18(3) InvStG disposal credit against
   * double-taxation), display currency, gross (tax.ts applies Teilfreistellung). Optional
   * — omitted on hand-written fixtures predating this field; computeTrades always sets it
   * (defaulting to "0" when no accrual pool exists for the instrument). */
  vorabCredit?: string;
}

export interface Trade {
  /** Portfolio this trade belongs to. Omitted on hand-written fixtures predating this
   *  field; computeTrades sets it when `portfolioId` is given, the API always sets it,
   *  and mergeTradeLogs falls back to it — the Realized P&L report and
   *  `harvestSuggestions` both read it. */
  portfolioId?: string;
  instrumentId: string;
  /** Instrument currency — the unit for avgEntryPrice / avgExitPrice. */
  currency: string;
  status: "open" | "closed";
  entryDate: string; // YYYY-MM-DD
  exitDate: string | null; // YYYY-MM-DD, null while open
  holdingDays: number;
  /** Capital-weighted average holding period. Equals `holdingDays` for a single
   * lump-sum buy; shorter than `holdingDays` for savings plans because capital
   * deployed later was invested for less time. Used to reconcile annualized (XIRR)
   * with total return — `totalReturnPct / (avgHoldingDays / 365) ≈ annualizedPct`. */
  avgHoldingDays: number;
  longTerm: boolean;
  /** Open: current units held. Closed: total units acquired over the episode. */
  quantity: string;
  avgEntryPrice: string; // instrument currency, fees excluded
  avgExitPrice: string | null; // instrument currency, fees excluded
  invested: string; // display currency (cost deployed, fees + financing incl.)
  realizedPnL: string; // display currency, method-aware
  unrealizedPnL: string; // display currency (open portion; "0" when closed/unpriced)
  /** True on an open trade when no usable market price was available, so the open
   *  portion fell back to cost basis (`unrealizedPnL` is "0", same source as
   *  `HoldingValuation.valuedAtCost`). Optional — omitted on older fixtures;
   *  `computeTrades` always sets it (`false` when closed or priced). */
  valuedAtCost?: boolean;
  dividends: string; // display currency (instrument income within the holding window)
  totalReturn: string; // realized + unrealized + dividends, display currency
  totalReturnPct: number | null;
  annualizedPct: number | null; // XIRR over the episode's flows + terminal value
  legs: TradeLeg[];
  /** Vorabpauschale accrued during this episode's holding window, gross, bucketed by its
   * deemed-inflow year (display currency; no +1 shift — the source event's own executedAt
   * already reflects the deemed-inflow date, per §18(3) InvStG). tax.ts tf-adjusts and nets
   * this per-instrument (see allowanceUsageYTD). Optional — omitted on hand-written
   * fixtures predating this field; computeTrades always sets it (possibly `[]`). */
  vorabByYear?: YearAmount[];
}

export interface YearAmount {
  year: number;
  amount: string; // display currency
  /** Set on `vorabByYear` entries built from estimated (not broker-booked) rows. */
  estimated?: boolean;
}

export interface YearTax {
  year: number;
  amount: string; // net income received, display currency
  tax: string; // withholding tax, display currency
}

/** Income (dividend/coupon/interest) attributed to one instrument in one year; display
 * currency, same net/withholding split as `YearTax`. Lets tax.ts apply the instrument's
 * Teilfreistellung to fund distributions (§20 InvStG) before pooling. */
export interface InstrumentYearTax extends YearTax {
  instrumentId: string;
}

/** Per-portfolio realized P&L summary in the trade log's display currency. */
export interface PortfolioRealized {
  portfolioId: string;
  amount: string; // display currency, sum of trades' realizedPnL
  closed: number;
  excluded: number; // trades dropped for a missing FX rate
}

/**
 * A trade left out of the trade log because its currency has no FX rate (audit B2). Every
 * amount is in the trade's own `currency`, never converted, and none of it is in any total
 * of the log — it exists so the report can list the trade instead of hiding it.
 */
export interface ExcludedTrade {
  /** Portfolio the trade belongs to; set when the log was built for one portfolio. */
  portfolioId?: string;
  instrumentId: string;
  /** The trade's own currency (the unit of `invested`, `realizedPnL` and `dividends`). */
  currency: string;
  status: "open" | "closed";
  entryDate: string; // YYYY-MM-DD
  exitDate: string | null; // YYYY-MM-DD, null while open
  invested: string; // own currency, fees + financing incl.
  realizedPnL: string; // own currency, method-aware
  dividends: string; // own currency
}

export interface TradeLog {
  displayCurrency: string;
  method: TradeMethod;
  trades: Trade[];
  totalRealized: string;
  totalDividends: string;
  totalReturn: string;
  /** Fraction of closed trades with a positive total return (incl. dividends); null if none closed. */
  winRate: number | null;
  realizedByYear: YearAmount[]; // method-aware (from leg tax years)
  dividendsByYear: YearTax[]; // all income incl. instrument-less interest
  /** The instrument-attributed part of `dividendsByYear`, split per instrument. Gross,
   * unadjusted — tax.ts applies Teilfreistellung per instrument; the remainder
   * (`dividendsByYear` minus this) is instrument-less interest, taxed in full. Optional:
   * omitted on hand-written fixtures; computeTrades/mergeTradeLogs always set it. */
  incomeByInstrumentYear?: InstrumentYearTax[];
  /** Broker-credited bonuses by year: bonus_cash (e.g. Kindergeld) and saveback buy
   * legs. Purely informational — NOT included in totalReturn or totalDividends.
   * Excludes roundup (user's own spare change). Note: first-class transfer_in
   * rows (added with the merger/transfer rewrite, migration 0044) are NOT here
   * because they already contribute capital via the contribution layer
   * (insideDays / outsideDays in packages/core/src/contributions.ts) — counting
   * them again here would double-count. */
  bonusesByYear: YearAmount[];
  /** Per-portfolio realized P&L totals, closed counts, and FX-excluded trade counts.
   *  Optional on hand-written fixtures; computeTrades (when portfolioId is given) and
   *  mergeTradeLogs always set it. */
  realizedByPortfolio?: PortfolioRealized[];
  /** Trades dropped for a missing FX rate, in their own currency and outside every total
   *  above. Set by the API's `buildTradeLog` and `mergeTradeLogs`; absent on
   *  `computeTrades`' own output and hand-written fixtures. */
  excludedForFx?: ExcludedTrade[];
}

export interface ComputeTradesInput {
  transactions: CoreTransaction[];
  corporateActions?: CorporateAction[];
  /** Latest price + currency keyed by instrument id (open-position valuation). */
  prices: Record<string, { price: string; currency: string }>;
  displayCurrency: string;
  fx: FxRateFn;
  method?: TradeMethod; // default "average"
  costBasisMode?: CostBasisMode; // default "purchase_price"
  now?: Date;
  /** Quantity dust tolerance for episode closure. Default 1e-6. */
  dustEpsilon?: string;
  /** Instrument metadata (specifically assetClass) keyed by instrument id. */
  instruments?: Map<string, { assetClass: string }> | Record<string, { assetClass: string }>;
  /** Portfolio id to stamp on every emitted Trade and into `realizedByPortfolio`. */
  portfolioId?: string;
  /** Number of trades in this portfolio dropped for a missing FX rate. */
  excludedCount?: number;
}

/** A FIFO lot: shares acquired together at a per-unit cost (fees included). */
export interface Lot {
  acqDate: Date;
  qty: Decimal;
  unitCost: Decimal;
  /** Price per unit, fees excluded. Splits scale it the same way as `unitCost`. */
  unitPrice: Decimal;
}

/** Mutable accumulators for the in-progress episode of one instrument. */
export interface Episode {
  entryDate: Date;
  acqQtyPrice: Decimal; // Σ qty×price (fees excluded) — for avgEntryPrice
  acqQty: Decimal; // Σ acquired qty (restated to current-share terms by splits)
  acqCost: Decimal; // Σ qty×price + fees — invested
  sellQtyPrice: Decimal; // Σ sellqty×price — for avgExitPrice
  soldQty: Decimal;
  realized: Decimal; // method-aware, instrument currency
  legs: TradeLeg[];
  flows: CashFlowPoint[]; // for XIRR, display currency
  vorabByYear: Map<number, Decimal>; // Vorabpauschale accrued this episode, display currency
  vorabEstimated: Set<number>; // years in `vorabByYear` that come from estimated rows
}

export type Event =
  { kind: "tx"; at: Date; tx: CoreTransaction } | { kind: "ca"; at: Date; ca: CorporateAction };

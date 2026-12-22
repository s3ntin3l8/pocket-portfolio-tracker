import type { InstrumentMeta } from "./types-portfolio.js";

export type TradeMethod = "average" | "fifo";

/** A matched disposal slice — FIFO: one consumed lot; average: the whole sell. */
export interface TradeLeg {
  acqDate: string; // YYYY-MM-DD
  sellDate: string; // YYYY-MM-DD
  quantity: string;
  cost: string; // display currency
  proceeds: string; // display currency
  gain: string; // display currency
  holdingDays: number;
  longTerm: boolean;
  taxYear: number;
}

/** A round-trip "trade" (position episode), money fields in display currency. */
export interface Trade {
  portfolioId: string;
  instrumentId: string;
  /** Instrument currency — the unit for avgEntryPrice / avgExitPrice. */
  currency: string;
  status: "open" | "closed";
  entryDate: string; // YYYY-MM-DD
  exitDate: string | null;
  holdingDays: number;
  /** Capital-weighted average holding period in days; equals holdingDays for a
   * lump-sum position, shorter for savings plans (gradual capital deployment). */
  avgHoldingDays: number;
  longTerm: boolean;
  quantity: string;
  avgEntryPrice: string; // instrument currency
  avgExitPrice: string | null; // instrument currency
  invested: string;
  realizedPnL: string;
  unrealizedPnL: string;
  /** True on an open trade when no usable market price was available, so its
   *  market value fell back to cost basis (`unrealizedPnL` is "0"). */
  valuedAtCost?: boolean;
  dividends: string;
  totalReturn: string;
  totalReturnPct: number | null;
  annualizedPct: number | null;
  legs: TradeLeg[];
  instrument: InstrumentMeta | null;
}

export interface YearAmount {
  year: number;
  amount: string;
}

export interface YearTax {
  year: number;
  amount: string;
  tax: string;
}

export interface PortfolioRealized {
  portfolioId: string;
  amount: string;
  closed: number;
  excluded: number;
}

/**
 * A trade left out of the log's totals because its currency has no FX rate. Every amount is
 * in the trade's own `currency`, never converted.
 */
export interface ExcludedTrade {
  portfolioId?: string;
  instrumentId: string;
  currency: string;
  status: "open" | "closed";
  entryDate: string; // YYYY-MM-DD
  exitDate: string | null;
  invested: string;
  realizedPnL: string;
  dividends: string;
  instrument: InstrumentMeta | null;
}

/** The trade log for a scope: round-trip trades + tax-by-year breakdowns. */
export interface TradeLog {
  /**
   * Currencies with no FX rate into the display currency (audit B2). Amounts in them are
   * excluded from this response's converted totals — never converted 1:1. Absent when
   * every rate resolved; the web shows `FxMissingBanner` when non-empty.
   */
  fxMissingCurrencies?: string[];
  displayCurrency: string;
  method: TradeMethod;
  trades: Trade[];
  totalRealized: string;
  totalDividends: string;
  totalReturn: string;
  /** Fraction of closed trades with a positive total return; null if none closed. */
  winRate: number | null;
  realizedByYear: YearAmount[];
  dividendsByYear: YearTax[];
  /** Broker-credited bonuses by year (bonus_cash, saveback, free transfer_in).
   * Purely informational — NOT included in totalReturn or totalDividends. */
  bonusesByYear: YearAmount[];
  realizedByPortfolio: PortfolioRealized[];
  /** Trades dropped for a missing FX rate, in their own currency, outside every total. */
  excludedForFx?: ExcludedTrade[];
}

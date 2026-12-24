import type { TradeLog, Trade } from "../trade-log.js";

export type { TradeLog, Trade };

export interface PotUsage {
  netGainLoss: string;
  carryForwardApplied: string;
  used: string;
}

export interface AllowanceUsage {
  year: number;
  allowanceAnnual: string;
  realizedGainsAdjusted: string;
  incomeYtd: string;
  vorabpauschaleAccrued: string;
  vorabpauschaleCredited: string;
  /** True when part of `vorabpauschaleAccrued` is an estimate (no broker-booked figure). */
  vorabpauschaleEstimated?: boolean;
  stockPot: PotUsage;
  generalPot: PotUsage;
  usedYtd: string;
  taxableExcess: string;
  /** §32d Abs. 5 credit actually applied against the tax on `taxableExcess`. */
  foreignTaxCredit: string;
  /** Tax on `taxableExcess` after `foreignTaxCredit`. */
  estimatedTax: string;
  remaining: string;
  taxRate: string;
  taxSavingAvailable: string;
  currency: string;
  forecastIncomeRestOfYear: string;
  projectedUsedFullYear: string;
  projectedRemaining: string;
  projectedTaxSavingAvailable: string;
}

export interface HarvestSuggestion {
  instrumentId: string;
  portfolioId?: string;
  unrealizedGross: string;
  tfRate: string;
  unrealizedAdjusted: string;
  harvestableGross: string;
  taxSaving: string;
}

export interface HarvestPlanStep {
  instrumentId: string;
  portfolioId?: string;
  grossTake: string;
  adjustedTake: string;
}

export interface HarvestSummary {
  positionsUsed: number;
  combinedHarvestableGross: string;
  combinedTaxSaving: string;
  plan: HarvestPlanStep[];
}

export interface AllowanceUsageInput {
  tradeLog: TradeLog;
  tfRates: Record<string, string | number>;
  allowanceAnnual: string;
  taxRate?: string;
  /** The holder's own settings behind `taxRate`: they say whether it is the church-tax rate,
   *  whose foreign credit reduces the KapESt. Needed only with a `foreignTaxCredit`. */
  rateSettings?: { capitalGainsTaxRate?: string | null; churchTax?: boolean | null };
  year?: number;
  forecastIncomeRestOfYear?: string;
  assetClasses?: Record<string, string>;
  lossCarryForward?: { stock?: string; general?: string };
  /**
   * Sum of per-row foreign withholding already capped at 25% of each row's taxable
   * gross. This function caps the year at the German tax on `taxableExcess`.
   * Omitted means no credit.
   */
  foreignTaxCredit?: string;
}

export interface HarvestSuggestionsInput extends AllowanceUsageInput {
  usage?: AllowanceUsage;
  /** Fallback depot id when `tradeLog.trades` don't carry `portfolioId` individually. */
  portfolioId?: string;
}

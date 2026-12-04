export type { Decimal } from "decimal.js";
export { D, ZERO } from "./decimal.js";
export { toDateKey, toMonthKey, daysBetweenKeys } from "./date-utils.js";
export * from "./types.js";
export {
  computeHoldings,
  marketValue,
  unrealizedPnL,
  buildShareTimelines,
  sharesHeldAt,
  applyShareCorporateAction,
  createHoldingsCursor,
  type HoldingsCursor,
  type ShareCheckpoint,
} from "./holdings.js";
export { cashFlow, cashBalances, incomeFlow, isCashAccountMovement } from "./cash.js";
export { xirr, type CashFlowPoint } from "./xirr.js";
export {
  periodXirr,
  periodStartFor,
  periodReturn,
  type ReturnPeriod,
  type PeriodAnchor,
  type PeriodReturn,
} from "./period-xirr.js";
export {
  netWorth,
  convert,
  tryConvert,
  fxAvailable,
  partitionConvertible,
  excludeMissingFx,
  FxRateMissingError,
  type FxRateFn,
  type PriceQuote,
  type NetWorthInput,
} from "./networth.js";
export {
  summarizePortfolio,
  aggregatePortfolios,
  netWorthInputs,
  type NetWorthInputs,
  type NetWorthInputsArgs,
  type PortfolioSummary,
  type HoldingValuation,
  type SummarizeInput,
  type CostBasisMode,
} from "./valuation.js";
export {
  gainSummary,
  aggregateBoundary,
  type GainSummary,
  type GainBoundary,
} from "./gain-summary.js";
export {
  loanBalances,
  liabilityBalances,
  totalLiabilities,
  financingByInstrument,
} from "./loans.js";
export {
  summarizeGoldPlan,
  type GoldPlanLoan,
  type GoldPlanScheduleRow,
  type GoldPlanSummary,
} from "./gold.js";
export { inferIntervalMonths, MIN_PAYMENTS_FOR_GROWTH, computeGrowthFactor } from "./growth.js";
export {
  projectCoupons,
  couponRateForDate,
  normalizeCouponSchedule,
  PERIODS_PER_YEAR,
  type BondPosition,
  type BondCouponRateSchedule,
  type BondRatePeriod,
  type ProjectedCoupon,
} from "./coupons.js";
export {
  projectDividends,
  projectNextYearDividends,
  blendAnnouncedDividends,
  dividendIntervalMonths,
  dividendRunRateSamples,
  type DividendRunRateSample,
  type ProjectedDividend,
} from "./dividends.js";
export {
  trailingIncomeByInstrument,
  trailingYield,
  aggregateIncome,
  type IncomeEntry,
  type IncomeStats,
  type YearIncome,
  type MonthIncome,
  type InstrumentIncome,
  type AssetClassIncome,
  type CurrencyIncome,
  type AggregateIncomeInput,
} from "./income.js";
export {
  detectSparplans,
  mergeSparplanStats,
  type SparplanInput,
  type SparplanStats,
  type DetectedPlan,
  type AmountLevel,
} from "./sparplan.js";
export {
  contributionStats,
  mergeContributionStats,
  boundaryFlowPoints,
  transferFlowPoints,
  type ContributionInput,
  type ContributionStats,
  type BoundaryFlowPoint,
  type FxAt,
} from "./contributions.js";
export {
  forecastSeries,
  forecastValue,
  type ForecastInput,
  type ForecastPoint,
} from "./forecast.js";
export {
  buildDailyValueFlows,
  chainIndex,
  chainAggregateIndex,
  aggregateValueFlows,
  neutralizeVPairs,
  twrFields,
  splitAdjustmentFactor,
  isDepotTransfer,
  transferValueFlow,
  type PriceSeriesKind,
  type DailyValueFlow,
  type IndexPoint,
  type BuildDailyValueFlowsInput,
} from "./twr.js";
export {
  periodPriceChange,
  yearToDateChange,
  type DatedPrice,
  type PeriodPriceChange,
  type PeriodPriceChangeInput,
} from "./period-change.js";
export {
  SINGLE_DAY_MAX_PCT,
  V_PAIR_TOLERANCE,
  PERIOD_GAIN_MAX_PCT,
  PERIOD_LOSS_MAX_PCT,
  MAX_PRICE_CARRY_FORWARD_DAYS,
  FX_MAX_CARRY_FORWARD_DAYS,
  DEAD_FEED_MISS_THRESHOLD,
  XIRR_MAX_RATE,
  SPECIAL_DIVIDEND_RATIO,
} from "./sanity-gates.js";
export {
  computeTrades,
  mergeTradeLogs,
  type TradeMethod,
  type Trade,
  type TradeLeg,
  type TradeLog,
  type YearAmount,
  type YearTax,
  type InstrumentYearTax,
  type ComputeTradesInput,
} from "./trade-log.js";
export {
  allocationBreakdown,
  concentration,
  normalizeSector,
  marketToRegion,
  countryToRegion,
  REGION_NAMES,
  type AllocationInstrumentMeta,
  type AllocationSlice,
  type TopHolding,
  type ConcentrationInfo,
  type AllocationBreakdown,
} from "./allocation.js";
export {
  rebalancingDrift,
  rebalancingTrades,
  contributionSplit,
  type TargetWeight,
  type DriftRow,
  type TradeAction,
} from "./rebalancing.js";
export {
  allowanceUsageYTD,
  harvestSuggestions,
  harvestSummary,
  type AllowanceUsage,
  type HarvestSuggestion,
  type HarvestSummary,
  type HarvestPlanStep,
  type AllowanceUsageInput,
  type HarvestSuggestionsInput,
  effectiveCapitalGainsTaxRate,
  DEFAULT_CAPITAL_GAINS_TAX_RATE,
  DEFAULT_CHURCH_TAX_RATE,
  defaultPartialExemptionRate,
  BASISZINS_BY_YEAR,
  basiszinsFor,
  estimateVorabpauschale,
  vorabpauschalePerUnit,
  vorabZuflussDate,
  estimateVorabRows,
  type VorabEstimateInput,
} from "./tax.js";
export {
  indonesianFinalTax,
  mergeIndonesianFinalTax,
  classifyIdIncome,
  idIncomeTaxRate,
  idIncomeWithheldAtSource,
  idCashBalancesBefore,
  idCashBalancesAtPayments,
  idDepositBalanceIdr,
  idDepositInterestExempt,
  ID_INCOME_CATEGORIES,
  ID_SALES_TAX_RATE,
  ID_DOMESTIC_DIVIDEND_TAX_RATE,
  ID_BOND_INTEREST_TAX_RATE,
  ID_BOND_RATE_TABLE,
  idRateOn,
  isIndonesianInstrument,
  ID_CRYPTO_RATE_TABLE,
  idCryptoRate,
  idCryptoVenue,
  ID_GOLD_PPH22_RATE,
  ID_GOLD_PPH22_THRESHOLD_IDR,
  ID_GOLD_PPH22_FROM,
  idGoldPph22,
  ID_DEPOSIT_INTEREST_TAX_RATE,
  ID_FUND_DISTRIBUTION_TAX_RATE,
  ID_DEPOSIT_EXEMPT_BALANCE_IDR,
  type IndonesianFinalTax,
  type IndonesianFinalTaxInput,
  type IdDisposalInput,
  type IdDisposalTax,
  type IdCryptoDisposalInput,
  type IdCryptoDisposalTax,
  type IdCryptoVenue,
  type IdGoldDisposalInput,
  type IdGoldDisposalTax,
  type IdDisposalLot,
  type IdCashIncomeSource,
  type IdIncomeCategory,
  type IdIncomeCategoryTotal,
  type IdIncomeClassifyInput,
  type IdIncomeExemption,
  type IdIncomeInput,
  type IdIncomeTax,
  type IdIncomeTaxBasis,
  type IdYearInput,
  type IdYearTax,
} from "./tax-id.js";
export {
  detectAnomalies,
  type Anomaly,
  type AnomalyCode,
  type ReconciliationGap,
  GAP_THRESHOLD,
  DRIFT_THRESHOLD,
} from "./anomalies.js";
export { openLots, type LotView } from "./lots.js";
export {
  maxDrawdown,
  underwaterSeries,
  type DrawdownResult,
  type NetWorthPoint,
  type UnderwaterPoint,
} from "./drawdown.js";
export {
  dailyReturns,
  annualizedVolatility,
  sharpeRatio,
  sortinoRatio,
  periodsPerYear,
  type IndexPoint as VolIndexPoint,
} from "./volatility.js";
export { streakAnalysis, type StreakResult, type Streak } from "./streaks.js";
export {
  computeYearlyReturns,
  calendarYearReturn,
  type ComputeYearlyReturnsInput,
  type YearlyReturnRow,
  type YearlyReturnBenchmarkInput,
  type YearlyReturnBenchmarkOutput,
  type YearlyPortfolioFlow,
} from "./yearly-returns.js";
export {
  ACQUISITION_TYPES,
  DISPOSAL_TYPES,
  INCOME_TYPES,
  TAXED_INCOME_TYPES,
  SHARE_RECEIPT_TYPES,
  TRANSFER_TYPES,
  isTradeType,
  isAcquisitionType,
  isIncomeType,
  isShareReceiptType,
  isTransferType,
} from "./categorization.js";

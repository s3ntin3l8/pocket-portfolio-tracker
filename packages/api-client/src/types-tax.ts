// --- Loss carry-forward types --------------------------------------------

export interface LossCarryforwardEntry {
  pot: "stock" | "general";
  amount: string;
  /** The currency of `amount` (a German loss carry-forward is booked in EUR). */
  currency?: string;
}

export interface LossCarryforwardResponse {
  taxYear: number;
  entries: LossCarryforwardEntry[];
}

// --- Tax optimization types -----------------------------------------------

/** One Verlusttopf's (loss pot's) netting result — see `AllowanceUsage.stockPot`/`generalPot`. */
export interface PotUsage {
  /** Tf-adjusted net gain/loss for this pot this year (decimal string, CAN be negative). */
  netGainLoss: string;
  /** Prior-year loss carry-forward subtracted from netGainLoss (decimal string, never negative). */
  carryForwardApplied: string;
  /** max(0, netGainLoss − carryForwardApplied) — this pot's own contribution to usedYtd. */
  used: string;
}

/** YTD usage of the annual Sparerpauschbetrag (§20 EStG). */
export interface AllowanceUsage {
  year: number;
  /** Annual allowance configured for this holder (decimal string). */
  allowanceAnnual: string;
  /**
   * Tf-adjusted realized gains/losses this year, summed across both pots (decimal string).
   * Symmetric — CAN be negative (a net loss year).
   */
  realizedGainsAdjusted: string;
  /** Dividend/interest/coupon income this year (decimal string, never negative). */
  incomeYtd: string;
  /** Tf-adjusted Vorabpauschale accrued this year (§18(3) InvStG), decimal string, never negative. */
  vorabpauschaleAccrued: string;
  /** Tf-adjusted Vorabpauschale disposal credit realized this year, decimal string, never negative. */
  vorabpauschaleCredited: string;
  /** True when part of `vorabpauschaleAccrued` is an estimate from year-start/end prices
   *  (no broker-booked figure for that fund and year). Absent otherwise. */
  vorabpauschaleEstimated?: boolean;
  /** Aktienverlusttopf — realized stock (assetClass="equity") gains/losses only. */
  stockPot: PotUsage;
  /** Allgemeiner Verlusttopf — fund/bond/derivative gains/losses, dividend/interest/coupon
   *  income, and the Vorabpauschale net. Gold/crypto are excluded from both pots. */
  generalPot: PotUsage;
  /** Total used = stockPot.used + generalPot.used, clamped to [0, allowanceAnnual]. */
  usedYtd: string;
  /**
   * max(0, (stockPot.used + generalPot.used) − allowanceAnnual) — the portion of this
   * year's gains/income that's actually taxable. Use this instead of re-deriving from
   * realizedGainsAdjusted/incomeYtd/usedYtd (no longer simply additive post-two-pot).
   */
  taxableExcess: string;
  /** §32d Abs. 5 credit applied against the tax on `taxableExcess`. Absent on older payloads. */
  foreignTaxCredit?: string;
  /** Tax on `taxableExcess` after `foreignTaxCredit`. Absent: `taxableExcess × taxRate`. */
  estimatedTax?: string;
  /** Remaining allowance (never negative), decimal string. */
  remaining: string;
  /** Effective KapSt rate (decimal string, e.g. "0.25"). */
  taxRate: string;
  /** Estimated tax saved if you use the remaining allowance, decimal string. */
  taxSavingAvailable: string;
  /** Currency of all monetary amounts. */
  currency: string;
  /** Gross projected income for the rest of the year (dividends + coupons), decimal string. "0.00" when not available. */
  forecastIncomeRestOfYear: string;
  /** Projected full-year used = clamp(realized + incomeYtd + forecastIncomeRestOfYear, 0, allowance), decimal string. */
  projectedUsedFullYear: string;
  /** Projected remaining = allowanceAnnual − projectedUsedFullYear (never negative), decimal string. */
  projectedRemaining: string;
  /** Estimated tax saved against the projected remaining = projectedRemaining × taxRate, decimal string. */
  projectedTaxSavingAvailable: string;
}

/** A single harvest suggestion: an open position that could be (partially) realized tax-free. */
export interface HarvestSuggestion {
  instrumentId: string;
  /** Depot (portfolio) this open position is held in. */
  portfolioId: string;
  /** Gross unrealized gain of the full open position (decimal string). */
  unrealizedGross: string;
  /** Teilfreistellung rate applied (decimal string, 0–1). */
  tfRate: string;
  /** Tf-adjusted unrealized gain = gross × (1 − tfRate), decimal string. */
  unrealizedAdjusted: string;
  /** How much gross gain you can realize tax-free given the remaining allowance. */
  harvestableGross: string;
  /** Estimated tax saved if you harvest exactly `harvestableGross`. */
  taxSaving: string;
  /** Instrument metadata (symbol, name, etc.) enriched by the API. */
  instrument: {
    symbol: string;
    name: string;
    assetClass: string;
    market: string;
  } | null;
}

/** Distribution context returned by tax endpoints — shows how the per-person cap
 *  is being used across a holder's depots. */
export interface TaxDistribution {
  /** Currency of the three amounts below — always "EUR": the cap and the per-depot FSA
   *  slices are legal euro amounts, compared with each other as such. (What is netted
   *  against the trade log, `allowanceUsage.allowanceAnnual`, is converted into its
   *  `currency` instead.) Optional only for responses that predate the field. */
  currency?: string;
  /** The holder's per-person Sparerpauschbetrag cap, decimal string: the holder's own setting, else the statutory
   *  single-assessment default of the tax year (€801 until 2022, €1,000 from 2023). */
  holderAllowanceCap: string;
  /** Sum of all per-depot FSA allocations for this holder, decimal string. */
  totalAllocated: string;
  /** How much of the cap is still unallocated (holderAllowanceCap − totalAllocated, ≥0), decimal string. */
  remainingToDistribute: string;
  /** True when the depots' total allocation exceeds the cap; year-end Anlage KAP will reconcile. */
  overAllocated: boolean;
  /**
   * Every depot of the holder with how much of its own FSA its own bookings have used this
   * year (the bank's view, docs/tax.md "Per-depot FSA usage"). Match rows by `portfolioId`;
   * the order means nothing. On GET /networth/tax the `used` figures do NOT sum to
   * `allowanceUsage.usedYtd` in general: the holder figure nets losses across depots against
   * one cap. On GET /portfolios/:id/tax, `allowanceUsage` is the depot's own usage (in
   * `currency`) and its own row here is the same figure in EUR. Optional only for responses
   * that predate the field.
   */
  depots?: TaxDistributionDepot[];
}

/** One depot's Freistellungsauftrag usage. All amounts are EUR decimal strings, like the rest
 *  of {@link TaxDistribution}. */
export interface TaxDistributionDepot {
  portfolioId: string;
  /** The depot's allocation for the tax year (its year row, else `Portfolio.taxAllowanceAnnual`;
   *  "0.00" when unset). */
  allocated: string;
  /** How much of it the depot's own gains, income and Vorabpauschale have used: at most
   *  `allocated`. null when there is no EUR rate (EUR is then in `fxMissingCurrencies`). */
  used: string | null;
  /** What the depot's own bookings count beyond its allocation, on which its bank withholds
   *  tax. Above zero means the depot is over its allocation. null without an EUR rate. */
  taxableExcess: string | null;
}

/** Response from GET /portfolios/:id/tax */
export interface PortfolioTaxSummary {
  year: number;
  /** Currencies with no FX rate in this request (audit B2) — e.g. "EUR" when the euro
   *  FSA slice could not be converted into `currency`. */
  fxMissingCurrencies?: string[];
  /** "DE" | "ID" — mirrors userPreferences.taxRegime, default "DE". Set on every response
   *  so the web tier can branch on it without a second round-trip. */
  regime?: "DE" | "ID";
  currency: string;
  /** German `Sparerpauschbetrag` summary (DE-only). Omitted under the ID regime. */
  allowanceUsage?: AllowanceUsage;
  harvestSuggestions: HarvestSuggestion[];
  /**
   * Whether this response applied the holder's seeded loss carry-forward. False for a
   * multi-depot holder — a per-person carry-forward can't be correctly attributed to just
   * one of several depots; see GET /networth/tax for the authoritative combined figure.
   * Always omitted under the ID regime (no carry-forward concept there).
   */
  carryForwardApplied?: boolean;
  /** Distribution context for the holder's full FSA allocation (used by the edit-portfolio modal).
   *  Omitted under the ID regime. */
  holderDistribution?: TaxDistribution;
  /** Teilfreistellung rate per instrumentId, the same map `allowanceUsage`/
   *  `harvestSuggestions` were computed with — lets the frontend Tf-adjust a per-disposal
   *  figure without re-deriving the asset-class-default rate (which could silently
   *  disagree whenever a manual per-instrument override is set on the backend).
   *  Omitted under the ID regime (no Teilfreistellung concept there). */
  tfRatesByInstrument?: Record<string, string>;
  /** Indonesian final-tax payload (ID-only). Omitted under the DE regime. Source of truth:
   *  computed server-side — the web tier does NOT recompute this. */
  indonesianFinalTax?: IndonesianFinalTax;
}

/** Canonical Indonesian final-tax payload shape, shared by {@link PortfolioTaxSummary}
 *  and {@link TaxSummaryHolder}. Exported from `@portfolio/api-client` so consumers can
 *  type `indonesianFinalTax` fields against a known shape. */
export interface IndonesianFinalTax {
  disposals: {
    symbol: string;
    when: string;
    /** Gross sale value (quantity × price, fees excluded). Not the fee-net figure used for gain. */
    proceeds: string;
    tax: string;
    /** "recorded" when every sell in the row carried a withholding, "estimated" when
     *  none did, "mixed" when the day combined both. */
    taxBasis?: "recorded" | "estimated" | "mixed";
    instrumentId?: string | null;
    quantity?: string;
    avgBuyPrice?: string;
    sellPrice?: string;
    lots?: IdDisposalLot[];
  }[];
  totalProceeds: string;
  /** 0.1% of IDX share sales. Crypto is `totalCryptoTax`, not this. */
  totalSalesTax: string;
  /** Crypto sales in the selected year. Empty when the portfolio has no crypto venue. */
  cryptoDisposals: {
    symbol: string;
    instrumentId?: string | null;
    when: string;
    /** Gross sale value, quantity × price, fees excluded. */
    proceeds: string;
    venue: "domestic" | "foreign";
    /** Null only when a withholding was recorded on a date with no statutory rate. */
    rate: string | null;
    tax: string;
    taxBasis: "recorded" | "estimated" | "mixed" | null;
  }[];
  totalCryptoProceeds: string;
  /** Final crypto sales tax. Inside `estimatedTax` and `taxWithheldAtSource`. */
  totalCryptoTax: string;
  /** Gold-bar sales in the selected year. PPh 22, not a final tax. */
  goldDisposals: {
    symbol: string;
    instrumentId?: string | null;
    when: string;
    proceeds: string;
    /** `0.0025` when estimated, null when a recorded withholding was used. */
    rate: string | null;
    tax: string;
    taxBasis: "recorded" | "estimated";
  }[];
  /** Gross of `goldDisposals`. Not inside `estimatedTax`. */
  totalGoldProceeds: string;
  /** PPh 22 on those sales. Not inside `estimatedTax`, `taxWithheldAtSource` or `taxToSelfPay`. */
  totalGoldTax: string;
  /** The year's investment income, one row per (instrument, category). */
  income: IdIncomeRow[];
  /** The same income per category (only categories with income), in display order. */
  incomeByCategory: IdIncomeCategoryTotal[];
  /** Gross Indonesian investment income (foreign income excluded). */
  totalIncomeGross: string;
  /** Final tax on the Indonesian investment income. */
  totalIncomeTax: string;
  totalIncomeNet: string;
  /** Gross foreign-source income: taxed at the marginal rate, NOT in `estimatedTax`. */
  foreignIncomeGross: string;
  /** Foreign tax recorded as withheld on that income (creditable). */
  foreignTaxWithheld: string;
  /** Share sales tax + crypto sales tax + final tax on the Indonesian income. */
  estimatedTax: string;
  /** The part of `estimatedTax` the payer withholds (share sales, crypto sales, bond and bank interest). */
  taxWithheldAtSource: string;
  /** The part the investor pays (domestic dividends, unless reinvested ≥3 years). */
  taxToSelfPay: string;
  /** The self-paid tax, one row per payment with its due date, oldest first. */
  selfPay: IdSelfPayRow[];
  /** Dividends and coupons still expected this year, each with its final tax (current year
   *  only; from the Income forecast, so every row is an estimate). */
  expected?: IdExpectedPayment[];
  byYear: {
    year: number;
    realized: string;
    /** Gross Indonesian investment income. */
    income: string;
    /** Gross foreign-source income (not in `tax`). */
    foreignIncome: string;
    tax: string;
  }[];
}

/** One FIFO buy-lot consumed by an Indonesian-regime disposal (mirrors core's type). */
export interface IdDisposalLot {
  acqDate: string;
  quantity: string;
  buyPrice: string;
  sellPrice: string;
  proceeds: string;
  gain: string;
  holdingDays: number;
  longTerm: boolean;
}

/** How an income row is taxed under the Indonesian regime (see `classifyIdIncome`). */
export type IdIncomeCategory =
  | "domestic_dividend"
  | "bond_interest"
  | "bond_discount"
  | "deposit_interest"
  | "fund_distribution"
  | "foreign";

/** One row of {@link IndonesianFinalTax.income}. */
export interface IdIncomeRow {
  instrumentId?: string | null;
  /** The instrument's symbol; for cash income a readable English label ("Cash interest · EUR"). */
  symbol: string;
  /** Cash income only (no paying instrument): its type and the currency it was paid in. */
  cashSource?: {
    type: "dividend" | "coupon" | "interest";
    currency: string;
    /** The paying portfolio's id; cash rows are split per portfolio. Optional only for
     *  responses that predate the field. */
    portfolioId?: string | null;
  } | null;
  currency: string;
  category: IdIncomeCategory;
  /** The rate applied (decimal string, "0.10"): the category's final rate, "0" when
   *  `exemption` is set; null for foreign income. */
  rate: string | null;
  /** `"small_balance"`: Indonesian bank interest exempt because its portfolio's cash
   *  balance (all currencies, in IDR) was at most Rp7,500,000 just before the payment —
   *  one portfolio treated as one bank. `"negative_discount"`: a bond or sukuk sold
   *  below clean cost; shown, but it does not reduce coupons already booked.
   *  `"reinvested"`: a domestic dividend attested as reinvested in Indonesia for at
   *  least 3 tax years. Counts in the gross, adds no tax. null otherwise. */
  exemption: "small_balance" | "negative_discount" | "reinvested" | null;
  gross: string;
  /** Indonesian final tax; null for foreign income. */
  tax: string | null;
  net: string | null;
  /** True when the payer withholds the tax (bond interest, bond discount, bank interest). */
  withheldAtSource: boolean;
  /** Recorded withholding, the rate applied, or both across the grouped transactions. */
  taxBasis: "recorded" | "estimated" | "mixed" | null;
  /** Foreign income only: foreign tax recorded as withheld. */
  foreignTaxWithheld: string | null;
}

/** One row of {@link IndonesianFinalTax.selfPay}: the tax on one payment the investor pays
 *  themselves (a domestic dividend). */
export interface IdSelfPayRow {
  transactionId: string;
  instrumentId: string | null;
  symbol: string;
  currency: string;
  /** Payment date (YYYY-MM-DD). */
  paidOn: string;
  gross: string;
  tax: string;
  /** The 15th of the month after the payment (YYYY-MM-DD). */
  dueDate: string;
}

/** One row of {@link IndonesianFinalTax.expected}: a dividend or coupon still to come this
 *  year with the final tax it will carry. Always an estimate. */
export interface IdExpectedPayment {
  instrumentId: string;
  symbol: string;
  kind: "dividend" | "coupon";
  /** Expected payment date (YYYY-MM-DD); for a projected dividend the usual month. */
  date: string;
  currency: string;
  category: IdIncomeCategory;
  /** The category's final rate; "0" is "not taxed" (fund distribution); null for foreign income. */
  rate: string | null;
  gross: string;
  /** gross × rate; null for foreign income. */
  tax: string | null;
  /** True when the payer withholds it (bond coupons). */
  withheldAtSource: boolean;
  estimated: true;
}

/** One row of {@link IndonesianFinalTax.incomeByCategory}. */
export interface IdIncomeCategoryTotal {
  category: IdIncomeCategory;
  rate: string | null;
  gross: string;
  /** The part of `gross` that is exempt (rows with an `exemption`). */
  exemptGross: string;
  tax: string | null;
  withheldAtSource: boolean;
}

/** One holder's entry in the GET /networth/tax response. */
export interface TaxSummaryHolder {
  /** Currencies with no FX rate in this request (audit B2) — e.g. "EUR" when the euro
   *  allowance could not be converted into `currency` (it is then 0). Carried per entry
   *  because `/networth/tax` answers with an array. Absent on older responses. */
  fxMissingCurrencies?: string[];
  holder: {
    id: string;
    name: string;
    /** Per-person Sparerpauschbetrag cap (€1,000 / €2,000 jointly assessed). */
    taxAllowanceAnnual: string | null;
    capitalGainsTaxRate: string | null;
    churchTax: boolean | null;
    taxResidence: string | null;
  };
  year: number;
  currency: string;
  /**
   * German `Sparerpauschbetrag` summary (DE-only). Omitted under the ID regime.
   * Always present at the route level when called via GET /networth/tax because the
   * caller filters out holders with no FSA allocation — but optional at the type level
   * so the same shape can carry an ID payload.
   */
  allowanceUsage?: AllowanceUsage;
  harvestSuggestions: HarvestSuggestion[];
  /** Always true here — this route aggregates every depot for the holder. Omitted under ID. */
  carryForwardApplied?: boolean;
  /** Distribution summary across this holder's depots. Omitted under ID. */
  distribution?: TaxDistribution;
  /** See {@link PortfolioTaxSummary.tfRatesByInstrument}'s doc comment. Omitted under ID. */
  tfRatesByInstrument?: Record<string, string>;
  /** Indonesian final-tax breakdown (ID-only). Omitted under DE. */
  indonesianFinalTax?: IndonesianFinalTax;
}

/** Gains and losses of one pot's disposals: a sale (its FIFO legs summed) is either a gain
 *  or a loss. `losses` is a positive magnitude; `net = gains − losses`. Decimal strings. */
export interface TaxGainsLosses {
  gains: string;
  losses: string;
  net: string;
}

/** Foreign withholding totals (§32d Abs. 5 EStG), decimal strings. */
export interface ForeignTaxTotals {
  withheld: string;
  /** After the 25% cap per income row, before the year cap. */
  creditableBeforeCap: string;
  /** Applied against the German tax: `allowanceUsage.foreignTaxCredit`. */
  credited: string;
  /** `withheld − credited`. */
  notCreditable: string;
}

/**
 * The German figures for one holder's tax year (docs/tax.md "Year summary"). Every amount is a
 * decimal string in `currency` (the display currency, not necessarily EUR), rounded to the cent.
 */
export interface TaxYearSummary {
  year: number;
  currency: string;
  /** Honest limits: holder settings as of the tax year when `holderSettings` is `year`, otherwise
   *  as of today; Teilfreistellung rates and FX as of today. */
  basis: {
    holderSettings: "current" | "year";
    partialExemptionRates: "current";
    fxRate: "today";
  };
  disposals: {
    /** Aktien (shares). */
    stock: { gross: TaxGainsLosses; afterPartialExemption: TaxGainsLosses };
    /** Funds, bonds and everything else in the general pot. */
    general: { gross: TaxGainsLosses; afterPartialExemption: TaxGainsLosses };
  };
  /** Teilfreistellung as amounts: what was exempted, signed (a loss's exempt part is negative). */
  partialExemption: {
    total: string;
    byInstrument: {
      instrumentId: string;
      rate: string;
      disposals: string;
      income: string;
      vorabpauschale: string;
      total: string;
    }[];
  };
  /** Gross income by kind (net received + withholding); a fund's dividend is a distribution. */
  income: {
    dividends: string;
    distributions: string;
    interest: string;
    coupons: string;
    totalGross: string;
    totalAfterPartialExemption: string;
  };
  vorabpauschale: {
    /** Booked by the broker. */
    booked: string;
    /** Estimated from year-start and year-end prices (no broker figure). */
    estimated: string;
    /** Disposal credit for units sold. */
    credited: string;
    net: string;
    netAfterPartialExemption: string;
  };
  /** The pots `allowanceUsage` nets: `net` equals its `netGainLoss`. */
  pots: {
    stock: { net: string; carryForwardApplied: string; used: string };
    general: { net: string; carryForwardApplied: string; used: string };
  };
  /** Tax withheld in the year: itemised where a source document has it, else not itemised. */
  withheld: {
    kapitalertragsteuer: string;
    solidaritaetszuschlag: string;
    kirchensteuer: string;
    quellensteuer: string;
    notItemised: string;
    total: string;
    /** How many transactions withheld tax with / without a breakdown. */
    transactions: { itemised: number; notItemised: number };
    /** The transactions behind each kind; open them with the transaction list's `ids`. */
    transactionIds: Record<
      | "kapitalertragsteuer"
      | "solidaritaetszuschlag"
      | "kirchensteuer"
      | "quellensteuer"
      | "notItemised",
      string[]
    >;
  };
  foreignTax: ForeignTaxTotals & {
    /** Per source country (ISO alpha-2); `country: null` is the unknown bucket, last. Each
     *  lists the income transactions behind it. */
    byCountry: (ForeignTaxTotals & { country: string | null; transactionIds: string[] })[];
    /** Foreign tax the bank already credited during the year: not derivable from the data. */
    bankCredited: { status: "unavailable"; reason: "not_in_source_documents" };
  };
  /** `allowanceUsage.estimatedTax` split into its parts; null parts with a reason when the
   *  holder entered their own rate. */
  estimatedTax: {
    total: string;
    abgeltungsteuer: string | null;
    solidaritaetszuschlag: string | null;
    kirchensteuer: string | null;
    split: "statutory" | "church_tax" | null;
    splitUnavailable: "custom_rate" | null;
  };
  withheldVsEstimated: {
    germanTaxWithheld: string;
    estimatedTax: string;
    /** `estimatedTax − germanTaxWithheld`. */
    difference: string;
    /** True when unsplit withheld tax (no breakdown) is counted as German tax. */
    includesNotItemised: boolean;
  };
  /** The figures a filer needs, named by meaning (Anlage KAP mapping in docs/tax.md). */
  filing: {
    capitalIncome: string;
    stockGains: string;
    lossesExcludingStocks: string;
    stockLosses: string;
    allowanceUsed: string;
    kapitalertragsteuer: string;
    solidaritaetszuschlag: string;
    kirchensteuer: string;
    foreignTaxCreditable: string;
  };
}

/** A holder on the year summary: id and tax settings only (no name). */
export interface TaxYearSummaryHolder {
  id: string;
  taxAllowanceAnnual: string | null;
  capitalGainsTaxRate: string | null;
  churchTax: boolean | null;
  taxResidence: string | null;
}

/** One holder's entry in GET /networth/tax/summary. */
export type TaxYearSummaryEntry =
  | {
      regime: "DE";
      holder: TaxYearSummaryHolder;
      year: number;
      currency: string;
      /** Identical to GET /networth/tax's. */
      allowanceUsage: Pick<
        AllowanceUsage,
        | "usedYtd"
        | "remaining"
        | "allowanceAnnual"
        | "taxableExcess"
        | "foreignTaxCredit"
        | "estimatedTax"
        | "taxRate"
        | "currency"
      > &
        Partial<AllowanceUsage>;
      carryForwardApplied: boolean;
      distribution: TaxDistribution;
      summary: TaxYearSummary;
      fxMissingCurrencies: string[];
    }
  | {
      regime: "ID";
      holder: TaxYearSummaryHolder;
      year: number;
      currency: string;
      summary: null;
      summaryUnavailable: "regime_not_de";
      fxMissingCurrencies: string[];
    };

/** One holder's German tax settings for one year; null = falls back to the holder's current
 *  value, then (the cap only) to the statutory default of the year. */
export interface HolderTaxSettingsYear {
  taxYear: number;
  taxAllowanceAnnual: string | null;
  capitalGainsTaxRate: string | null;
  churchTax: boolean | null;
}

/** One depot's German FSA allocation for one tax year; null = no row for that year, so it
 *  falls back to the depot's `Portfolio.taxAllowanceAnnual` (today's value). */
export interface PortfolioTaxAllocationYear {
  taxYear: number;
  taxAllowanceAnnual: string | null;
}

// --- Year detail (docs/tax.md "Year detail") ------------------------------

export interface TaxYearDetailLot {
  acqDate: string;
  quantity: string;
  buyPrice: string;
  sellPrice: string;
  proceeds: string;
  gain: string;
  holdingDays: number;
  longTerm: boolean;
}

export interface TaxYearDetailDisposal {
  symbol: string;
  when: string;
  instrumentId: string;
  proceeds: string;
  gain: string;
  tfRate: string;
  gainAdjusted: string;
  quantity: string;
  cost: string;
  avgBuyPrice: string;
  sellPrice: string;
  lots: TaxYearDetailLot[];
}

export interface TaxYearDetailDividend {
  symbol: string;
  cashType?: "dividend" | "coupon" | "interest";
  portfolioId?: string;
  currency: string;
  gross: string;
  tax: string;
  net: string;
}

export interface TaxYearDetailTotal {
  currency: string;
  gross: string;
  tax: string;
  net: string;
}

/** `GET /portfolios/:id/tax/detail`. */
export interface PortfolioTaxYearDetail {
  currency: string;
  disposals: TaxYearDetailDisposal[];
  totalProceeds: string;
  totalGain: string;
  dividendRows: TaxYearDetailDividend[];
  dividendTotalsByCurrency: TaxYearDetailTotal[];
  fxMissingCurrencies: string[];
}

/** One entry of `GET /networth/tax/detail`. */
export interface NetworthTaxYearDetail extends PortfolioTaxYearDetail {
  /** Null on the Indonesian regime's all-portfolios entry. */
  holderId: string | null;
}

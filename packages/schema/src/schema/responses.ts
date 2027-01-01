import { z } from "zod";
import { taxComponentsSchema } from "./parse.js";

/**
 * Response schemas for the read endpoints the web leans on hardest: `/networth`,
 * `/portfolios/:id/summary` and the paginated transaction lists. They describe what the
 * routes actually serialize (not what the client interfaces claim), and are used twice:
 * by `@portfolio/api-client` to validate responses when `validateResponses` is on, and by
 * the API route tests to lock the contract.
 *
 * Objects are `looseObject`: rows spread raw Drizzle columns and the API may add fields
 * without breaking older clients — only the fields a consumer reads are pinned.
 */

/**
 * A decimal in the string form the API emits. Looser than the input-side
 * `decimalString`: Decimal.js prints values below 1e-7 / above 1e21 in exponent form
 * (`"1e-8"`), which is a valid money string on the way out.
 */
export const decimalOut = z.string().regex(/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i);

const decimalOutNullable = decimalOut.nullable();

export const instrumentMetaResponseSchema = z.looseObject({
  symbol: z.string(),
  name: z.string(),
  displayName: z.string().nullable(),
  assetClass: z.string(),
  unit: z.string(),
  market: z.string(),
  sector: z.string().nullable(),
  sectorWeights: z.record(z.string(), z.number()).nullable(),
  countryWeights: z.record(z.string(), z.number()).nullable(),
  country: z.string().nullable(),
  industry: z.string().nullable(),
});

export const allocationSliceResponseSchema = z.looseObject({
  key: z.string(),
  value: decimalOut,
  pct: z.number(),
});

export const allocationBreakdownResponseSchema = z.looseObject({
  byAssetClass: z.array(allocationSliceResponseSchema),
  byCurrency: z.array(allocationSliceResponseSchema),
  byRegion: z.array(allocationSliceResponseSchema),
  byCountry: z.array(allocationSliceResponseSchema),
  bySector: z.array(allocationSliceResponseSchema),
  byIndustry: z.array(allocationSliceResponseSchema),
  topHoldings: z.array(
    z.looseObject({
      instrumentId: z.string(),
      name: z.string().optional(),
      assetClass: z.string().optional(),
      value: decimalOut,
      pct: z.number(),
    }),
  ),
  concentration: z.looseObject({
    hhi: z.number(),
    top1Pct: z.number(),
    top5Pct: z.number(),
    label: z.enum(["diversified", "moderate", "concentrated"]),
  }),
});

export const driftRowResponseSchema = z.looseObject({
  key: z.string(),
  label: z.string().optional(),
  targetPct: z.number(),
  actualPct: z.number(),
  driftPct: z.number(),
  actualValue: decimalOut,
  status: z.enum(["over", "under", "on_target"]),
});

export const gainSummaryResponseSchema = z.looseObject({
  displayCurrency: z.string(),
  boundary: z.enum(["inside", "outside", "mixed"]),
  value: decimalOut,
  costOfOpen: decimalOut,
  netContributed: decimalOut,
  unrealized: decimalOut,
  realized: decimalOut,
  income: decimalOut,
});

export const holdingValuationResponseSchema = z.looseObject({
  instrumentId: z.string(),
  quantity: decimalOut,
  avgCost: decimalOut,
  costBasis: decimalOut,
  realizedPnL: decimalOut,
  costCurrency: z.string().nullable(),
  price: decimalOutNullable,
  currency: z.string().nullable(),
  marketValue: decimalOutNullable,
  unrealizedPnL: decimalOutNullable,
  marketValueDisplay: decimalOutNullable,
  costBasisDisplay: decimalOutNullable,
  unrealizedPnLDisplay: decimalOutNullable,
  valuedAtCost: z.boolean().optional(),
  valuedAtCostPartial: z.boolean().optional(),
  costCurrencyMixed: z.boolean().optional(),
  fxMissing: z.boolean().optional(),
  previousClose: decimalOutNullable,
  dayChange: decimalOutNullable,
  dayChangePct: decimalOutNullable,
  /**
   * The instrument's price change since the last close before 1 January, split adjusted, in its
   * own currency, as a percent (decimal string, "25" = +25%), like `dayChangePct`. Null when it
   * cannot be measured (docs/integrity.md › "Year-to-date price change").
   */
  ytdChangePct: decimalOutNullable,
  /**
   * The day (YYYY-MM-DD) of the market price the row is valued at; null when it has none.
   * Only `/portfolios/:id/summary` serializes it.
   */
  priceAsOf: z.string().nullable().optional(),
  instrument: instrumentMetaResponseSchema.nullable(),
  lots: z
    .array(
      z.looseObject({
        acqDate: z.string(),
        qty: decimalOut,
        unitCost: decimalOut,
        cost: decimalOut,
      }),
    )
    .optional(),
  sparkline: z.array(z.number()).optional(),
});

/** The valuation block `/networth` and `/portfolios/:id/summary` share. */
const valuationShape = {
  displayCurrency: z.string(),
  holdings: z.array(holdingValuationResponseSchema),
  cash: z.record(z.string(), decimalOut),
  cashTracked: z.boolean(),
  /** `cash` converted into `displayCurrency`; a currency with no FX rate is absent. */
  cashDisplay: z.record(z.string(), decimalOut),
  /**
   * Native cash outside the investment boundary (`cashCounted = false`) when a cash-account
   * movement exists; `{}` otherwise. Display-only, never part of net worth.
   */
  idleCash: z.record(z.string(), decimalOut).optional(),
  /** `idleCash` converted into `displayCurrency`; a currency with no FX rate is absent. */
  idleCashDisplay: z.record(z.string(), decimalOut).optional(),
  netWorth: decimalOut,
  totalCost: decimalOut,
  totalMarketValue: decimalOut,
  totalUnrealizedPnL: decimalOut,
  totalRealizedPnL: decimalOut,
  totalLiabilities: decimalOut,
  totalIncome: decimalOut,
  totalDayChange: decimalOut,
  exposureByCurrency: z.record(z.string(), decimalOut),
  /** Always present on these endpoints (empty when every FX rate resolved). */
  fxMissingCurrencies: z.array(z.string()),
  allocation: allocationBreakdownResponseSchema.optional(),
  drift: z.record(z.string(), z.array(driftRowResponseSchema)).optional(),
  gain: gainSummaryResponseSchema.optional(),
  /** One depot's last update (ISO; see `netWorthPortfolioResponseSchema`). Summary only. */
  lastUpdatedAt: z.string().nullable().optional(),
};

/** `GET /portfolios/:id/summary`. */
export const portfolioSummaryResponseSchema = z.looseObject(valuationShape);

/**
 * A holding row of one `byPortfolio` depot: the holding row without `instrument`, `sparkline`
 * (both per instrument, already on the merged `holdings`: a consumer joins on `instrumentId`)
 * and `valuedAtCostPartial` / `costCurrencyMixed` (merged rows only).
 */
export const depotHoldingResponseSchema = holdingValuationResponseSchema.omit({
  instrument: true,
  sparkline: true,
  valuedAtCostPartial: true,
  costCurrencyMixed: true,
});

/**
 * One depot of `GET /networth`'s `byPortfolio` (#1316): that portfolio's own valuation, in the
 * response's display currency, unmerged. Rows carry `valuedAtCost` / `fxMissing` as the
 * portfolio summary does; instrument meta and sparklines come from the merged `holdings`,
 * joined on `instrumentId`.
 */
export const netWorthPortfolioResponseSchema = z.looseObject({
  portfolioId: z.string(),
  name: z.string(),
  accountHolderId: z.string().nullable(),
  country: z.string().nullable(),
  cashCounted: z.boolean(),
  /**
   * The newest of the depot's latest confirmed, not future-dated transaction and its broker's
   * last sync (ISO); null with neither. Never the request time.
   */
  lastUpdatedAt: z.string().nullable(),
  netWorth: decimalOut,
  totalMarketValue: decimalOut,
  totalUnrealizedPnL: decimalOut,
  totalDayChange: decimalOut,
  /** That depot's cash in the display currency; a currency with no FX rate is absent. */
  cashDisplay: z.record(z.string(), decimalOut),
  /** Native idle cash outside this depot's boundary; `{}` unless `cashCounted` is false and tracked. */
  idleCash: z.record(z.string(), decimalOut),
  /** That depot's idle cash in the display currency; a currency with no FX rate is absent. */
  idleCashDisplay: z.record(z.string(), decimalOut),
  holdings: z.array(depotHoldingResponseSchema),
});

/** `GET /networth`. */
export const netWorthResponseSchema = z.looseObject({
  ...valuationShape,
  /** Every portfolio in scope, unmerged; `holdings` above is their merge. */
  byPortfolio: z.array(netWorthPortfolioResponseSchema),
  xirr: z.number().nullable(),
  periodXirr: z.number().nullable().optional(),
  periodPnL: decimalOutNullable.optional(),
  periodPnLPct: decimalOutNullable.optional(),
  period: z.string().optional(),
  portfolioCount: z.number(),
  asOf: z.string(),
});

export const sourceSummaryResponseSchema = z.looseObject({
  id: z.string(),
  sourceType: z.string(),
  externalId: z.string().nullable(),
  orderRef: z.string().nullable(),
  documentId: z.string().nullable(),
  taxComponents: taxComponentsSchema.nullable(),
  createdAt: z.string(),
  filename: z.string().nullable(),
  hasDocument: z.boolean(),
});

const transactionRowBase = {
  id: z.string(),
  portfolioId: z.string(),
  instrumentId: z.string().nullable(),
  type: z.string(),
  quantity: decimalOut,
  price: decimalOut,
  fees: decimalOut,
  tax: decimalOutNullable,
  fxRate: decimalOutNullable,
  perShare: decimalOutNullable.optional(),
  shares: decimalOutNullable.optional(),
  nativeCurrency: z.string().nullable().optional(),
  grossNative: decimalOutNullable.optional(),
  sharesEstimated: z.boolean().optional(),
  description: z.string().nullable(),
  tags: z.array(z.string()).nullable(),
  currency: z.string(),
  executedAt: z.string(),
  source: z.string(),
  kind: z.string().nullable(),
  status: z.enum(["normal", "archived", "cash_neutral", "draft"]),
  importId: z.string().nullable(),
  externalId: z.string().nullable(),
  loanId: z.string().nullable().optional(),
  installmentN: z.number().nullable().optional(),
  /** The cost kind the row carries (docs/fees.md, the fees report's own classifier); null when
   *  it carries none. */
  feeKind: z.enum(["order", "savingsPlan", "account", "financing", "other"]).nullable(),
  instrument: instrumentMetaResponseSchema.nullable(),
  needsReview: z.boolean().optional(),
  sources: z.array(sourceSummaryResponseSchema),
  displayRate: decimalOut.optional(),
  displayCurrency: z.string().optional(),
  fxMissing: z.boolean().optional(),
  /** Present on rows the assistant proposed (their import has parser `ai`). */
  viaAssistant: z.literal(true).optional(),
};

/** A row of `GET /portfolios/:id/transactions`. */
export const transactionRowResponseSchema = z.looseObject({
  ...transactionRowBase,
  hasDocument: z.boolean(),
  hasFullTaxDetail: z.boolean(),
});

/** A row of `GET /networth/transactions` — enriched differently from the per-portfolio list. */
export const networthTransactionRowResponseSchema = z.looseObject({
  ...transactionRowBase,
  hasSources: z.boolean(),
  fullTaxDetail: z.boolean(),
  documentRetained: z.boolean(),
  portfolioName: z.string(),
});

/** `GET /portfolios/:id/income-year`: bare income rows plus their `instrument` (the tax page
 *  labels rows by its symbol), without the list routes' sources/document enrichment. */
const { sources: _sources, ...incomeYearRowShape } = transactionRowBase;
export const incomeYearRowResponseSchema = z.looseObject(incomeYearRowShape);
export const incomeYearResponseSchema = z.array(incomeYearRowResponseSchema);

/** Activity header totals. `fxMissingCurrencies` is only present when non-empty. */
export const transactionSummaryResponseSchema = z.looseObject({
  totalInvested: decimalOut,
  totalProceeds: decimalOut,
  totalIncome: decimalOut,
  fxMissingCurrencies: z.array(z.string()).optional(),
});

function paginated<R extends z.ZodType>(row: R) {
  return z.looseObject({
    rows: z.array(row),
    total: z.number(),
    // Absent for an empty networth scope (`{ rows: [], total: 0 }`).
    summary: transactionSummaryResponseSchema.optional(),
    years: z.array(z.string()).optional(),
    /** Drafts matching the non-status filters (the "Drafts only" chip count). */
    draftCount: z.number().optional(),
    /** Per-month transaction counts (`"YYYY-MM"` -> count) for the filtered set. */
    monthCounts: z
      .record(z.string().regex(/^\d{4}-\d{2}$/), z.number().int().nonnegative())
      .optional(),
  });
}

/** `GET /portfolios/:id/transactions?page=…`. */
export const paginatedTransactionsResponseSchema = paginated(transactionRowResponseSchema);

/** `GET /networth/transactions?page=…`. */
export const paginatedNetworthTransactionsResponseSchema = paginated(
  networthTransactionRowResponseSchema,
);

const gainsLossesSchema = z.looseObject({ gains: decimalOut, losses: decimalOut, net: decimalOut });
const disposalsSchema = z.looseObject({
  gross: gainsLossesSchema,
  afterPartialExemption: gainsLossesSchema,
});
const foreignTaxTotalsShape = {
  withheld: decimalOut,
  creditableBeforeCap: decimalOut,
  credited: decimalOut,
  notCreditable: decimalOut,
};
const potSummarySchema = z.looseObject({
  net: decimalOut,
  carryForwardApplied: decimalOut,
  used: decimalOut,
});

/** The German figures for one holder's tax year (docs/tax.md "Year summary"). Amounts are in
 *  the entry's `currency`. */
export const taxYearSummarySchema = z.looseObject({
  year: z.number().int(),
  currency: z.string(),
  basis: z.looseObject({
    holderSettings: z.enum(["current", "year"]),
    partialExemptionRates: z.literal("current"),
    fxRate: z.literal("today"),
  }),
  disposals: z.looseObject({ stock: disposalsSchema, general: disposalsSchema }),
  partialExemption: z.looseObject({
    total: decimalOut,
    byInstrument: z.array(
      z.looseObject({
        instrumentId: z.string(),
        rate: decimalOut,
        disposals: decimalOut,
        income: decimalOut,
        vorabpauschale: decimalOut,
        total: decimalOut,
      }),
    ),
  }),
  income: z.looseObject({
    dividends: decimalOut,
    distributions: decimalOut,
    interest: decimalOut,
    coupons: decimalOut,
    totalGross: decimalOut,
    totalAfterPartialExemption: decimalOut,
  }),
  vorabpauschale: z.looseObject({
    booked: decimalOut,
    estimated: decimalOut,
    credited: decimalOut,
    net: decimalOut,
    netAfterPartialExemption: decimalOut,
  }),
  pots: z.looseObject({ stock: potSummarySchema, general: potSummarySchema }),
  withheld: z.looseObject({
    kapitalertragsteuer: decimalOut,
    solidaritaetszuschlag: decimalOut,
    kirchensteuer: decimalOut,
    quellensteuer: decimalOut,
    notItemised: decimalOut,
    total: decimalOut,
    transactions: z.looseObject({
      itemised: z.number().int().nonnegative(),
      notItemised: z.number().int().nonnegative(),
    }),
    /** The transactions behind each kind (docs/tax.md); open them with the list's `?ids=`. */
    transactionIds: z.looseObject({
      kapitalertragsteuer: z.array(z.string()),
      solidaritaetszuschlag: z.array(z.string()),
      kirchensteuer: z.array(z.string()),
      quellensteuer: z.array(z.string()),
      notItemised: z.array(z.string()),
    }),
  }),
  foreignTax: z.looseObject({
    ...foreignTaxTotalsShape,
    byCountry: z.array(
      z.looseObject({
        country: z.string().nullable(),
        ...foreignTaxTotalsShape,
        transactionIds: z.array(z.string()),
      }),
    ),
    /** Foreign tax the bank already credited: not derivable from the stored data. */
    bankCredited: z.looseObject({
      status: z.literal("unavailable"),
      reason: z.literal("not_in_source_documents"),
    }),
  }),
  estimatedTax: z.looseObject({
    total: decimalOut,
    abgeltungsteuer: decimalOutNullable,
    solidaritaetszuschlag: decimalOutNullable,
    kirchensteuer: decimalOutNullable,
    split: z.enum(["statutory", "church_tax"]).nullable(),
    splitUnavailable: z.literal("custom_rate").nullable(),
  }),
  withheldVsEstimated: z.looseObject({
    germanTaxWithheld: decimalOut,
    estimatedTax: decimalOut,
    difference: decimalOut,
    includesNotItemised: z.boolean(),
  }),
  filing: z.looseObject({
    capitalIncome: decimalOut,
    stockGains: decimalOut,
    lossesExcludingStocks: decimalOut,
    stockLosses: decimalOut,
    allowanceUsed: decimalOut,
    kapitalertragsteuer: decimalOut,
    solidaritaetszuschlag: decimalOut,
    kirchensteuer: decimalOut,
    foreignTaxCreditable: decimalOut,
  }),
});

const taxSummaryHolderSchema = z.looseObject({
  id: z.string(),
  taxAllowanceAnnual: z.string().nullable(),
  capitalGainsTaxRate: z.string().nullable(),
  churchTax: z.boolean().nullable(),
  taxResidence: z.string().nullable(),
});

/** One holder's entry in `GET /networth/tax/summary`: the German year summary next to the same
 *  `allowanceUsage` and `distribution` as `/networth/tax`, or, under the ID regime, no summary. */
export const taxYearSummaryEntrySchema = z.discriminatedUnion("regime", [
  z.looseObject({
    regime: z.literal("DE"),
    holder: taxSummaryHolderSchema,
    year: z.number().int(),
    currency: z.string(),
    allowanceUsage: z.looseObject({
      usedYtd: decimalOut,
      remaining: decimalOut,
      allowanceAnnual: decimalOut,
      taxableExcess: decimalOut,
      foreignTaxCredit: decimalOut,
      estimatedTax: decimalOut,
      taxRate: decimalOut,
      currency: z.string(),
    }),
    carryForwardApplied: z.boolean(),
    distribution: z.looseObject({
      currency: z.string(),
      holderAllowanceCap: decimalOut,
      totalAllocated: decimalOut,
      remainingToDistribute: decimalOut,
      overAllocated: z.boolean(),
      depots: z.array(
        z.looseObject({
          portfolioId: z.string(),
          allocated: decimalOut,
          used: decimalOutNullable,
          taxableExcess: decimalOutNullable,
        }),
      ),
    }),
    summary: taxYearSummarySchema,
    fxMissingCurrencies: z.array(z.string()),
  }),
  z.looseObject({
    regime: z.literal("ID"),
    holder: taxSummaryHolderSchema,
    year: z.number().int(),
    currency: z.string(),
    summary: z.null(),
    summaryUnavailable: z.literal("regime_not_de"),
    fxMissingCurrencies: z.array(z.string()),
  }),
]);

/** `GET /networth/tax/summary?year=&holderId=`. */
export const taxYearSummaryResponseSchema = z.array(taxYearSummaryEntrySchema);

const taxYearDetailShape = {
  currency: z.string(),
  disposals: z.array(
    z.looseObject({
      symbol: z.string(),
      when: z.string(),
      instrumentId: z.string(),
      proceeds: decimalOut,
      gain: decimalOut,
      tfRate: decimalOut,
      gainAdjusted: decimalOut,
      quantity: decimalOut,
      cost: decimalOut,
      avgBuyPrice: decimalOut,
      sellPrice: decimalOut,
      lots: z.array(
        z.looseObject({
          acqDate: z.string(),
          quantity: decimalOut,
          buyPrice: decimalOut,
          sellPrice: decimalOut,
          proceeds: decimalOut,
          gain: decimalOut,
          holdingDays: z.number().int(),
          longTerm: z.boolean(),
        }),
      ),
    }),
  ),
  totalProceeds: decimalOut,
  totalGain: decimalOut,
  dividendRows: z.array(
    z.looseObject({
      symbol: z.string(),
      cashType: z.enum(["dividend", "coupon", "interest"]).optional(),
      portfolioId: z.string().optional(),
      currency: z.string(),
      gross: decimalOut,
      tax: decimalOut,
      net: decimalOut,
    }),
  ),
  dividendTotalsByCurrency: z.array(
    z.looseObject({ currency: z.string(), gross: decimalOut, tax: decimalOut, net: decimalOut }),
  ),
  fxMissingCurrencies: z.array(z.string()),
};

/** `GET /portfolios/:portfolioId/tax/detail?year=` (docs/tax.md "Year detail"). */
export const taxYearDetailResponseSchema = z.looseObject(taxYearDetailShape);

/** `GET /networth/tax/detail?year=&holderId=`: one entry per holder; `holderId` is null on the
 *  Indonesian regime's all-portfolios entry. */
export const networthTaxDetailResponseSchema = z.array(
  z.looseObject({ holderId: z.string().nullable(), ...taxYearDetailShape }),
);

const feeTotalsShape = {
  order: decimalOut,
  savingsPlan: decimalOut,
  account: decimalOut,
  financing: decimalOut,
  other: decimalOut,
  total: decimalOut,
};
const tradedTotalsSchema = z.looseObject({
  buys: decimalOut,
  sells: decimalOut,
  total: decimalOut,
});

/** `GET /networth/fees` and `GET /portfolios/:id/fees` (docs/fees.md). Amounts in `currency`
 *  except `byCurrency`, which is in each transaction currency, unconverted. */
export const feesResponseSchema = z.looseObject({
  currency: z.string(),
  total: z.looseObject(feeTotalsShape),
  traded: tradedTotalsSchema,
  tradingCostShare: decimalOutNullable,
  byYear: z.array(
    z.looseObject({
      year: z.number().int(),
      ...feeTotalsShape,
      traded: tradedTotalsSchema,
      tradingCostShare: decimalOutNullable,
    }),
  ),
  /** The year `byPortfolio`, `byInstrument` and `byCurrency` cover (`?year=`); null = lifetime. */
  year: z.number().int().nullable(),
  byPortfolio: z.array(z.looseObject({ portfolioId: z.string(), ...feeTotalsShape })),
  byInstrument: z.array(z.looseObject({ instrumentId: z.string().nullable(), ...feeTotalsShape })),
  byCurrency: z.array(
    z.looseObject({ currency: z.string(), fxMissing: z.boolean(), ...feeTotalsShape }),
  ),
  notIncluded: z.array(
    z.enum([
      "fund_ongoing_charges",
      "bid_ask_spread",
      "fx_conversion_markup",
      "costs_inside_the_price",
    ]),
  ),
  fxMissingCurrencies: z.array(z.string()),
});

/** `GET /networth/years` and `GET /portfolios/:id/years` (docs/years.md). */
export const yearLedgerResponseSchema = z.looseObject({
  currency: z.string(),
  regime: z.enum(["DE", "ID"]),
  years: z.array(
    z.looseObject({
      year: z.number().int(),
      ytd: z.boolean(),
      netContributed: decimalOut,
      income: z.looseObject({
        net: decimalOut,
        taxWithheld: decimalOut,
        gross: decimalOut,
        payments: z.number().int().nonnegative(),
        /** Of `net`: account interest (no paying instrument), already inside `net`. */
        cashInterest: decimalOut,
        /** Income still expected by 31 Dec (`/income`'s `forecastRestOfYear`); null off the ytd row. */
        expectedRestOfYear: decimalOutNullable,
      }),
      realizedGains: decimalOut,
      fees: z.looseObject(feeTotalsShape),
      tax: z.looseObject({
        estimated: decimalOutNullable,
        /** DE: the Sparerpauschbetrag used that year (the year's holder settings where set, else today's; an unset cap follows the year); else null. */
        allowanceUsed: decimalOutNullable,
        unavailable: z.enum(["no_tax_allowance", "holder_level"]).nullable(),
        partial: z.boolean(),
      }),
      netWorthYearEnd: z.looseObject({ value: decimalOut, date: z.string() }).nullable(),
      /** The last snapshot before 1 Jan of the year. */
      netWorthYearStart: z.looseObject({ value: decimalOut, date: z.string() }).nullable(),
      /** Value change minus the year's net external flows; null when unmeasured. */
      gain: decimalOutNullable,
      twr: decimalOutNullable,
      xirr: decimalOutNullable,
    }),
  ),
  basis: z.looseObject({
    costBasisMode: z.string(),
    realizedMethod: z.literal("average"),
    currentSettings: z.literal(true),
  }),
  fxMissingCurrencies: z.array(z.string()),
});

const isoDate = z.string();

/** `GET /admin/jobs/runs?from=&to=` (docs/admin-jobs.md). */
export const adminJobRunsResponseSchema = z.looseObject({
  schedulerAvailable: z.boolean(),
  window: z.looseObject({ from: isoDate, to: isoDate }),
  now: isoDate,
  jobs: z.array(
    z.looseObject({
      name: z.string(),
      label: z.string(),
      cron: z.string(),
      timezone: z.string(),
      nextRunAt: isoDate.nullable(),
      missedJudgedFrom: isoDate.nullable(),
      runs: z.array(
        z.looseObject({
          id: z.string(),
          createdAt: isoDate,
          startedAt: isoDate.nullable(),
          finishedAt: isoDate.nullable(),
          status: z.enum(["queued", "running", "completed", "failed", "cancelled"]),
          trigger: z.enum(["scheduled", "manual", "other"]),
          error: z.string().nullable(),
        }),
      ),
      runsTruncated: z.boolean(),
      hourly: z.array(
        z.looseObject({
          hour: isoDate,
          count: z.number().int().nonnegative(),
          failed: z.number().int().nonnegative(),
        }),
      ),
      missed: z.array(
        z.looseObject({ from: isoDate, to: isoDate, count: z.number().int().positive() }),
      ),
      late: z.boolean(),
      lateSince: isoDate.nullable(),
      upcoming: z.array(isoDate),
    }),
  ),
});

export type NetWorthResponse = z.infer<typeof netWorthResponseSchema>;
export type NetWorthPortfolioResponse = z.infer<typeof netWorthPortfolioResponseSchema>;
export type PortfolioSummaryResponse = z.infer<typeof portfolioSummaryResponseSchema>;
export type PaginatedTransactionsResponse = z.infer<typeof paginatedTransactionsResponseSchema>;
export type IncomeYearResponse = z.infer<typeof incomeYearResponseSchema>;
export type PaginatedNetworthTransactionsResponse = z.infer<
  typeof paginatedNetworthTransactionsResponseSchema
>;
export type TaxYearSummary = z.infer<typeof taxYearSummarySchema>;
export type TaxYearSummaryEntry = z.infer<typeof taxYearSummaryEntrySchema>;
export type TaxYearSummaryResponse = z.infer<typeof taxYearSummaryResponseSchema>;
export type TaxYearDetailResponse = z.infer<typeof taxYearDetailResponseSchema>;
export type NetworthTaxDetailResponse = z.infer<typeof networthTaxDetailResponseSchema>;
export type FeesResponse = z.infer<typeof feesResponseSchema>;
export type YearLedgerResponse = z.infer<typeof yearLedgerResponseSchema>;
export type AdminJobRunsResponse = z.infer<typeof adminJobRunsResponseSchema>;

export const holdingsIndexResponseSchema = z.looseObject({
  byInstrument: z.record(z.string(), z.array(z.string())),
});
export type HoldingsIndexResponse = z.infer<typeof holdingsIndexResponseSchema>;

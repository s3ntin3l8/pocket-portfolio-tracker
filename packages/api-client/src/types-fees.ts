/** Costs of one kind (docs/fees.md), decimal strings. Tax is not a cost here. */
export interface FeeTotals {
  /** Fees on buys and sells. */
  order: string;
  /** Fees on savings-plan executions (`savings_plan` rows, or buys linked to a plan). */
  savingsPlan: string;
  /** Standalone `fee` rows that are not loan legs (custody, account). */
  account: string;
  /** Loan financing: admin/discount fee legs and the margin in each repayment. */
  financing: string;
  /** Fees booked on any other row (a dividend, a deposit, a transfer). */
  other: string;
  total: string;
}

export interface TradedTotals {
  buys: string;
  sells: string;
  total: string;
}

/** What a cost is (docs/fees.md): the fees report's kinds, also each transaction row's
 *  `feeKind`. */
export type FeeKind = "order" | "savingsPlan" | "account" | "financing" | "other";

/** `hasFees` / `feeKind` on the transaction lists and their export: only rows that carry a cost
 *  (of one kind). */
export interface FeeFilter {
  hasFees?: boolean;
  feeKind?: FeeKind;
}

/** Response from GET /networth/fees and GET /portfolios/:id/fees. */
export interface FeesReport {
  /** Currency of every amount except `byCurrency`'s. */
  currency: string;
  total: FeeTotals;
  /** Gross amount traded (quantity × price, fees excluded). */
  traded: TradedTotals;
  /** (order + savingsPlan) ÷ traded.total, a fraction; null when nothing was traded. */
  tradingCostShare: string | null;
  byYear: (FeeTotals & { year: number; traded: TradedTotals; tradingCostShare: string | null })[];
  /** The year `byPortfolio`, `byInstrument` and `byCurrency` cover (`year` argument); null =
   *  lifetime. `total`, `traded` and `byYear` are lifetime either way. */
  year: number | null;
  byPortfolio: (FeeTotals & { portfolioId: string })[];
  /** A loan's legs count on the instrument it financed; null = no instrument (account fees). */
  byInstrument: (FeeTotals & { instrumentId: string | null })[];
  /** The same costs in each transaction currency, unconverted; `fxMissing` = left out (partly)
   *  of the converted figures for lack of a rate. */
  byCurrency: (FeeTotals & { currency: string; fxMissing: boolean })[];
  /** Costs transactions cannot show, never estimated. */
  notIncluded: (
    "fund_ongoing_charges" | "bid_ask_spread" | "fx_conversion_markup" | "costs_inside_the_price"
  )[];
  fxMissingCurrencies: string[];
}

/** One calendar year of GET /networth/years (docs/years.md). Money is a decimal string in the
 *  ledger's `currency`; each figure is the one its own endpoint reports for that year. */
export interface YearLedgerRow {
  year: number;
  /** The current calendar year: every figure is year to date. */
  ytd: boolean;
  /** Σ of `/contributions`' monthly `series` in the year. */
  netContributed: string;
  /** `/income`'s `byYear`: net received, the tax withheld and debited, their sum, payments. */
  /** `/income`'s `byYear`: every income row, cash interest included. */
  income: {
    net: string;
    taxWithheld: string;
    gross: string;
    payments: number;
    /** Of `net`: account interest (no paying instrument), already inside `net`. */
    cashInterest: string;
    /** `/income`'s `forecastRestOfYear` on the `ytd` row (its bond-coupon part is before
     *  withholding); null for finished years. */
    expectedRestOfYear: string | null;
  };
  /** `/trades`' `realizedByYear` (average cost, the resolved cost-basis mode). */
  realizedGains: string;
  /** `/fees`' `byYear` (all zero in a year without costs). */
  fees: FeeTotals;
  tax: {
    /** The regime's own estimate for the year (DE: Σ holders' `estimatedTax`; ID: Σ holders'
     *  `indonesianFinalTax.estimatedTax`); null with `unavailable`. */
    estimated: string | null;
    /** DE: the Sparerpauschbetrag used that year (the year's holder settings where set, else today's; an unset cap follows the year); null otherwise. */
    allowanceUsed: string | null;
    unavailable: "no_tax_allowance" | "holder_level" | null;
    /** Some portfolios in scope are outside every holder the tax covers. */
    partial: boolean;
  };
  /** The last `/history?range=all` point of the year, with its date; null without snapshots. */
  netWorthYearEnd: { value: string; date: string } | null;
  /** The last snapshot before 1 Jan of the year (`value` + `date`); null when none precedes it. */
  netWorthYearStart: { value: string; date: string } | null;
  /** `end − start − the year's net external flows`, each flow at its own date (docs/years.md);
   *  null when unmeasured, never 0. */
  gain: string | null;
  /** `/insights`' `yearlyReturns` portfolio TWR and XIRR (fractions); null when not measured. */
  twr: string | null;
  xirr: string | null;
}

/** Response from GET /networth/years and GET /portfolios/:id/years. */
export interface YearLedger {
  currency: string;
  regime: "DE" | "ID";
  /** One row per calendar year from the first transaction to today, oldest first. */
  years: YearLedgerRow[];
  basis: { costBasisMode: string; realizedMethod: "average"; currentSettings: true };
  fxMissingCurrencies: string[];
}

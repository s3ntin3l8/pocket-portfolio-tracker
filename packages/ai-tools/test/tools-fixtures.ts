import { type ApiClient } from "@portfolio/api-client";
import { createTools } from "../src/index.js";

// Fixtures deliberately carry every sensitive key so the walker proves none survive.
export const P1 = "11111111-1111-1111-1111-111111111111";
export const H1 = "22222222-2222-2222-2222-222222222222";
export const I1 = "33333333-3333-3333-3333-333333333333";
const leaky = { accountNumber: "DE00-SECRET", iban: "DE89370400440532013000", userId: "u1" };
export const holding = (over: Record<string, unknown> = {}) => ({
  instrumentId: "i1",
  quantity: "10",
  avgCost: "100",
  costBasis: "1000",
  realizedPnL: "0",
  costCurrency: "EUR",
  price: "120",
  currency: "EUR",
  marketValue: "1200",
  unrealizedPnL: "200",
  marketValueDisplay: "1200",
  costBasisDisplay: "1000",
  unrealizedPnLDisplay: "200",
  previousClose: null,
  dayChange: null,
  dayChangePct: "0.5",
  ytdChangePct: "25",
  instrument: {
    symbol: "ABC",
    name: "ABC Corp",
    displayName: null,
    assetClass: "equity",
    ...leaky,
  },
  lots: [{ ...leaky }],
  sparkline: [1, 2, 3],
  ...over,
});
export const summary = {
  displayCurrency: "EUR",
  holdings: [
    holding(),
    holding({
      instrumentId: "i2",
      valuedAtCost: true,
      marketValueDisplay: "500",
      ytdChangePct: null,
    }),
  ],
  cash: { EUR: "50" },
  cashDisplay: { EUR: "50" },
  cashTracked: true,
  netWorth: "1750",
  totalCost: "1500",
  totalMarketValue: "1700",
  totalUnrealizedPnL: "200",
  totalRealizedPnL: "10",
  totalLiabilities: "0",
  totalIncome: "5",
  totalDayChange: "1",
  exposureByCurrency: { EUR: "1750" },
  fxMissingCurrencies: ["IDR"],
  allocation: { ...leaky },
  drift: { asset_class: [{ key: "equity", ...leaky }] },
  gain: { boundary: "outside", value: "1750", netContributed: "1500", ...leaky },
};
export const history = Array.from({ length: 365 }, (_, i) => ({
  date: `d${i}`,
  value: String(i),
  ...leaky,
}));
export function tradeLog() {
  const trade = (over: Record<string, unknown>) => ({
    instrumentId: I1,
    currency: "EUR",
    status: "closed",
    entryDate: "2024-01-02",
    exitDate: "2025-03-04",
    holdingDays: 427,
    avgHoldingDays: 427,
    longTerm: true,
    quantity: "10",
    avgEntryPrice: "100",
    avgExitPrice: "130",
    invested: "1000",
    realizedPnL: "300",
    unrealizedPnL: "0",
    dividends: "5",
    totalReturn: "305",
    totalReturnPct: 30.5,
    annualizedPct: 25,
    legs: [{ ...leaky }],
    instrument: {
      symbol: "ABC",
      name: "ABC RAW",
      displayName: "ABC Corp",
      assetClass: "equity",
      ...leaky,
    },
    ...over,
  });
  return {
    displayCurrency: "EUR",
    method: "average",
    fxMissingCurrencies: [],
    trades: [
      trade({}),
      trade({ exitDate: "2024-06-01", realizedPnL: "-20" }),
      trade({ status: "open", exitDate: null, realizedPnL: "0", unrealizedPnL: "50" }),
      ...Array.from({ length: 60 }, (_, n) =>
        trade({
          instrumentId: `i${n}`,
          exitDate: `2023-01-${String((n % 28) + 1).padStart(2, "0")}`,
        }),
      ),
    ],
    totalRealized: "280",
    totalDividends: "15",
    totalReturn: "295",
    winRate: 0.5,
    realizedByYear: [{ year: 2025, amount: "300" }],
    dividendsByYear: [{ year: 2025, amount: "5" }],
    bonusesByYear: [],
    ...leaky,
  };
}

export const calls: string[] = [];
const rec =
  <T>(name: string, value: T) =>
  async (...args: unknown[]) => {
    calls.push(
      `${name}(${args.map((a) => (a === undefined ? "undefined" : JSON.stringify(a))).join(",")})`,
    );
    return value;
  };

export const client = {
  listPortfolios: rec("listPortfolios", [
    {
      id: "p1",
      name: "Depot DE89 3704 0044 0532 0130 00",
      accountHolderId: H1,
      baseCurrency: "EUR",
      brokerage: "X",
      accountHolder: "Max Mustermann",
      portfolioType: "standard",
      cashCounted: false,
      taxAllowanceAnnual: "600",
      country: "DE",
      ...leaky,
    },
    {
      id: "p2",
      name: "Second Depot",
      accountHolderId: H1,
      baseCurrency: "EUR",
      brokerage: "Y",
      accountHolder: "Max Mustermann",
      portfolioType: "standard",
      cashCounted: true,
      taxAllowanceAnnual: null,
      country: null,
      ...leaky,
    },
  ]),
  getNetWorth: rec("getNetWorth", {
    ...summary,
    xirr: 0.07,
    portfolioCount: 1,
    asOf: "2026-01-01",
    period: "1y",
  }),
  getSummary: rec("getSummary", summary),
  getPerformance: rec("getPerformance", { xirr: 0.05, netWorth: "1750", asOf: "2026-01-01" }),
  listTransactionsPaginated: rec("listTransactionsPaginated", {
    total: 1,
    rows: [
      {
        id: "t1",
        portfolioId: P1,
        instrumentId: "i1",
        instrument: { symbol: "ABC", name: "ABC RAW", displayName: "ABC Corp", ...leaky },
        type: "buy",
        quantity: "1",
        price: "1",
        fees: "0",
        currency: "EUR",
        description: "SEPA DE89370400440532013000 Max Mustermann",
        executedAt: "2026-01-01",
        ...leaky,
      },
    ],
  }),
  listNetworthTransactionsPaginated: rec("listNetworthTransactionsPaginated", {
    total: 0,
    rows: [],
  }),
  getPortfolioHistory: rec("getPortfolioHistory", history),
  getNetWorthHistory: rec("getNetWorthHistory", history),
  getPortfolioIncome: rec("getPortfolioIncome", { total: "1", ...leaky }),
  getIncome: rec("getIncome", { total: "2", ...leaky }),
  getPortfolioContributions: rec("getPortfolioContributions", { net: "1", ...leaky }),
  getContributions: rec("getContributions", { net: "2", ...leaky }),
  getNetworthFees: rec("getNetworthFees", { total: { total: "7" }, ...leaky }),
  getPortfolioFees: rec("getPortfolioFees", { total: { total: "3" }, ...leaky }),
  getPortfolioTax: rec("getPortfolioTax", {
    year: 2026,
    regime: "DE",
    currency: "EUR",
    allowanceUsage: { usedYtd: "200", remaining: "400", allowanceAnnual: "600" },
    holderDistribution: {
      holderAllowanceCap: "1000",
      totalAllocated: "600",
      remainingToDistribute: "400",
      overAllocated: false,
      depots: [
        { portfolioId: "p1", allocated: "600.00", used: "200.00", taxableExcess: "0.00" },
        { portfolioId: "p2", allocated: "0.00", used: "0.00", taxableExcess: "35.00" },
      ],
    },
    ...leaky,
  }),
  getNetworthTax: rec("getNetworthTax", [
    {
      holder: {
        id: "h1",
        name: "Max Mustermann",
        taxAllowanceAnnual: "1000",
        capitalGainsTaxRate: null,
        churchTax: null,
        taxResidence: "DE",
      },
      year: 2025,
      ...leaky,
    },
  ]),
  getNetworthTaxSummary: rec("getNetworthTaxSummary", [
    { holder: { id: H1 }, regime: "DE", year: 2025, summary: { year: 2025 }, ...leaky },
  ]),
  getPortfolioTargets: rec("getPortfolioTargets", [{ key: "equity", weight: 60 }]),
  getNetworthTargets: rec("getNetworthTargets", [{ key: "equity", weight: 70 }]),
  getInsights: rec("getInsights", { drawdown: {}, ...leaky }),
  getIntegrityReport: rec("getIntegrityReport", {
    checkedAt: "2026-06-30T12:00:00.000Z",
    portfolioCount: 1,
    rulesRun: ["NW_SUM_PORTFOLIOS", "HOLDINGS_SUM"],
    findings: [
      {
        rule: "NW_SUM_PORTFOLIOS",
        scope: "networth",
        expected: "1260",
        actual: "1261",
        diff: "1",
        tolerance: "1.26e-6",
        message: "/networth netWorth differs from the sum of the portfolio summaries",
        ...leaky,
      },
    ],
  }),
  searchInstruments: rec("searchInstruments", [
    {
      id: "i1",
      symbol: "ABC",
      isin: "X",
      name: "ABC",
      displayName: null,
      assetClass: "equity",
      market: "XETRA",
      currency: "EUR",
      ...leaky,
    },
  ]),
  getPreferences: rec("getPreferences", { taxRegime: "DE" }),
  getRebalancingPlan: rec("getRebalancingPlan", {
    dimension: "asset_class",
    displayCurrency: "EUR",
    newCash: "1000",
    targets: [{ key: "equity", targetPct: 60 }],
    drift: [{ key: "equity", ...leaky }],
    trades: [{ key: "equity", deltaValue: "1000", side: "buy" }],
    ...leaky,
  }),
  lookupInstruments: rec(
    "lookupInstruments",
    Array.from({ length: 14 }, (_, n) => ({
      symbol: `S${n}`,
      name: "Core MSCI World",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
      isin: "IE00B4L5Y983",
      source: "openfigi",
      ...leaky,
    })),
  ),
  getImport: rec("getImport", {
    id: I1,
    portfolioId: P1,
    parser: "csv",
    status: "draft",
    errors: [],
    contracts: [],
    drafts: [
      {
        action: "buy",
        name: "ABC",
        quantity: "1",
        executedAt: "2026-01-02T00:00:00.000Z",
        notes: "SEPA DE89370400440532013000 Max Mustermann",
        likelyDuplicate: { kind: "duplicate", source: "pdf", executedAt: "2026-01-02T00:00:00Z" },
        ...leaky,
      },
      { action: "sell", name: "XYZ", quantity: "2", executedAt: "2026-01-03T00:00:00.000Z" },
    ],
  }),
  getTrades: rec("getTrades", tradeLog()),
  getNetWorthTrades: rec("getNetWorthTrades", tradeLog()),
  getInstrument: rec("getInstrument", {
    id: I1,
    symbol: "ABC",
    name: "ABC RAW",
    displayName: "ABC Corp",
    isin: "IE00B4L5Y983",
    assetClass: "equity",
    market: "XETRA",
    currency: "EUR",
    ...leaky,
  }),
  getInstrumentHistory: rec(
    "getInstrumentHistory",
    Array.from({ length: 300 }, (_, i) => ({ date: `d${i}`, close: String(100 + i) })),
  ),
  getInstrumentFundamentals: rec("getInstrumentFundamentals", { peRatio: 21.5 }),
  listLoans: rec("listLoans", [
    {
      loanId: "l1",
      provider: "X",
      contractNo: "AGR-0012345",
      currency: "IDR",
      closedAt: null,
      installments: [],
    },
  ]),
  getSparplan: rec("getSparplan", { plans: [], ...leaky }),
  getPortfolioSparplan: rec("getPortfolioSparplan", { plans: [], ...leaky }),
  listImports: rec(
    "listImports",
    Array.from({ length: 25 }, (_, n) => ({
      id: `imp${n}`,
      portfolioId: P1,
      parser: "csv",
      status: "draft",
      confidence: null,
      count: n,
      batchId: null,
      createdAt: `2026-01-${String(n + 1).padStart(2, "0")}T00:00:00Z`,
      document: { url: "https://secret.example/doc", ...leaky },
      originalFilename: "statement-DE89370400440532013000.csv",
    })),
  ),
  getUnmappedEventTypes: rec("getUnmappedEventTypes", [
    {
      eventType: "p2p_transfer",
      code: "unmapped_event_type",
      message: "unmapped",
      count: 3,
      lastSeen: "2026-01-02",
      sample: { name: "Erika Beispiel", amount: 12.5, shares: null },
    },
  ]),
  getAnomalies: rec("getAnomalies", {
    anomalies: [{ code: "oversell", severity: "error", scope: "instrument" }],
  }),
  getNetworthAnomalies: rec("getNetworthAnomalies", { anomalies: [] }),
  getIncomeEventsByYear: rec("getIncomeEventsByYear", { displayCurrency: "EUR", events: [] }),
} as unknown as ApiClient;

export const tools = createTools(client);
export const byName = (n: string) => tools.find((t) => t.name === n)!;
export const inputs: Record<string, unknown> = {
  list_portfolios: {},
  get_net_worth: {},
  get_portfolio_summary: { portfolioId: P1 },
  get_holdings: {},
  search_transactions: { portfolioId: P1 },
  get_performance: { portfolioId: P1 },
  get_income: { portfolioId: P1 },
  get_contributions: {},
  get_fees: {},
  "get_fees#portfolio": { portfolioId: P1 },
  get_tax_summary: { year: 2025 },
  get_tax_year_summary: { year: 2025, holderId: H1 },
  "get_tax_summary#portfolio": { portfolioId: P1, year: 2025 },
  get_rebalancing: { dimension: "asset_class" },
  "get_rebalancing#newCash": { dimension: "asset_class", newCash: "1000" },
  explain_tax_concept: { concept: "vorabpauschale" },
  get_fsa_allocation: { year: 2026 },
  resolve_instrument: { q: "IE00B4L5Y983" },
  explain_import_duplicates: { importId: I1 },
  get_insights: {},
  lookup_instrument: { q: "abc" },
  check_integrity: {},
  get_trades: {},
  get_instrument: { instrumentId: I1 },
  get_loans: { portfolioId: P1 },
  get_savings_plans: {},
  list_imports: {},
  get_anomalies: {},
};

export function keysDeep(v: unknown, acc: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, acc));
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      acc.push(k);
      keysDeep(x, acc);
    }
  return acc;
}

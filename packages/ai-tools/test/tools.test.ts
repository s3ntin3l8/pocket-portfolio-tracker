import { ApiError, type ApiClient } from "@portfolio/api-client";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createTools,
  GLOSSARY,
  isSensitiveKey,
  stripSensitive,
  toJsonSchema,
} from "../src/index.js";
import { downsample } from "../src/compact.js";
import { TAX_CONCEPTS, TAX_CONCEPT_TEXT } from "../src/tax-concepts.js";

// Fixtures deliberately carry every sensitive key so the walker proves none survive.
const P1 = "11111111-1111-1111-1111-111111111111";
const H1 = "22222222-2222-2222-2222-222222222222";
const I1 = "33333333-3333-3333-3333-333333333333";
const leaky = { accountNumber: "DE00-SECRET", iban: "DE89370400440532013000", userId: "u1" };
const holding = (over: Record<string, unknown> = {}) => ({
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
const summary = {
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
const history = Array.from({ length: 365 }, (_, i) => ({
  date: `d${i}`,
  value: String(i),
  ...leaky,
}));
function tradeLog() {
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

const calls: string[] = [];
const rec =
  <T>(name: string, value: T) =>
  async (...args: unknown[]) => {
    calls.push(
      `${name}(${args.map((a) => (a === undefined ? "undefined" : JSON.stringify(a))).join(",")})`,
    );
    return value;
  };

const client = {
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

const tools = createTools(client);
const byName = (n: string) => tools.find((t) => t.name === n)!;
const inputs: Record<string, unknown> = {
  list_portfolios: {},
  get_net_worth: {},
  get_portfolio_summary: { portfolioId: P1 },
  get_holdings: {},
  search_transactions: { portfolioId: P1 },
  get_performance: { portfolioId: P1 },
  get_income: { portfolioId: P1 },
  get_contributions: {},
  get_tax_summary: { year: 2025 },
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

function keysDeep(v: unknown, acc: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, acc));
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      acc.push(k);
      keysDeep(x, acc);
    }
  return acc;
}

describe("ai-tools", () => {
  it("exposes the documented read-only tool set", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(
      Object.keys(inputs)
        .filter((n) => !n.includes("#"))
        .sort(),
    );
    for (const t of tools) expect(t.description.length).toBeGreaterThan(20);
  });

  it.each(Object.keys(inputs))("%s never leaks a sensitive key", async (name) => {
    const t = byName(name.split("#")[0]!);
    const out = await t.handler(t.inputSchema.parse(inputs[name]));
    const bad = keysDeep(out).filter(isSensitiveKey);
    expect(bad).toEqual([]);
    expect(JSON.stringify(out)).not.toContain("DE00-SECRET");
    const json = JSON.stringify(out);
    expect(json).not.toContain("DE89370400440532013000");
    expect(json).not.toContain("DE89 3704");
    expect(json).not.toContain("Mustermann");
  });

  it("list_portfolios exposes the holder id, never the holder name", async () => {
    const out = (await byName("list_portfolios").handler({})) as Record<string, unknown>[];
    expect(out[0]).toMatchObject({ accountHolderId: H1 });
    expect(out[0]).not.toHaveProperty("accountHolder");
    expect(out[0]!.name).toBe("Depot [iban]");
  });

  it("list_portfolios exposes the country the account is held in", async () => {
    const out = (await byName("list_portfolios").handler({})) as Record<string, unknown>[];
    expect(out.map((p) => p.country)).toEqual(["DE", null]);
  });

  it("tax summary across holders keeps tax parameters but drops the holder name", async () => {
    const out = (await byName("get_tax_summary").handler({ year: 2025 })) as {
      holder: Record<string, unknown>;
    }[];
    expect(out[0]!.holder).toEqual({
      id: "h1",
      taxAllowanceAnnual: "1000",
      capitalGainsTaxRate: null,
      churchTax: null,
      taxResidence: "DE",
    });
  });

  it("get_rebalancing with newCash returns the server-computed split, otherwise behaves as before", async () => {
    calls.length = 0;
    const t = byName("get_rebalancing");
    const plan = (await t.handler(
      t.inputSchema.parse({ dimension: "asset_class", newCash: "1000.50", portfolioId: P1 }),
    )) as { trades: { deltaValue: string }[]; fxMissingCurrencies: string[]; note: string };
    expect(plan.trades[0]!.deltaValue).toBe("1000");
    expect(plan.fxMissingCurrencies).toEqual([]);
    expect(plan.note).toMatch(/not advice/);
    expect(calls).toEqual([`getRebalancingPlan("asset_class","1000.50","${P1}")`]);
    calls.length = 0;
    await t.handler(t.inputSchema.parse({ dimension: "asset_class" }));
    expect(calls.some((c) => c.startsWith("getRebalancingPlan"))).toBe(false);
    expect(calls).toContain('getNetworthTargets("asset_class")');
  });

  it.each(["-5", "0x10", "1e3", "abc", "", "1,5", "5 EUR"])(
    "get_rebalancing rejects newCash %j (positive decimal string only)",
    (newCash) => {
      const t = byName("get_rebalancing");
      expect(t.inputSchema.safeParse({ dimension: "asset_class", newCash }).success).toBe(false);
    },
  );

  it("get_tax_summary explains the Indonesian per-type rates and what is already withheld", () => {
    const d = byName("get_tax_summary").description;
    expect(d).toMatch(/dividends 10%.*bond interest 10%.*bank interest 20%/);
    expect(d).toMatch(/bond\/sukuk discount 10%/);
    expect(d).toMatch(/negative_discount/);
    expect(d).toMatch(/`income\[\]\.exemption: "reinvested"`/);
    expect(d).toMatch(/totalCryptoTax/);
    expect(d).toMatch(/cryptoTaxVenue/);
    expect(d).toMatch(/totalGoldTax/);
    expect(d).toMatch(/not in `estimatedTax`, `taxWithheldAtSource` or `taxToSelfPay`/);
    expect(d).toMatch(/portfolio's `country`/);
    expect(d).toMatch(/taxWithheldAtSource/);
    expect(d).toMatch(/taxToSelfPay/);
    expect(d).toMatch(/foreignIncomeGross.*not in `estimatedTax`/);
  });

  it("get_tax_summary explains the Rp7.5M bank-interest exemption and its approximation", () => {
    const d = byName("get_tax_summary").description;
    expect(d).toMatch(/`income\[\]\.exemption: "small_balance"`/);
    expect(d).toMatch(/exemptGross/);
    expect(d).toMatch(/at most Rp7,500,000/);
    expect(d).toMatch(/one portfolio as one bank/);
  });

  it("get_tax_summary passes an income row's exemption through", async () => {
    const original = client.getNetworthTax;
    const exemptRow = {
      symbol: "Cash interest · IDR",
      cashSource: { type: "interest", currency: "IDR" },
      currency: "IDR",
      category: "deposit_interest",
      rate: "0",
      exemption: "small_balance",
      gross: "10000.00",
      tax: "0.00",
    };
    (client as unknown as Record<string, unknown>).getNetworthTax = async () => [
      {
        holder: { id: "h1", name: "Max Mustermann", taxResidence: "ID" },
        year: 2025,
        regime: "ID",
        indonesianFinalTax: { income: [exemptRow] },
      },
    ];
    try {
      const out = (await byName("get_tax_summary").handler({ year: 2025 })) as {
        indonesianFinalTax: { income: unknown[] };
      }[];
      expect(out[0]!.indonesianFinalTax.income).toEqual([exemptRow]);
    } finally {
      (client as unknown as Record<string, unknown>).getNetworthTax = original;
    }
  });

  it("explain_tax_concept is static text, with a caveat only for non-DE users", async () => {
    const t = byName("explain_tax_concept");
    const de = (await t.handler({ concept: "teilfreistellung" })) as Record<string, unknown>;
    expect(de.taxRegime).toBe("DE");
    expect(de).not.toHaveProperty("caveat");
    expect(String(de.summary)).toMatch(/exempt/);
    const spy = client.getPreferences;
    (client as unknown as Record<string, unknown>).getPreferences = async () => ({
      taxRegime: "ID",
    });
    const id = (await t.handler({ concept: "fsa" })) as Record<string, unknown>;
    expect(String(id.caveat)).toMatch(/German tax regime only.*Indonesian final-tax/);
    (client as unknown as Record<string, unknown>).getPreferences = async () => {
      throw new Error("boom");
    };
    const unknown = (await t.handler({ concept: "fsa" })) as Record<string, unknown>;
    expect(unknown.taxRegime).toBeNull();
    expect(String(unknown.caveat)).toMatch(/could not be determined/);
    (client as unknown as Record<string, unknown>).getPreferences = spy;
    expect(() => t.inputSchema.parse({ concept: "made_up" })).toThrow();
  });

  it("get_rebalancing rejects a non-positive or zero-padded newCash at the schema", () => {
    const t = byName("get_rebalancing");
    for (const bad of ["0", "0.00", "007", "-5", "1e3"]) {
      expect(() => t.inputSchema.parse({ dimension: "asset_class", newCash: bad }), bad).toThrow();
    }
    expect(() =>
      t.inputSchema.parse({ dimension: "asset_class", newCash: "1000.50" }),
    ).not.toThrow();
  });

  it("get_fsa_allocation notes the Indonesian regime from preferences, even with no allocations", async () => {
    const spy = client.getPreferences;
    (client as unknown as Record<string, unknown>).getPreferences = async () => ({
      taxRegime: "ID",
    });
    const out = (await byName("get_fsa_allocation").handler({})) as { note?: string };
    (client as unknown as Record<string, unknown>).getPreferences = spy;
    expect(out.note).toMatch(/Indonesian final-tax regime has no FSA/);
  });

  it("tax concept text stays in sync with docs/tax.md (one section per concept)", () => {
    const doc = readFileSync(new URL("../../../docs/tax.md", import.meta.url), "utf8");
    const heading: Record<(typeof TAX_CONCEPTS)[number], string> = {
      vorabpauschale: "### Vorabpauschale (§18(3) InvStG",
      teilfreistellung: "### Teilfreistellung (partial exemption)",
      basiszins: "### Basiszins and the Vorabpauschale",
      fsa: "### Two-level Freistellungsauftrag (FSA)",
      sparerpauschbetrag: "### Two-level Freistellungsauftrag (FSA)",
      loss_pots: "### Two-pot loss netting",
    };
    for (const concept of TAX_CONCEPTS) {
      expect(doc, `docs/tax.md lost the section behind "${concept}"`).toContain(heading[concept]);
      expect(TAX_CONCEPT_TEXT[concept].summary.length).toBeGreaterThan(0);
    }
  });

  it("get_fsa_allocation reports per-depot headroom by id, with no names", async () => {
    calls.length = 0;
    const out = (await byName("get_fsa_allocation").handler({ year: 2026, holderId: H1 })) as {
      year: number;
      depots: Record<string, unknown>[];
      holders: { holderId: string; holderDistribution: Record<string, unknown> }[];
    };
    expect(out.year).toBe(2026);
    expect(out.depots).toEqual([
      {
        portfolioId: "p1",
        holderId: H1,
        brokerage: "X",
        allocated: "600.00",
        used: "200",
        remaining: "400",
        currency: "EUR",
        usedEur: "200.00",
        taxableExcessEur: "0.00",
      },
      {
        portfolioId: "p2",
        holderId: H1,
        brokerage: "Y",
        allocated: null,
        used: null,
        remaining: null,
      },
    ]);
    expect(out.holders).toHaveLength(1);
    expect(out.holders[0]!.holderDistribution).toMatchObject({ overAllocated: false });
    // Only the allocated depot is queried: the other would be a 422.
    expect(calls).toEqual(["listPortfolios()", "getPreferences()", 'getPortfolioTax("p1",2026)']);
    expect(JSON.stringify(out)).not.toMatch(/Depot|Mustermann/);
  });

  it("get_fsa_allocation keeps only the distribution figures, never a holder name", async () => {
    const orig = client.getPortfolioTax;
    (client as unknown as Record<string, unknown>).getPortfolioTax = async () => ({
      year: 2026,
      currency: "EUR",
      holderDistribution: {
        holderAllowanceCap: "1000",
        totalAllocated: "600",
        remainingToDistribute: "400",
        overAllocated: false,
        holderName: "Max Mustermann",
      },
    });
    const out = await byName("get_fsa_allocation").handler({});
    (client as unknown as Record<string, unknown>).getPortfolioTax = orig;
    expect(JSON.stringify(out)).not.toContain("Mustermann");
    // The cap/allocations carry their unit (EUR), distinct from the depot's own currency.
    const holders = (out as { holders: { holderDistribution: { currency?: string } }[] }).holders;
    expect(holders[0]!.holderDistribution.currency).toBe("EUR");
  });

  it("get_fsa_allocation filters by holder and turns a failed depot into an error code", async () => {
    const t = byName("get_fsa_allocation");
    const none = (await t.handler({ holderId: "other" })) as { depots: unknown[] };
    expect(none.depots).toEqual([]);
    const orig = client.getPortfolioTax;
    (client as unknown as Record<string, unknown>).getPortfolioTax = async () => {
      throw new ApiError(422, '{"error":"tax_allowance_not_configured"}');
    };
    const out = (await t.handler({})) as { depots: { error?: string }[] };
    expect(out.depots[0]!.error).toBe("tax_allowance_not_configured");
    (client as unknown as Record<string, unknown>).getPortfolioTax = orig;
  });

  it("resolve_instrument caps at 10 candidates and keeps the documented fields", async () => {
    const out = (await byName("resolve_instrument").handler({ q: "IE00B4L5Y983" })) as Record<
      string,
      unknown
    >[];
    expect(out).toHaveLength(10);
    expect(Object.keys(out[0]!).sort()).toEqual(
      ["assetClass", "currency", "isin", "market", "name", "symbol"].sort(),
    );
  });

  it("explain_import_duplicates lists only flagged drafts, without memos", async () => {
    const out = (await byName("explain_import_duplicates").handler({ importId: I1 })) as {
      draftCount: number;
      checkedAgainstPortfolio: boolean;
      flagged: { draftIndex: number; kind: string; matched: { source: string } }[];
      explanation: string;
    };
    expect(out.draftCount).toBe(2);
    expect(out.checkedAgainstPortfolio).toBe(true);
    expect(out.flagged).toHaveLength(1);
    expect(out.flagged[0]).toMatchObject({ draftIndex: 0, kind: "duplicate" });
    expect(out.flagged[0]!.matched.source).toBe("pdf");
    expect(out.explanation).toMatch(/three levels/);
    expect(JSON.stringify(out)).not.toContain("SEPA");
  });

  it.each([
    ["explain_import_duplicates", "importId"],
    ["get_fsa_allocation", "holderId"],
  ])("%s rejects a non-GUID %s (no path or query injection)", (name, key) => {
    const t = byName(name);
    for (const bad of ["../x", "a/b", "1?x=2", "not-a-guid"]) {
      expect(t.inputSchema.safeParse({ [key]: bad }).success).toBe(false);
    }
  });

  it("passes positional arguments to the client in the right order", async () => {
    calls.length = 0;
    const t = byName("search_transactions");
    await t.handler(
      t.inputSchema.parse({
        portfolioId: P1,
        type: "buy",
        year: "2025",
        q: "x",
        instrumentId: I1,
        page: 2,
        pageSize: 10,
      }),
    );
    await t.handler(
      t.inputSchema.parse({
        type: "buy",
        year: "2025",
        q: "x",
        instrumentId: I1,
        page: 2,
        pageSize: 10,
      }),
    );
    await byName("get_tax_summary").handler({ year: 2025, holderId: H1 });
    expect(calls).toEqual([
      `listTransactionsPaginated("${P1}",2,10,undefined,"buy","2025","x","${I1}")`,
      `listNetworthTransactionsPaginated(2,10,"buy","2025","x","${I1}")`,
      `getNetworthTax(2025,"${H1}")`,
    ]);
  });

  it("portfolio summary merges XIRR from the performance endpoint", async () => {
    const out = (await byName("get_portfolio_summary").handler({ portfolioId: P1 })) as Record<
      string,
      unknown
    >;
    expect(out.xirr).toBe(0.05);
    expect(out.netWorth).toBe("1750");
  });

  it("holdings can be scoped to a holder", async () => {
    calls.length = 0;
    const t = byName("get_holdings");
    await t.handler(t.inputSchema.parse({ holderId: H1 }));
    expect(calls).toEqual([`getNetWorth(undefined,"${H1}")`]);
  });

  it("net worth forwards gain, fx exclusions and at-cost counts; drops the holdings array", async () => {
    const out = (await byName("get_net_worth").handler({})) as Record<string, unknown>;
    expect(out.fxMissingCurrencies).toEqual(["IDR"]);
    expect(out.valuedAtCostCount).toBe(1);
    expect(out.holdingCount).toBe(2);
    expect((out.gain as Record<string, string>).netContributed).toBe("1500");
    expect(out).not.toHaveProperty("holdings");
    expect(out.netWorth).toBe("1750"); // money stays a string
  });

  it("projects valuedAtCostPartial per holding, counts it in the headline, and documents it (#1193)", async () => {
    // A merged, partly-at-cost row (priced + at-cost depot) beside the two default rows; added
    // for this test only so the other tests' counts and ordering are untouched.
    const partial = holding({
      instrumentId: "i3",
      valuedAtCostPartial: true,
      marketValueDisplay: "1",
    });
    summary.holdings.push(partial);
    try {
      const t = byName("get_holdings");
      const out = (await t.handler(t.inputSchema.parse({}))) as {
        holdings: Record<string, unknown>[];
      };
      const flags = Object.fromEntries(out.holdings.map((h) => [h.instrumentId, h]));
      expect(flags.i3!.valuedAtCostPartial).toBe(true);
      expect(flags.i3!.valuedAtCost).toBe(false);
      expect(flags.i1!.valuedAtCostPartial).toBe(false);
      expect(flags.i2!.valuedAtCostPartial).toBe(false);

      const head = (await byName("get_net_worth").handler({})) as Record<string, unknown>;
      expect(head.valuedAtCostPartialCount).toBe(1);
      expect(head.valuedAtCostCount).toBe(1); // the partial row is not "at cost"
    } finally {
      summary.holdings.pop();
    }
    expect(byName("get_holdings").description).toMatch(/valuedAtCostPartial/);
    // The basis note appended to the headline tools names the case too.
    expect(byName("get_net_worth").description).toMatch(/valuedAtCostPartial/);
    expect(byName("get_portfolio_summary").description).toMatch(/valuedAtCostPartial/);
  });

  it("holdings are sorted by value, flag valuedAtCost, and drop lots/sparkline", async () => {
    const t = byName("get_holdings");
    const out = (await t.handler(t.inputSchema.parse({}))) as {
      holdings: Record<string, unknown>[];
    };
    expect(out.holdings.map((h) => h.instrumentId)).toEqual(["i1", "i2"]);
    expect(out.holdings[1]!.valuedAtCost).toBe(true);
    expect(out.holdings[1]!.valuedAtCostPartial).toBe(false);
    expect(out.holdings[0]).not.toHaveProperty("lots");
    expect(out.holdings[0]).not.toHaveProperty("sparkline");
  });

  it("holdings carry ytdChangePct next to dayChangePct, null passed through as null", async () => {
    const t = byName("get_holdings");
    const out = (await t.handler(t.inputSchema.parse({}))) as {
      holdings: Record<string, unknown>[];
    };
    const byId = Object.fromEntries(out.holdings.map((h) => [h.instrumentId, h]));
    expect(byId.i1!.dayChangePct).toBe("0.5");
    expect(byId.i1!.ytdChangePct).toBe("25");
    expect(byId.i2!.ytdChangePct).toBeNull();
  });

  it("holdings honours limit and reports truncation", async () => {
    const t = byName("get_holdings");
    const out = (await t.handler(t.inputSchema.parse({ limit: 1 }))) as {
      holdings: unknown[];
      truncated: boolean;
    };
    expect(out.holdings).toHaveLength(1);
    expect(out.truncated).toBe(true);
  });

  it("scopes by portfolioId when given, else uses the net-worth endpoints", async () => {
    calls.length = 0;
    await byName("get_income").handler({ portfolioId: P1 });
    await byName("get_income").handler({});
    expect(calls.some((c) => c.startsWith("getPortfolioIncome"))).toBe(true);
    expect(calls.some((c) => c.startsWith("getIncome"))).toBe(true);
  });

  it("caps series at 60 points and keeps the endpoints", async () => {
    const t = byName("get_performance");
    const out = (await t.handler(t.inputSchema.parse({ portfolioId: P1 }))) as {
      points: { date: string }[];
      totalPoints: number;
    };
    expect(out.totalPoints).toBe(365);
    expect(out.points).toHaveLength(60);
    expect(out.points[0]!.date).toBe("d0");
    expect(out.points.at(-1)!.date).toBe("d364");
  });

  it("rebalancing returns targets and the matching drift dimension", async () => {
    const t = byName("get_rebalancing");
    const out = (await t.handler(t.inputSchema.parse({ dimension: "asset_class" }))) as {
      targets: unknown[];
      drift: unknown[];
    };
    expect(out.targets).toHaveLength(1);
    expect(out.drift).toHaveLength(1);
  });

  it("rejects ids that could escape their URL slot (path/query injection)", () => {
    for (const [name, key] of [
      ["get_portfolio_summary", "portfolioId"],
      ["get_holdings", "holderId"],
      ["search_transactions", "instrumentId"],
    ] as const) {
      const schema = byName(name).inputSchema;
      const base = name === "get_portfolio_summary" ? {} : {};
      for (const bad of ["x/../me/tokens", `${P1}/../../me`, `${P1}?a=b`, "../admin", "p1"]) {
        expect(schema.safeParse({ ...base, [key]: bad }).success).toBe(false);
      }
      expect(schema.safeParse({ [key]: P1 }).success).toBe(true);
    }
  });

  it("rejects bad input (pageSize cap, year format)", () => {
    const t = byName("search_transactions");
    expect(t.inputSchema.safeParse({ pageSize: 500 }).success).toBe(false);
    expect(t.inputSchema.safeParse({ year: "26" }).success).toBe(false);
  });

  it("produces JSON Schema for every tool", () => {
    for (const t of tools) expect(toJsonSchema(t)).toMatchObject({ type: "object" });
  });

  it("glossary names the invariants", () => {
    expect(GLOSSARY).toMatch(/net contributed/);
    expect(GLOSSARY).toMatch(/valuedAtCost/);
    expect(GLOSSARY).toMatch(/fxMissingCurrencies/);
  });
});

describe("failures", () => {
  it("returns an error code and status, never the raw error or body", async () => {
    const failing = createTools({
      getPortfolioTax: async () => {
        throw new ApiError(422, '{"error":"tax_allowance_not_configured","trace":"SECRET-STACK"}');
      },
      listPortfolios: async () => {
        throw new Error("boom at /srv/app/secret.ts");
      },
    } as unknown as ApiClient);
    const tax = failing.find((t) => t.name === "get_tax_summary")!;
    const out = await tax.handler({ portfolioId: P1 });
    expect(out).toEqual({ error: "tax_allowance_not_configured", status: 422 });
    const list = await failing.find((t) => t.name === "list_portfolios")!.handler({});
    expect(list).toEqual({ error: "tool_failed" });
    expect(JSON.stringify([out, list])).not.toMatch(/SECRET|boom|srv/);
  });
});

describe("redact / compact helpers", () => {
  it("stripSensitive is a deep, non-mutating walk", () => {
    const input = { a: [{ iban: "x", ok: 1, n: { accountNumber: "y", ok: 2 } }], email: "e" };
    const out = stripSensitive(input);
    expect(out).toEqual({ a: [{ ok: 1, n: { ok: 2 } }] });
    expect(input.email).toBe("e");
  });

  it("scrubText redacts IBAN-shaped runs in free text only", () => {
    expect(stripSensitive("pay DE89370400440532013000 now")).toBe("pay [iban] now");
    expect(stripSensitive("GB29 NWBK 6016 1331 9268 19")).toBe("[iban]");
    expect(stripSensitive("ISIN US0378331005 ok")).toBe("ISIN US0378331005 ok");
  });

  it("downsample passes short series through untouched", () => {
    expect(downsample([1, 2, 3], 60)).toEqual({ points: [1, 2, 3], total: 3 });
  });
});

describe("propose_transactions (draft-only write tool)", () => {
  const proposal = {
    transactions: [
      {
        action: "buy" as const,
        name: "ABC Corp",
        quantity: "10",
        price: "100.5",
        currency: "EUR",
        executedAt: "2026-03-02T00:00:00Z",
      },
    ],
  };
  const stub = (res: unknown) =>
    ({
      ...client,
      proposeTransactions: async (body: unknown) => {
        calls.push(`proposeTransactions(${JSON.stringify(body).length})`);
        return res;
      },
    }) as unknown as ApiClient;

  it("is not offered unless the credential may write", () => {
    expect(createTools(client as unknown as ApiClient).map((t) => t.name)).not.toContain(
      "propose_transactions",
    );
    expect(
      createTools(client as unknown as ApiClient, { write: false }).map((t) => t.name),
    ).not.toContain("propose_transactions");
    const tools = createTools(client as unknown as ApiClient, { write: true });
    const propose = tools.find((t) => t.name === "propose_transactions")!;
    expect(propose.readOnly).toBe(false);
    expect(
      tools.filter((t) => t.name !== "propose_transactions").every((t) => !t.readOnly === true),
    ).toBe(true);
    // Every other tool keeps its read-only marker semantics (absent = read only).
    expect(tools.filter((t) => t.readOnly === false)).toHaveLength(1);
  });

  it("tells the model it only creates a draft the user must confirm, and to link the review", () => {
    const propose = createTools(client as unknown as ApiClient, { write: true }).find(
      (t) => t.name === "propose_transactions",
    )!;
    expect(propose.description).toMatch(/DRAFT/);
    expect(propose.description).toMatch(/confirm/);
    expect(propose.description).toMatch(/never guess/i);
    expect(propose.description).toMatch(/reviewUrl/);
  });

  it("has a JSON Schema form (the chat loop and MCP both need one) with every tool", () => {
    for (const t of createTools(client as unknown as ApiClient, { write: true })) {
      expect(() => toJsonSchema(t), t.name).not.toThrow();
    }
    const propose = createTools(client as unknown as ApiClient, { write: true }).find(
      (t) => t.name === "propose_transactions",
    )!;
    const schema = JSON.stringify(toJsonSchema(propose));
    expect(schema).toMatch(/ISO 8601/);
    expect(schema).toMatch(/"additionalProperties":false/);
  });

  it("rejects an invalid date", () => {
    const propose = createTools(client as unknown as ApiClient, { write: true }).find(
      (t) => t.name === "propose_transactions",
    )!;
    const base = proposal.transactions[0]!;
    expect(
      propose.inputSchema.safeParse({ transactions: [{ ...base, executedAt: "31 Feb maybe" }] })
        .success,
    ).toBe(false);
    expect(
      propose.inputSchema.safeParse({ transactions: [{ ...base, executedAt: "2026-03-02" }] })
        .success,
    ).toBe(true);
  });

  it("validates the proposal strictly: unknown fields, empty and oversized lists, unidentified securities", () => {
    const propose = createTools(client as unknown as ApiClient, { write: true }).find(
      (t) => t.name === "propose_transactions",
    )!;
    const ok = propose.inputSchema.safeParse(proposal);
    expect(ok.success).toBe(true);
    const bad = (transactions: unknown[]) =>
      propose.inputSchema.safeParse({ transactions }).success;
    const base = proposal.transactions[0]!;
    expect(bad([])).toBe(false);
    expect(bad(Array.from({ length: 101 }, () => base))).toBe(false);
    expect(bad([{ ...base, externalId: "forged" }])).toBe(false);
    expect(bad([{ ...base, taxComponents: { quellensteuer: "1" } }])).toBe(false);
    expect(bad([{ ...base, confidence: 1 }])).toBe(false);
    expect(bad([{ ...base, name: undefined }])).toBe(false);
    // A cash movement needs no instrument.
    expect(
      bad([{ ...base, action: "deposit", name: undefined, quantity: "1", price: "500" }]),
    ).toBe(true);
    expect(propose.inputSchema.safeParse({ ...proposal, portfolioId: "nope" }).success).toBe(false);
    expect(propose.inputSchema.safeParse({ ...proposal, extra: 1 }).success).toBe(false);
  });

  it("returns the draft summary with a note, and surfaces API failures as safe errors", async () => {
    const created = {
      importId: "imp1",
      draftCount: 1,
      alreadyExists: false,
      alreadyConfirmed: false,
      likelyDuplicates: 0,
      portfolioId: null,
      materialized: false,
      transactionIds: [],
      reviewPath: "/transactions/import/imp1",
    };
    const propose = (api: ApiClient) =>
      createTools(api, { write: true }).find((t) => t.name === "propose_transactions")!;

    const out = (await propose(stub(created)).handler(proposal)) as Record<string, unknown>;
    expect(out).toMatchObject({ importId: "imp1", reviewPath: "/transactions/import/imp1" });
    expect(String(out.note)).toMatch(/waits on the review page and is not booked/);
    const written = (await propose(stub({ ...created, materialized: true })).handler(
      proposal,
    )) as Record<string, unknown>;
    expect(String(written.note)).toMatch(/waits in Activity and is not booked/);
    const gone = (await propose(stub({ ...created, alreadyDiscarded: true })).handler(
      proposal,
    )) as Record<string, unknown>;
    expect(String(gone.note)).toMatch(/discarded earlier; nothing new/);

    const again = (await propose(stub({ ...created, alreadyExists: true })).handler(
      proposal,
    )) as Record<string, unknown>;
    expect(String(again.note)).toMatch(/already waiting/);
    const done = (await propose(stub({ ...created, alreadyConfirmed: true })).handler(
      proposal,
    )) as Record<string, unknown>;
    expect(String(done.note)).toMatch(/already confirmed/);

    const failing = {
      proposeTransactions: async () => {
        throw new ApiError(403, '{"error":"read_only_token"}');
      },
    } as unknown as ApiClient;
    expect(await propose(failing).handler(proposal)).toEqual({
      error: "read_only_token",
      status: 403,
    });
  });
});

describe("check_integrity", () => {
  const finding = (i: number) => ({
    rule: "HOLDINGS_SUM",
    scope: `portfolio:${i}`,
    expected: "1",
    actual: "2",
    diff: "1",
    tolerance: "1e-9",
    message: "totalMarketValue differs from the sum of the holdings",
  });
  const withReport = (findings: unknown[], abstentions?: unknown[]) =>
    createTools({
      getIntegrityReport: async () => ({
        checkedAt: "2026-06-30T12:00:00.000Z",
        portfolioCount: 2,
        rulesRun: ["HOLDINGS_SUM"],
        findings,
        ...(abstentions ? { abstentions } : {}),
      }),
    } as unknown as ApiClient).find((t) => t.name === "check_integrity")!;

  it("returns the findings as given, with what ran and a count", async () => {
    const out = (await byName("check_integrity").handler({})) as Record<string, unknown>;
    expect(out).toMatchObject({
      portfolioCount: 1,
      rulesRun: ["NW_SUM_PORTFOLIOS", "HOLDINGS_SUM"],
      findingCount: 1,
      findingsByRule: { NW_SUM_PORTFOLIOS: 1 },
      truncated: false,
    });
    expect((out.findings as unknown[])[0]).toMatchObject({
      rule: "NW_SUM_PORTFOLIOS",
      expected: "1260",
      actual: "1261",
    });
  });

  it("reports no findings as an empty list, with the rules that were checked", async () => {
    const out = (await withReport([]).handler({})) as Record<string, unknown>;
    expect(out).toMatchObject({ findingCount: 0, findings: [], truncated: false });
    expect(out.rulesRun).toEqual(["HOLDINGS_SUM"]);
  });

  it("returns at most 20 findings but counts them all", async () => {
    const out = (await withReport(Array.from({ length: 25 }, (_, i) => finding(i))).handler(
      {},
    )) as { findingCount: number; findings: unknown[]; truncated: boolean };
    expect(out.findingCount).toBe(25);
    expect(out.findings).toHaveLength(20);
    expect(out.truncated).toBe(true);
  });

  it("keeps every broken rule visible when one rule fills the cap", async () => {
    // 25 findings of one rule come first; a later rule's single finding must still be listed,
    // and findingsByRule counts all of them.
    const other = { ...finding(0), rule: "HISTORY_ORDERED", scope: "networth" };
    const out = (await withReport([
      ...Array.from({ length: 25 }, (_, i) => finding(i)),
      other,
    ]).handler({})) as { findings: { rule: string }[]; findingsByRule: Record<string, number> };
    expect(out.findings).toHaveLength(20);
    expect(out.findings.some((f) => f.rule === "HISTORY_ORDERED")).toBe(true);
    expect(out.findingsByRule).toEqual({ HOLDINGS_SUM: 25, HISTORY_ORDERED: 1 });
  });

  it("reports where a rule skipped data, grouped, so no findings is not read as all clear", async () => {
    const out = (await withReport(
      [],
      [
        { rule: "NW_SUM_PORTFOLIOS", scope: "networth", reason: "no_fx_rate" },
        { rule: "CONTRIB_PARITY", scope: "portfolio:a", reason: "currency_mismatch" },
        { rule: "CONTRIB_PARITY", scope: "portfolio:b", reason: "currency_mismatch" },
      ],
    ).handler({})) as { abstentions: unknown };
    expect(out.abstentions).toEqual([
      { rule: "NW_SUM_PORTFOLIOS", reason: "no_fx_rate", scopeCount: 1 },
      { rule: "CONTRIB_PARITY", reason: "currency_mismatch", scopeCount: 2 },
    ]);
  });

  it("says abstentions are unreported (null), not none, when the server omits them", async () => {
    const out = (await withReport([]).handler({})) as { abstentions: unknown };
    expect(out.abstentions).toBeNull();
    const withEmpty = (await withReport([], []).handler({})) as { abstentions: unknown };
    expect(withEmpty.abstentions).toEqual([]);
  });

  it("tells the model a finding is evidence to report, not a verdict to recompute", () => {
    const d = byName("check_integrity").description;
    expect(d).toMatch(/EVIDENCE/);
    expect(d).toMatch(/not a verdict/);
    expect(d).toMatch(/never recompute/i);
  });

  it("does not promise that a rule in rulesRun passed", () => {
    const d = byName("check_integrity").description;
    expect(d).not.toMatch(/every rule in rulesRun holds/i);
    expect(d).toMatch(/no rule reported a mismatch/i);
    expect(d).toMatch(/abstentions/);
    expect(d).toMatch(/NOT known to be consistent/);
  });

  it("turns a failed check into an error code, not a thrown error", async () => {
    const failing = createTools({
      getIntegrityReport: async () => {
        throw new ApiError(502, '{"error":"integrity_collect_failed"}');
      },
    } as unknown as ApiClient).find((t) => t.name === "check_integrity")!;
    expect(await failing.handler({})).toEqual({ error: "integrity_collect_failed", status: 502 });
  });
});

describe("trades, instruments and the other new tools", () => {
  it("get_trades caps the list, filters, sorts newest first and names instruments", async () => {
    const t = byName("get_trades");
    const all = (await t.handler(t.inputSchema.parse({}))) as {
      matching: number;
      omitted: number;
      trades: {
        exitDate: string | null;
        status: string;
        symbol: string | null;
        name: string | null;
      }[];
      totalRealized: string;
    };
    expect(all.matching).toBe(63);
    expect(all.trades).toHaveLength(50);
    expect(all.omitted).toBe(13);
    expect(all.totalRealized).toBe("280");
    expect((all as unknown as { totalsScope: string }).totalsScope).toMatch(
      /ALL trades in the scope/,
    );
    expect(all.trades[0]).toMatchObject({ symbol: "ABC", name: "ABC Corp" });
    // Open trades have no exit date, so they sort by entry date; closed ones newest first.
    const exits = all.trades.map((x) => x.exitDate).filter((d): d is string => Boolean(d));
    expect(exits).toEqual([...exits].sort().reverse());
    // The open trade (entry 2024-01-02) sorts by its entry date: after the 2025 and mid-2024
    // closes, before the 2023 ones.
    expect(all.trades.slice(0, 4).map((x) => x.status)).toEqual([
      "closed",
      "closed",
      "open",
      "closed",
    ]);

    const closed2025 = (await t.handler(
      t.inputSchema.parse({ status: "closed", year: "2025" }),
    )) as {
      matching: number;
    };
    expect(closed2025.matching).toBe(1);
    const open = (await t.handler(t.inputSchema.parse({ status: "open" }))) as { matching: number };
    expect(open.matching).toBe(1);
  });

  it("get_trades projects valuedAtCost on open trades and documents it", async () => {
    expect(byName("get_trades").description).toMatch(/valuedAtCost/);
    const atCostLog = tradeLog();
    atCostLog.trades = [
      {
        ...atCostLog.trades[2]!,
        instrumentId: "i-sbr",
        status: "open",
        exitDate: null,
        valuedAtCost: true,
        unrealizedPnL: "0",
        totalReturn: "84000",
        totalReturnPct: 0.068,
      },
      atCostLog.trades[0]!,
    ];
    const atCostTools = createTools({
      ...client,
      getNetWorthTrades: async () => atCostLog as never,
    });
    const t = atCostTools.find((x) => x.name === "get_trades")!;
    const out = (await t.handler(t.inputSchema.parse({}))) as {
      trades: { status: string; valuedAtCost: boolean; instrumentId: string }[];
    };
    expect(out.trades.find((x) => x.instrumentId === "i-sbr")).toMatchObject({
      status: "open",
      valuedAtCost: true,
    });
    expect(out.trades.find((x) => x.instrumentId === I1)).toMatchObject({
      status: "closed",
      valuedAtCost: false,
    });
  });

  it("get_trades uses the portfolio or the all-portfolios endpoint, with method and basis", async () => {
    calls.length = 0;
    const t = byName("get_trades");
    await t.handler(
      t.inputSchema.parse({ portfolioId: P1, method: "fifo", costBasis: "total_paid" }),
    );
    await t.handler(t.inputSchema.parse({ holderId: H1 }));
    expect(calls).toEqual([
      `getTrades("${P1}","fifo","total_paid")`,
      `getNetWorthTrades(undefined,undefined,"${H1}")`,
    ]);
  });

  it("get_instrument downsamples the history and reports the latest close", async () => {
    const t = createTools(client, { write: true }).find((x) => x.name === "get_instrument")!;
    const out = (await t.handler(t.inputSchema.parse({ instrumentId: I1, range: "5y" }))) as {
      instrument: { name: string };
      totalPoints: number;
      points: unknown[];
      latestClose: { close: string };
      fundamentals: unknown;
    };
    expect(out.instrument.name).toBe("ABC Corp");
    expect(out.totalPoints).toBe(300);
    expect(out.points).toHaveLength(60);
    expect(out.latestClose.close).toBe("399");
    expect(out.fundamentals).toEqual({ peRatio: 21.5 });
  });

  it("get_instrument still answers when fundamentals are refused for a read-only login", async () => {
    const readOnly = createTools(
      {
        getInstrument: client.getInstrument,
        getInstrumentHistory: client.getInstrumentHistory,
        getInstrumentFundamentals: async () => {
          throw new ApiError(403, '{"error":"read_only_token"}');
        },
      } as unknown as ApiClient,
      { write: true },
    );
    const t = readOnly.find((x) => x.name === "get_instrument")!;
    const out = (await t.handler(t.inputSchema.parse({ instrumentId: I1 }))) as {
      fundamentals: unknown;
      fundamentalsNote: string;
      points: unknown[];
    };
    expect(out.fundamentals).toBeNull();
    expect(out.fundamentalsNote).toMatch(/read-only/);
    expect(out.points.length).toBeGreaterThan(0);
  });

  it("get_instrument does not even ask for fundamentals without a write-scoped login", async () => {
    calls.length = 0;
    const t = byName("get_instrument"); // createTools(client): read-only
    const out = (await t.handler(t.inputSchema.parse({ instrumentId: I1 }))) as {
      fundamentals: unknown;
      fundamentalsNote: string;
    };
    expect(out.fundamentals).toBeNull();
    expect(out.fundamentalsNote).toMatch(/read-only/);
    expect(calls.some((c) => c.startsWith("getInstrumentFundamentals"))).toBe(false);
  });

  it("get_instrument rejects an unknown range and a malformed id", () => {
    const schema = byName("get_instrument").inputSchema;
    expect(schema.safeParse({ instrumentId: I1, range: "forever" }).success).toBe(false);
    expect(schema.safeParse({ instrumentId: "../x" }).success).toBe(false);
  });

  it("list_imports returns the newest 20 without document links or filenames", async () => {
    const t = byName("list_imports");
    const out = (await t.handler(t.inputSchema.parse({}))) as {
      total: number;
      omitted: number;
      imports: { id: string }[];
      unmappedEventTypes: unknown[];
    };
    expect(out.total).toBe(25);
    expect(out.omitted).toBe(5);
    expect(out.imports).toHaveLength(20);
    expect(out.imports[0]!.id).toBe("imp24");
    expect(JSON.stringify(out)).not.toMatch(/secret\.example|DE8937|statement-/);
    // Unmapped event types: counts only, never the raw sample (a counterparty name, broker amounts).
    expect(out.unmappedEventTypes).toEqual([
      { eventType: "p2p_transfer", code: "unmapped_event_type", count: 3, lastSeen: "2026-01-02" },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/Erika|12\.5/);
  });

  it("get_anomalies reports how many it left out", async () => {
    const many = createTools({
      getNetworthAnomalies: async () => ({
        anomalies: Array.from({ length: 60 }, () => ({
          code: "zero_price",
          severity: "warning",
          scope: "transaction",
        })),
      }),
    } as unknown as ApiClient);
    const t = many.find((x) => x.name === "get_anomalies")!;
    const out = (await t.handler({})) as { count: number; omitted: number; anomalies: unknown[] };
    expect(out).toMatchObject({ count: 60, omitted: 10 });
    expect(out.anomalies).toHaveLength(50);
  });

  it("get_anomalies keeps reporting a dismissed gap: dismissal only hides it in the web", async () => {
    const tools = createTools({
      getNetworthAnomalies: async () => ({
        anomalies: [
          { code: "reconciliation_gap", severity: "warning", scope: "portfolio", dismissed: true },
        ],
      }),
    } as unknown as ApiClient);
    const t = tools.find((x) => x.name === "get_anomalies")!;
    const out = (await t.handler({})) as { count: number; anomalies: unknown[] };
    expect(out.count).toBe(1);
    expect(out.anomalies).toEqual([expect.objectContaining({ dismissed: true })]);
  });

  it("list_imports says when the unmapped event types could not be read", async () => {
    const failing = createTools({
      listImports: async () => [],
      getUnmappedEventTypes: async () => {
        throw new Error("boom");
      },
    } as unknown as ApiClient);
    const t = failing.find((x) => x.name === "list_imports")!;
    const out = (await t.handler({})) as { unmappedNote?: string; unmappedEventTypes: unknown[] };
    expect(out.unmappedNote).toBe("could not be read");
    expect(out.unmappedEventTypes).toEqual([]);
  });

  it("get_loans never returns the financing contract number", async () => {
    const t = byName("get_loans");
    const out = (await t.handler(t.inputSchema.parse({ portfolioId: P1 }))) as {
      loanId: string;
    }[];
    expect(out[0]!.loanId).toBe("l1");
    expect(JSON.stringify(out)).not.toMatch(/AGR-0012345|contractNo/);
  });

  it("get_anomalies and get_savings_plans pick the portfolio or aggregate endpoint", async () => {
    calls.length = 0;
    await byName("get_anomalies").handler({ portfolioId: P1 });
    await byName("get_anomalies").handler({});
    await byName("get_savings_plans").handler({ portfolioId: P1 });
    await byName("get_savings_plans").handler({ holderId: H1 });
    expect(calls).toEqual([
      `getAnomalies("${P1}")`,
      "getNetworthAnomalies()",
      `getPortfolioSparplan("${P1}")`,
      `getSparplan("${H1}")`,
    ]);
  });

  it("get_income lists a year's events only for the all-portfolios scope", async () => {
    calls.length = 0;
    const t = byName("get_income");
    await t.handler(t.inputSchema.parse({ eventsYear: 2025 }));
    expect(t.inputSchema.safeParse({ portfolioId: P1, eventsYear: 2025 }).success).toBe(false);
    await t.handler(t.inputSchema.parse({ portfolioId: P1 }));
    expect(calls).toEqual(["getIncomeEventsByYear(2025,undefined)", `getPortfolioIncome("${P1}")`]);
  });

  it("search_transactions labels rows with the instrument symbol and name, without extra lookups", async () => {
    calls.length = 0;
    const t = byName("search_transactions");
    const out = (await t.handler(t.inputSchema.parse({ portfolioId: P1 }))) as {
      rows: { instrument: { symbol: string; name: string } | null }[];
    };
    expect(out.rows[0]!.instrument).toEqual({ symbol: "ABC", name: "ABC Corp" });
    expect(calls.some((c) => c.startsWith("getInstrument("))).toBe(false);
  });
});

import { ApiError, type ApiClient } from "@portfolio/api-client";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createTools,
  GLOSSARY,
  isSensitiveKey,
  PLAYBOOKS,
  stripSensitive,
  toJsonSchema,
} from "../src/index.js";
import { downsample } from "../src/compact.js";
import { TAX_CONCEPTS, TAX_CONCEPT_TEXT } from "../src/tax-concepts.js";
import {
  P1,
  H1,
  I1,
  holding,
  summary,
  calls,
  client,
  tools,
  byName,
  inputs,
  keysDeep,
} from "./tools-fixtures.js";

describe("ai-tools", () => {
  it("exposes the documented read-only tool set", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(
      Object.keys(inputs)
        .filter((n) => !n.includes("#"))
        .sort(),
    );
    for (const t of tools) expect(t.description.length).toBeGreaterThan(20);
  });

  it("marks only instrument history and resolution as open world", () => {
    for (const write of [false, true]) {
      expect(
        createTools(client, { write })
          .filter((t) => t.openWorld)
          .map((t) => t.name)
          .sort(),
      ).toEqual(["get_instrument", "resolve_instrument"]);
    }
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

  it.each([
    [{}, "getNetworthFees(undefined,undefined)", "7"],
    [{ holderId: H1, year: 2025 }, `getNetworthFees("${H1}",2025)`, "7"],
    [{ portfolioId: P1, year: 2025 }, `getPortfolioFees("${P1}",2025)`, "3"],
    [{ portfolioId: P1, holderId: H1, year: 2025 }, `getPortfolioFees("${P1}",2025)`, "3"],
  ] as const)("get_fees forwards %j to the matching client method", async (input, call, total) => {
    calls.length = 0;
    const t = byName("get_fees");
    expect(await t.handler(t.inputSchema.parse(input))).toEqual({ total: { total } });
    expect(calls).toEqual([call]);
  });

  it.each([
    { portfolioId: "not-a-guid" },
    { holderId: "not-a-guid" },
    { year: 1999 },
    { year: 2101 },
    { year: 2025.5 },
  ])("get_fees rejects invalid input %j", (input) => {
    expect(byName("get_fees").inputSchema.safeParse(input).success).toBe(false);
  });

  it("get_fees describes the report's currencies, scope and disclosures", () => {
    const d = byName("get_fees").description;
    expect(d).toMatch(/`currency`.*display currency.*portfolio's base currency/);
    expect(d).toMatch(/`byCurrency`.*transaction's own currency/);
    expect(d).toMatch(/Tax is excluded/);
    expect(d).toMatch(/`tradingCostShare` is a fraction, null when nothing was traded/);
    expect(d).toMatch(/`year` filters `byPortfolio`, `byInstrument` and `byCurrency`/);
    expect(d).toMatch(/`total`, `traded`, `byYear` and `fxMissingCurrencies` remain lifetime/);
    expect(d).toMatch(/For one year's figures, read its `byYear` row/);
    expect(d).toMatch(/`notIncluded` lists costs Pocket cannot see and never estimate them/);
    expect(d).toMatch(
      /Disclose `fxMissingCurrencies` and entries flagged `byCurrency\[\]\.fxMissing`/,
    );
  });

  it("get_tax_year_summary states what the model has to disclose", () => {
    const d = byName("get_tax_year_summary").description;
    expect(d).toMatch(/decimal strings in `currency`.*not necessarily EUR/);
    expect(d).toMatch(/`filing` figures by their meaning/);
    expect(d).toMatch(/Jahressteuerbescheinigung is authoritative/);
    expect(d).toMatch(/`withheld\.transactions\.notItemised`/);
    expect(d).toMatch(/`withheldVsEstimated\.includesNotItemised`/);
    expect(d).toMatch(/`estimatedTax\.split: null`.*own rate.*custom_rate.*no parts/);
    expect(d).toMatch(/Read `basis`.*holder settings, Teilfreistellung rates and FX rate/);
    expect(d).toMatch(/`summary: null`; use get_tax_summary/);
    expect(d).toMatch(/`fxMissingCurrencies` when non-empty/);
    expect(d).toMatch(/Not tax advice/);
    expect(PLAYBOOKS.taxYearCheck.steps).toContain("get_tax_year_summary");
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
    ["get_tax_year_summary", "holderId"],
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
    calls.length = 0;
    const yearSummary = byName("get_tax_year_summary");
    await yearSummary.handler(yearSummary.inputSchema.parse({ year: 2025, holderId: H1 }));
    await yearSummary.handler(yearSummary.inputSchema.parse({}));
    expect(calls).toEqual([
      `getNetworthTaxSummary(2025,"${H1}")`,
      "getNetworthTaxSummary(undefined,undefined)",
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

  it("get_tax_year_summary's holderId description names no portfolioId input", () => {
    const schema = toJsonSchema(byName("get_tax_year_summary"));
    const holderId = (schema.properties as Record<string, { description?: string }>).holderId;
    expect(holderId?.description).toBe("Account holder id; omit for everyone");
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

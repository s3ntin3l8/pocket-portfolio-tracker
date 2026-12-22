import { ApiError, type ApiClient } from "@portfolio/api-client";
import { describe, expect, it } from "vitest";
import { createTools, toJsonSchema } from "../src/index.js";
import { P1, H1, I1, tradeLog, calls, client, byName } from "./tools-fixtures.js";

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

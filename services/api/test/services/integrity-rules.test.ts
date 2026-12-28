import { describe, it, expect } from "vitest";
import {
  checkIntegrity,
  runIntegrity,
  type IntegrityBodies,
  type ParityBodies,
  type RuleId,
  type TaxYearBodies,
  type ValuationBody,
} from "../../src/services/integrity/index.js";

// Each rule must be able to fail: start from a consistent set of bodies (the numbers of the
// eur-basic ledger) and break one thing at a time.

function valuation(): ValuationBody {
  return {
    displayCurrency: "EUR",
    netWorth: "1260",
    totalCost: "960",
    totalMarketValue: "1260",
    totalUnrealizedPnL: "300",
    totalRealizedPnL: "140",
    totalIncome: "30",
    totalLiabilities: "0",
    cashTracked: false,
    cashDisplay: {},
    fxMissingCurrencies: [],
    holdings: [
      {
        instrumentId: "i1",
        currency: "EUR",
        costCurrency: "EUR",
        marketValueDisplay: "1260",
        costBasisDisplay: "960",
        unrealizedPnLDisplay: "300",
      },
    ],
    gain: {
      value: "1260",
      costOfOpen: "960",
      netContributed: "960",
      unrealized: "300",
      realized: "140",
      income: "30",
    },
  };
}

function parity(): ParityBodies {
  return {
    contributions: { displayCurrency: "EUR", netContributed: "960" },
    trades: { displayCurrency: "EUR", totalRealized: "140" },
    income: { displayCurrency: "EUR", lifetimeTotal: "30" },
    anomalies: { anomalies: [{ code: "zero_price", transactionId: "t1" }] },
    // Invested 1,005 on 1,000 traded and proceeds 1,196 on 1,200: 5 + 4 of order fees.
    fees: {
      currency: "EUR",
      total: { order: "9", savingsPlan: "0", total: "9" },
      traded: { buys: "1000", sells: "1200" },
    },
    txSummary: { totalInvested: "1005", totalProceeds: "1196" },
  };
}

// The de-tax-summary ledger's figures (see test/integrity/ledgers/de-tax-summary.ts).
function taxYear(): TaxYearBodies {
  return {
    year: 2025,
    tax: [
      {
        holder: { id: "h1" },
        allowanceUsage: {
          estimatedTax: "89.73",
          usedYtd: "200.00",
          foreignTaxCredit: "50.00",
          stockPot: { netGainLoss: "-100.00" },
          generalPot: { netGainLoss: "740.22" },
        },
      },
    ],
    summary: [
      {
        holder: { id: "h1" },
        summary: {
          disposals: {
            stock: { afterPartialExemption: { net: "-100.00" } },
            general: { afterPartialExemption: { net: "40.00" } },
          },
          income: { totalAfterPartialExemption: "675.00" },
          vorabpauschale: { netAfterPartialExemption: "25.22" },
          pots: { stock: { net: "-100.00" }, general: { net: "740.22" } },
          foreignTax: { credited: "50.00" },
          estimatedTax: {
            total: "89.73",
            abgeltungsteuer: "85.06",
            solidaritaetszuschlag: "4.67",
            kirchensteuer: "0.00",
          },
        },
      },
    ],
  };
}

function bodies(): IntegrityBodies {
  return {
    tax: [taxYear()],
    // Sums to the parity bodies below (960 contributed, 30 income, 9 fees), year-end net worth
    // on the last history point of 2026, and 2025's tax the holder's 89.73.
    years: {
      currency: "EUR",
      years: [
        {
          year: 2025,
          netContributed: "900",
          income: { net: "10" },
          fees: { total: "4" },
          tax: { estimated: "89.73", allowanceUsed: "200.00" },
          netWorthYearEnd: null,
        },
        {
          year: 2026,
          netContributed: "60",
          income: { net: "20" },
          fees: { total: "5" },
          tax: { estimated: "0.00" },
          netWorthYearEnd: { value: "1260", date: "2026-06-30" },
        },
      ],
    },
    networth: {
      ...valuation(),
      asOf: "2026-06-30T12:00:00.000Z",
      byPortfolio: [{ portfolioId: "p1", netWorth: "1260", holdings: valuation().holdings }],
    },
    networthParity: parity(),
    networthHistory: [
      { date: "2026-06-29", netWorth: "1200", marketValue: "1200" },
      { date: "2026-06-30", netWorth: "1260", marketValue: "1260" },
    ],
    // The insights-series ledger's figures (see test/integrity/ledgers/insights-series.ts).
    insights: {
      drawdown: {
        maxDrawdownPct: "-0.2",
        currentDrawdownPct: "-0.01",
        troughDate: "2026-02-17",
        underwater: [
          { date: "2026-01-31", pct: "0" },
          { date: "2026-02-17", pct: "-0.2" },
          { date: "2026-02-28", pct: "-0.1" },
          { date: "2026-04-15", pct: "-0.01" },
        ],
      },
      streaks: {
        positiveMonths: 2,
        negativeMonths: 1,
        totalMonths: 3,
        bestMonth: { date: "2026-04", returnPct: "0.1" },
        worstMonth: { date: "2026-02", returnPct: "-0.01" },
        months: [
          { month: "2026-02", returnPct: "-0.01" },
          { month: "2026-03", returnPct: "0.08" },
          { month: "2026-04", returnPct: "0.1" },
        ],
      },
      benchmark: { activeReturn: "0.13112", portfolioReturn: "0.17612", benchmarkReturn: "0.045" },
    },
    portfolios: [
      {
        id: "p1",
        summary: valuation(),
        parity: parity(),
        history: [
          { date: "2026-06-29", netWorth: "1200", marketValue: "1200" },
          { date: "2026-06-30", netWorth: "1260", marketValue: "1260" },
        ],
      },
    ],
    fxToDisplay: {},
  };
}

const rules = (b: IntegrityBodies): RuleId[] => checkIntegrity(b).map((f) => f.rule);

describe("integrity rules", () => {
  it("report nothing on consistent bodies", () => {
    expect(checkIntegrity(bodies())).toEqual([]);
  });

  it("NW_SUM_PORTFOLIOS: networth differs from the summed portfolios", () => {
    const b = bodies();
    b.networth.netWorth = "1261";
    const f = checkIntegrity(b).find((x) => x.rule === "NW_SUM_PORTFOLIOS");
    expect(f).toMatchObject({ scope: "networth", expected: "1260", actual: "1261", diff: "1" });
  });

  it("NW_SUM_PORTFOLIOS: converts a foreign-currency portfolio at today's rate", () => {
    const b = bodies();
    b.portfolios.push({
      id: "p2",
      summary: { ...valuation(), displayCurrency: "USD", netWorth: "100" },
      parity: parity(),
      history: null,
    });
    b.fxToDisplay = { USD: "0.9" };
    b.networth.netWorth = "1350"; // 1260 + 100 × 0.9
    expect(rules(b)).not.toContain("NW_SUM_PORTFOLIOS");
    b.networth.netWorth = "1360"; // as if 1 USD = 1 EUR
    expect(rules(b)).toContain("NW_SUM_PORTFOLIOS");
  });

  it("NW_SUM_PORTFOLIOS: abstains when a currency has no rate (the app excludes it too)", () => {
    const b = bodies();
    b.portfolios.push({
      id: "p2",
      summary: { ...valuation(), displayCurrency: "CAD", netWorth: "100" },
      parity: parity(),
      history: null,
    });
    b.fxToDisplay = { CAD: null };
    b.networth.netWorth = "5";
    expect(rules(b)).not.toContain("NW_SUM_PORTFOLIOS");
  });

  it("GAIN_MATCHES_TOTALS: a gain field drifts from the response's own total", () => {
    const b = bodies();
    b.portfolios[0]!.summary.gain!.costOfOpen = "961";
    const f = checkIntegrity(b).find((x) => x.rule === "GAIN_MATCHES_TOTALS");
    expect(f).toMatchObject({ scope: "portfolio:p1", expected: "960", actual: "961" });
  });

  it("HOLDINGS_SUM: a total is not the sum of its holdings", () => {
    const b = bodies();
    b.networth.totalMarketValue = "1300";
    expect(rules(b)).toContain("HOLDINGS_SUM");
  });

  it("HOLDINGS_SUM: an fxMissing holding is out of every total", () => {
    const b = bodies();
    for (const v of [b.networth, b.portfolios[0]!.summary]) {
      v.fxMissingCurrencies = ["CAD"];
      // The same row in the merge and in its depot (BY_PORTFOLIO_SUMS needs both).
      const depotRows =
        v === b.networth ? [v.holdings, b.networth.byPortfolio![0]!.holdings] : [v.holdings];
      for (const rows of depotRows)
        rows.push({
          instrumentId: "i2",
          currency: "CAD",
          costCurrency: "CAD",
          marketValueDisplay: null,
          costBasisDisplay: "30",
          unrealizedPnLDisplay: null,
          fxMissing: true,
        });
    }
    expect(checkIntegrity(b)).toEqual([]);
  });

  it("HOLDINGS_SUM: a merged holding flagged fxMissing that still carries value is counted", () => {
    // aggregatePortfolios OR-merges fxMissing but sums display values: one depot could convert.
    const b = bodies();
    b.networth.holdings[0]!.fxMissing = true;
    b.networth.fxMissingCurrencies = ["EUR"];
    expect(rules(b)).not.toContain("HOLDINGS_SUM");
  });

  it("NW_COMPOSITION: counted cash is missing from net worth", () => {
    const b = bodies();
    b.networth.cashTracked = true;
    b.networth.cashDisplay = { EUR: "50" };
    expect(rules(b)).toContain("NW_COMPOSITION");
  });

  it("NW_COMPOSITION: liabilities are subtracted", () => {
    const b = bodies();
    b.portfolios[0]!.summary.totalLiabilities = "10";
    expect(rules(b)).toContain("NW_COMPOSITION");
  });

  it("FX_MISSING_DISCLOSED: a flagged holding with an empty list, or the wrong currency", () => {
    const b = bodies();
    b.networth.holdings[0]!.fxMissing = true;
    expect(rules(b)).toContain("FX_MISSING_DISCLOSED");
    b.networth.fxMissingCurrencies = ["USD"];
    expect(rules(b)).toContain("FX_MISSING_DISCLOSED");
    b.networth.fxMissingCurrencies = ["EUR"];
    expect(rules(b)).not.toContain("FX_MISSING_DISCLOSED");
  });

  it("FX_MISSING_DISCLOSED: a costCurrencyMixed fxMissing row is skipped (#1302)", () => {
    const b = bodies();
    b.networth.holdings[0]!.fxMissing = true;
    b.networth.fxMissingCurrencies = ["USD"];
    expect(rules(b)).toContain("FX_MISSING_DISCLOSED");
    b.networth.holdings[0]!.costCurrencyMixed = true;
    b.networth.holdings[0]!.costCurrency = null;
    expect(rules(b)).not.toContain("FX_MISSING_DISCLOSED");
  });

  it("VALUED_AT_COST_NO_GAIN: a valued-at-cost holding reports a gain", () => {
    const b = bodies();
    b.networth.holdings[0]!.valuedAtCost = true;
    expect(rules(b)).toContain("VALUED_AT_COST_NO_GAIN");
    b.networth.holdings[0]!.unrealizedPnLDisplay = null;
    expect(rules(b)).not.toContain("VALUED_AT_COST_NO_GAIN");
  });

  it("CONTRIB_PARITY: the contributions page differs from gain.netContributed", () => {
    const b = bodies();
    b.portfolios[0]!.parity.contributions.netContributed = "961";
    const f = checkIntegrity(b).find((x) => x.rule === "CONTRIB_PARITY");
    expect(f).toMatchObject({ scope: "portfolio:p1", expected: "960", actual: "961" });
  });

  it("CONTRIB_PARITY / REALIZED_PARITY: abstain when the endpoint is in another currency", () => {
    const b = bodies();
    b.networthParity.contributions = { displayCurrency: "USD", netContributed: "1" };
    b.networthParity.trades = { displayCurrency: "USD", totalRealized: "1" };
    expect(rules(b)).not.toContain("CONTRIB_PARITY");
    expect(rules(b)).not.toContain("REALIZED_PARITY");
  });

  it("INCOME_PARITY: the Income page's lifetime total differs from the valuation's income", () => {
    const b = bodies();
    b.networthParity.income.lifetimeTotal = "18"; // e.g. interest and a tax debit left out (#1167)
    const f = checkIntegrity(b).find((x) => x.rule === "INCOME_PARITY");
    expect(f).toMatchObject({ scope: "networth", expected: "30", actual: "18" });
  });

  it("INCOME_PARITY: abstains when the endpoint is in another currency", () => {
    const b = bodies();
    b.networthParity.income = { displayCurrency: "USD", lifetimeTotal: "1" };
    expect(rules(b)).not.toContain("INCOME_PARITY");
    expect(runIntegrity(b).abstentions).toContainEqual({
      rule: "INCOME_PARITY",
      scope: "networth",
      reason: "currency_mismatch",
    });
  });

  it("REALIZED_PARITY: the trade log's realized total differs from the valuation's", () => {
    const b = bodies();
    b.networthParity.trades.totalRealized = "139";
    const f = checkIntegrity(b).find((x) => x.rule === "REALIZED_PARITY");
    expect(f).toMatchObject({ scope: "networth", expected: "140", actual: "139" });
  });

  it("ANOMALY_UNION: a portfolio anomaly missing from, or extra in, the aggregate", () => {
    const missing = bodies();
    missing.networthParity.anomalies.anomalies = [];
    expect(rules(missing)).toContain("ANOMALY_UNION");

    const extra = bodies();
    extra.networthParity.anomalies.anomalies.push({ code: "oversell", transactionId: "t9" });
    const f = checkIntegrity(extra).find((x) => x.rule === "ANOMALY_UNION");
    expect(f).toMatchObject({ scope: "networth", diff: "0 missing, 1 extra" });
  });

  it("ANOMALY_UNION: order and duplicates across portfolios do not matter", () => {
    const b = bodies();
    b.portfolios.push({ id: "p2", summary: valuation(), parity: parity(), history: null });
    b.portfolios[1]!.parity.anomalies.anomalies.push({ code: "oversell", transactionId: "t2" });
    b.networthParity.anomalies.anomalies = [
      { code: "oversell", transactionId: "t2" },
      { code: "zero_price", transactionId: "t1" },
    ];
    expect(rules(b)).not.toContain("ANOMALY_UNION");
  });

  it("ANOMALY_UNION: same-code anomalies that differ only in meta are kept apart", () => {
    // e.g. negative_cash per currency: dropping one of the two in the aggregate must be seen.
    const two = [
      { code: "negative_cash", meta: { currency: "EUR" } },
      { code: "negative_cash", meta: { currency: "USD" } },
    ];
    const b = bodies();
    b.portfolios[0]!.parity.anomalies.anomalies = two;
    b.networthParity.anomalies.anomalies = [two[0]!];
    const f = checkIntegrity(b).find((x) => x.rule === "ANOMALY_UNION");
    expect(f).toMatchObject({ diff: "1 missing, 0 extra" });
    // ... and meta key order is not part of the identity.
    b.networthParity.anomalies.anomalies = [
      { code: "negative_cash", meta: { currency: "EUR" } },
      { code: "negative_cash", meta: { currency: "USD" } },
    ];
    b.portfolios[0]!.parity.anomalies.anomalies = [
      { code: "negative_cash", meta: { currency: "USD" } },
      { code: "negative_cash", meta: { currency: "EUR" } },
    ];
    expect(rules(b)).not.toContain("ANOMALY_UNION");
  });

  it("HISTORY_ORDERED: a duplicate or out-of-order date, in the aggregate or one portfolio", () => {
    const dup = bodies();
    dup.networthHistory.push({ date: "2026-06-30", netWorth: "1", marketValue: "1" });
    const f = checkIntegrity(dup).find((x) => x.rule === "HISTORY_ORDERED");
    expect(f).toMatchObject({ scope: "networth", actual: "2026-06-30" });

    const back = bodies();
    back.portfolios[0]!.history![0] = { date: "2026-07-01", netWorth: "1", marketValue: "1" };
    expect(checkIntegrity(back).find((x) => x.rule === "HISTORY_ORDERED")).toMatchObject({
      scope: "portfolio:p1",
    });
  });

  it("HISTORY_SUMS_PORTFOLIOS: the aggregate differs from the sum of the portfolio series", () => {
    const b = bodies();
    b.networthHistory[1]!.netWorth = "1261";
    const f = checkIntegrity(b).find((x) => x.rule === "HISTORY_SUMS_PORTFOLIOS");
    expect(f).toMatchObject({ expected: "1260", actual: "1261", diff: "1" });
    expect(f!.message).toContain("2026-06-30");
  });

  it("HISTORY_SUMS_PORTFOLIOS: a portfolio counts from the date it first has a snapshot", () => {
    const b = bodies();
    b.portfolios.push({
      id: "p2",
      summary: valuation(),
      parity: parity(),
      history: [{ date: "2026-06-30", netWorth: "500", marketValue: "500" }],
    });
    b.networthHistory[1]!.netWorth = "1760"; // 1260 + 500 on the 30th only
    b.networthHistory[1]!.marketValue = "1760";
    expect(rules(b)).not.toContain("HISTORY_SUMS_PORTFOLIOS");
    b.networthHistory[0]!.netWorth = "1700"; // as if p2 also counted on the 29th
    expect(rules(b)).toContain("HISTORY_SUMS_PORTFOLIOS");
  });

  it("HISTORY_SUMS_PORTFOLIOS: a gap carries the portfolio's last netWorth forward, not a dip (#1172)", () => {
    // p2 has a row on the 29th only; on the 30th it has none, so its 500 is carried and the
    // aggregate is 1260 + 500. p1 has not started on the 29th, so it is not part of that point.
    const b = bodies();
    b.portfolios.push({
      id: "p2",
      summary: valuation(),
      parity: parity(),
      history: [{ date: "2026-06-29", netWorth: "500", marketValue: "500" }],
    });
    b.portfolios[0]!.history = [{ date: "2026-06-30", netWorth: "1260", marketValue: "1260" }];
    b.networthHistory = [
      { date: "2026-06-29", netWorth: "500", marketValue: "500" },
      { date: "2026-06-30", netWorth: "1760", marketValue: "1760" },
    ];
    b.networthHistory[1]!.netWorthCarried = true; // p2 was carried on the 30th
    expect(rules(b)).not.toContain("HISTORY_SUMS_PORTFOLIOS");
    b.networthHistory[1]!.netWorth = "1260"; // the old behaviour: the skipped portfolio drops out
    expect(rules(b)).toContain("HISTORY_SUMS_PORTFOLIOS");
  });

  it("HISTORY_SUMS_PORTFOLIOS: the carried flag must mark exactly the carried dates", () => {
    const b = bodies();
    b.portfolios.push({
      id: "p2",
      summary: valuation(),
      parity: parity(),
      history: [{ date: "2026-06-29", netWorth: "500", marketValue: "500" }],
    });
    b.portfolios[0]!.history = [{ date: "2026-06-30", netWorth: "1260", marketValue: "1260" }];
    b.networthHistory = [
      { date: "2026-06-29", netWorth: "500", marketValue: "500" },
      { date: "2026-06-30", netWorth: "1760", marketValue: "1760" },
    ];
    const missing = checkIntegrity(b).find((x) => x.rule === "HISTORY_SUMS_PORTFOLIOS");
    expect(missing).toMatchObject({ expected: "netWorthCarried", actual: "no netWorthCarried" });
    b.networthHistory[1]!.netWorthCarried = true;
    b.networthHistory[0]!.netWorthCarried = true; // flagged although nothing was carried
    const extra = checkIntegrity(b).find((x) => x.rule === "HISTORY_SUMS_PORTFOLIOS");
    expect(extra).toMatchObject({ expected: "no netWorthCarried", actual: "netWorthCarried" });
  });

  it("HISTORY_SUMS_PORTFOLIOS: a date only one side has is a finding", () => {
    const b = bodies();
    b.networthHistory.pop();
    const f = checkIntegrity(b).find((x) => x.rule === "HISTORY_SUMS_PORTFOLIOS");
    expect(f).toMatchObject({ expected: "a point", actual: "no point" });
  });

  it("HISTORY_SUMS_PORTFOLIOS: abstains with a foreign-currency portfolio or an uncollected series", () => {
    const foreign = bodies();
    foreign.portfolios[0]!.summary.displayCurrency = "USD";
    foreign.networthHistory[1]!.netWorth = "1";
    expect(rules(foreign)).not.toContain("HISTORY_SUMS_PORTFOLIOS");

    const missing = bodies();
    missing.portfolios[0]!.history = null;
    missing.networthHistory[1]!.netWorth = "1";
    expect(rules(missing)).not.toContain("HISTORY_SUMS_PORTFOLIOS");
  });

  it("HISTORY_SUMS_PORTFOLIOS: lists the first five differing dates in full, then a count of the rest", () => {
    const b = bodies();
    const dates = Array.from({ length: 9 }, (_, i) => `2026-05-${String(i + 10)}`);
    b.networthHistory = dates.map((date) => ({ date, netWorth: "1", marketValue: "1" }));
    b.portfolios[0]!.history = dates.map((date) => ({ date, netWorth: "2", marketValue: "2" }));
    const hist = checkIntegrity(b).filter((x) => x.rule === "HISTORY_SUMS_PORTFOLIOS");
    // 5 listed dates, then the count of the other 4 dates.
    expect(hist).toHaveLength(6);
    expect(hist.at(-1)!.actual).toBe("4 more date(s) differ");
  });

  it("BY_PORTFOLIO_SUMS: networth differs from the sum of its byPortfolio entries", () => {
    const b = bodies();
    b.networth.byPortfolio![0]!.netWorth = "1250";
    const f = checkIntegrity(b).find((x) => x.rule === "BY_PORTFOLIO_SUMS");
    expect(f).toMatchObject({ scope: "networth", expected: "1250", actual: "1260", diff: "10" });
  });

  it("BY_PORTFOLIO_SUMS: per instrument the depots' market values sum to the merged row", () => {
    const b = bodies();
    // Split the one holding over two depots: 1000 + 260 = the merged 1260.
    const row = (mv: string | null) => ({ ...valuation().holdings[0]!, marketValueDisplay: mv });
    b.networth.byPortfolio = [
      { portfolioId: "p1", netWorth: "1000", holdings: [row("1000")] },
      { portfolioId: "p2", netWorth: "260", holdings: [row("260")] },
    ];
    expect(rules(b)).not.toContain("BY_PORTFOLIO_SUMS");
    b.networth.byPortfolio[1]!.holdings = [row("250")];
    const f = checkIntegrity(b).find((x) => x.rule === "BY_PORTFOLIO_SUMS");
    expect(f).toMatchObject({ expected: "1250", actual: "1260" });
    expect(f!.message).toContain("i1");
  });

  it("BY_PORTFOLIO_SUMS: a depot without an FX rate is null-skipped, not counted 1:1", () => {
    const b = bodies();
    const row = (mv: string | null, fxMissing?: boolean) => ({
      ...valuation().holdings[0]!,
      marketValueDisplay: mv,
      ...(fxMissing ? { fxMissing } : {}),
    });
    b.networth.byPortfolio = [
      { portfolioId: "p1", netWorth: "1260", holdings: [row("1260")] },
      { portfolioId: "p2", netWorth: "0", holdings: [row(null, true)] },
    ];
    expect(rules(b)).not.toContain("BY_PORTFOLIO_SUMS");
    // Every depot null but the merged row valued: they disagree on whether it has a value.
    b.networth.byPortfolio[0]!.holdings = [row(null, true)];
    b.networth.byPortfolio[0]!.netWorth = "1260";
    expect(rules(b)).toContain("BY_PORTFOLIO_SUMS");
    // All null on both sides is consistent.
    b.networth.holdings[0]!.marketValueDisplay = null;
    const byp = checkIntegrity(b).filter((x) => x.rule === "BY_PORTFOLIO_SUMS");
    expect(byp).toEqual([]);
  });

  it("BY_PORTFOLIO_SUMS: an instrument on one side only is a finding", () => {
    const b = bodies();
    b.networth.byPortfolio![0]!.holdings = [];
    expect(checkIntegrity(b).find((x) => x.rule === "BY_PORTFOLIO_SUMS")?.message).toContain(
      "holdings but in no byPortfolio entry",
    );
    const extra = bodies();
    extra.networth.byPortfolio![0]!.holdings.push({
      ...valuation().holdings[0]!,
      instrumentId: "i9",
      marketValueDisplay: "0",
    });
    expect(checkIntegrity(extra).find((x) => x.rule === "BY_PORTFOLIO_SUMS")?.message).toContain(
      "byPortfolio but not in holdings",
    );
  });

  it("BY_PORTFOLIO_SUMS: abstains when the response carries no byPortfolio", () => {
    const b = bodies();
    delete b.networth.byPortfolio;
    const { findings, abstentions } = runIntegrity(b);
    expect(findings).toEqual([]);
    expect(abstentions).toEqual([
      { rule: "BY_PORTFOLIO_SUMS", scope: "networth", reason: "not_available" },
    ]);
  });

  it("reports no abstentions when every rule could compare everything", () => {
    expect(runIntegrity(bodies()).abstentions).toEqual([]);
  });

  it("an abstention is reported, not hidden: no FX rate, another currency, uncollected history", () => {
    const b = bodies();
    b.portfolios.push({
      id: "p2",
      summary: { ...valuation(), displayCurrency: "CAD" },
      parity: {
        ...parity(),
        contributions: { displayCurrency: "EUR", netContributed: "1" }, // not CAD: not comparable
        trades: { displayCurrency: "EUR", totalRealized: "1" },
        income: { displayCurrency: "EUR", lifetimeTotal: "1" },
      },
      history: null,
    });
    b.fxToDisplay = { CAD: null };
    const { findings, abstentions } = runIntegrity(b);
    expect(findings).toEqual([]);
    expect(abstentions).toEqual(
      expect.arrayContaining([
        { rule: "NW_SUM_PORTFOLIOS", scope: "networth", reason: "no_fx_rate" },
        { rule: "CONTRIB_PARITY", scope: "portfolio:p2", reason: "currency_mismatch" },
        { rule: "REALIZED_PARITY", scope: "portfolio:p2", reason: "currency_mismatch" },
        { rule: "INCOME_PARITY", scope: "portfolio:p2", reason: "currency_mismatch" },
        // The foreign currency, not the (consequent) missing series, is the reason given: by
        // both history rules, so one cause is not explained two ways.
        { rule: "HISTORY_SUMS_PORTFOLIOS", scope: "networth", reason: "foreign_currency" },
        { rule: "HISTORY_ORDERED", scope: "portfolio:p2", reason: "foreign_currency" },
      ]),
    );
  });

  it("an uncollected series in an all-display-currency account is its own reason", () => {
    const b = bodies();
    b.portfolios[0]!.history = null;
    expect(runIntegrity(b).abstentions).toEqual([
      { rule: "HISTORY_ORDERED", scope: "portfolio:p1", reason: "history_not_collected" },
      { rule: "HISTORY_SUMS_PORTFOLIOS", scope: "networth", reason: "history_not_collected" },
    ]);
  });

  it("a missing gain block abstains on the contribution parity instead of passing it", () => {
    const b = bodies();
    delete b.portfolios[0]!.summary.gain;
    const { abstentions } = runIntegrity(b);
    // Both rules that need the gain block say they skipped the scope, not just one of them.
    expect(abstentions).toContainEqual({
      rule: "CONTRIB_PARITY",
      scope: "portfolio:p1",
      reason: "not_available",
    });
    expect(abstentions).toContainEqual({
      rule: "GAIN_MATCHES_TOTALS",
      scope: "portfolio:p1",
      reason: "not_available",
    });
  });

  it("DRAWDOWN_UNDERWATER: the curve's minimum must be maxDrawdownPct", () => {
    const b = bodies();
    // A sampling that lost the mid-month trough: the curve bottoms at −0.1, the figure says −0.2.
    b.insights!.drawdown.underwater = b.insights!.drawdown.underwater!.filter(
      (p) => p.date !== "2026-02-17",
    );
    const f = checkIntegrity(b).filter((x) => x.rule === "DRAWDOWN_UNDERWATER");
    // Both the depth and the day are wrong now.
    expect(f.map((x) => x.message)).toEqual([
      "insights underwater minimum is not on troughDate",
      "insights underwater minimum differs from maxDrawdownPct",
    ]);
    expect(f[1]).toMatchObject({ expected: "-0.2", actual: "-0.1" });
  });

  it("DRAWDOWN_UNDERWATER: the curve's last point must be currentDrawdownPct", () => {
    const b = bodies();
    b.insights!.drawdown.currentDrawdownPct = "-0.05";
    const f = checkIntegrity(b).find((x) => x.rule === "DRAWDOWN_UNDERWATER");
    expect(f?.message).toContain("last point");
  });

  it("DRAWDOWN_UNDERWATER: the curve's minimum must sit on troughDate", () => {
    const b = bodies();
    // Same depth, wrong day: the trough was sampled away and a later month end reads −0.2.
    b.insights!.drawdown.underwater = [
      { date: "2026-01-31", pct: "0" },
      { date: "2026-02-28", pct: "-0.2" },
      { date: "2026-04-15", pct: "-0.01" },
    ];
    const f = checkIntegrity(b).filter((x) => x.rule === "DRAWDOWN_UNDERWATER");
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ expected: "2026-02-17", actual: "2026-02-28" });
  });

  it("DRAWDOWN_UNDERWATER: an empty curve is not measured, unless the figure has a drawdown", () => {
    const b = bodies();
    b.insights!.drawdown = { maxDrawdownPct: "0", currentDrawdownPct: "0", underwater: [] };
    const { findings, abstentions } = runIntegrity(b);
    expect(findings.map((f) => f.rule)).not.toContain("DRAWDOWN_UNDERWATER");
    expect(abstentions).toContainEqual({
      rule: "DRAWDOWN_UNDERWATER",
      scope: "networth",
      reason: "not_available",
    });
    b.insights!.drawdown.maxDrawdownPct = "-0.1";
    expect(rules(b)).toContain("DRAWDOWN_UNDERWATER");
  });

  it("STREAK_MONTHS: no months at all is not measured, not a pass", () => {
    const b = bodies();
    b.insights!.streaks = {
      positiveMonths: 0,
      negativeMonths: 0,
      totalMonths: 0,
      bestMonth: null,
      worstMonth: null,
      months: [],
    };
    const { findings, abstentions } = runIntegrity(b);
    expect(findings).toEqual([]);
    expect(abstentions).toContainEqual({
      rule: "STREAK_MONTHS",
      scope: "networth",
      reason: "not_available",
    });
  });

  it("BENCHMARK_LEGS: activeReturn must be portfolioReturn − benchmarkReturn", () => {
    const b = bodies();
    b.insights!.benchmark!.benchmarkReturn = "0.05";
    const f = checkIntegrity(b).find((x) => x.rule === "BENCHMARK_LEGS");
    // 0.17612 − 0.05 = 0.12612 expected, 0.13112 reported.
    expect(f).toMatchObject({ expected: "0.12612", actual: "0.13112" });
  });

  it("STREAK_MONTHS: the counts and the best/worst month come from the months series", () => {
    const b = bodies();
    b.insights!.streaks.positiveMonths = 3;
    expect(checkIntegrity(b).find((x) => x.rule === "STREAK_MONTHS")?.message).toContain(
      "positiveMonths",
    );
    const c = bodies();
    c.insights!.streaks.months!.pop();
    expect(checkIntegrity(c).filter((x) => x.rule === "STREAK_MONTHS").length).toBeGreaterThan(0);
    const d = bodies();
    d.insights!.streaks.bestMonth = { date: "2026-03", returnPct: "0.1" };
    expect(checkIntegrity(d).find((x) => x.rule === "STREAK_MONTHS")?.message).toContain(
      "bestMonth",
    );
  });

  it("the insights rules abstain on an API without the series, or with no benchmark", () => {
    const b = bodies();
    delete b.insights!.drawdown.underwater;
    delete b.insights!.streaks.months;
    b.insights!.benchmark = null;
    const { findings, abstentions } = runIntegrity(b);
    expect(findings).toEqual([]);
    expect(abstentions).toEqual([
      { rule: "DRAWDOWN_UNDERWATER", scope: "networth", reason: "not_available" },
      { rule: "BENCHMARK_LEGS", scope: "networth", reason: "not_available" },
      { rule: "STREAK_MONTHS", scope: "networth", reason: "not_available" },
    ]);
  });

  it("TAX_SUMMARY_POTS: the summary's pots differ from /networth/tax, or do not add up", () => {
    const b = bodies();
    b.tax![0]!.tax[0]!.allowanceUsage!.generalPot.netGainLoss = "741.22";
    expect(rules(b)).toEqual(["TAX_SUMMARY_POTS"]);
    const c = bodies();
    c.tax![0]!.summary[0]!.summary!.income.totalAfterPartialExemption = "676.00";
    expect(rules(c)).toEqual(["TAX_SUMMARY_POTS"]);
    const d = bodies();
    d.tax![0]!.summary[0]!.summary!.disposals.stock.afterPartialExemption.net = "-90.00";
    expect(rules(d)).toEqual(["TAX_SUMMARY_POTS"]);
  });

  it("TAX_SUMMARY_POTS: separately rounded cents are not a finding", () => {
    const b = bodies();
    // 40.00 + 675.00 + 25.22 = 740.22; a cent of rounding across the terms is tolerated.
    b.tax![0]!.summary[0]!.summary!.vorabpauschale.netAfterPartialExemption = "25.23";
    expect(rules(b)).toEqual([]);
  });

  it("TAX_SUMMARY_FOREIGN_CREDIT: the credited foreign tax differs from foreignTaxCredit", () => {
    const b = bodies();
    b.tax![0]!.summary[0]!.summary!.foreignTax.credited = "60.00";
    expect(rules(b)).toEqual(["TAX_SUMMARY_FOREIGN_CREDIT"]);
  });

  it("TAX_SUMMARY_SPLIT: the parts do not sum to estimatedTax; an unsplit total is compared as is", () => {
    const b = bodies();
    b.tax![0]!.summary[0]!.summary!.estimatedTax.solidaritaetszuschlag = "4.68";
    expect(rules(b)).toEqual(["TAX_SUMMARY_SPLIT"]);
    const c = bodies();
    Object.assign(c.tax![0]!.summary[0]!.summary!.estimatedTax, {
      abgeltungsteuer: null,
      solidaritaetszuschlag: null,
      kirchensteuer: null,
      total: "90.00",
    });
    expect(rules(c)).toEqual(["TAX_SUMMARY_SPLIT"]);
  });

  it("the tax rules abstain under the ID regime and on a holder the summary lacks", () => {
    const b = bodies();
    delete b.tax![0]!.tax[0]!.allowanceUsage;
    b.tax![0]!.tax.push({
      holder: { id: "h2" },
      allowanceUsage: b.tax![0]!.tax[0]!.allowanceUsage,
    });
    b.tax![0]!.tax[1]!.allowanceUsage = {
      estimatedTax: "0",
      usedYtd: "0",
      foreignTaxCredit: "0",
      stockPot: { netGainLoss: "0" },
      generalPot: { netGainLoss: "0" },
    };
    const { findings, abstentions } = runIntegrity(b);
    expect(findings).toEqual([]);
    const scopes = ["holder:h1:2025", "holder:h2:2025"];
    expect(abstentions.filter((a) => a.rule.startsWith("TAX_SUMMARY"))).toEqual(
      ["TAX_SUMMARY_POTS", "TAX_SUMMARY_FOREIGN_CREDIT", "TAX_SUMMARY_SPLIT"].flatMap((rule) =>
        scopes.map((scope) => ({ rule, scope, reason: "not_available" })),
      ),
    );
  });

  it("FEES_TRADING_PARITY: the fees report and the transaction summary disagree", () => {
    const b = bodies();
    b.networthParity.fees!.total.order = "10";
    expect(rules(b)).toEqual(["FEES_TRADING_PARITY"]);
    const c = bodies();
    c.portfolios[0]!.parity.txSummary!.totalProceeds = "1195";
    expect(rules(c)).toEqual(["FEES_TRADING_PARITY"]);
  });

  it("FEES_TRADING_PARITY: summing order noise on large totals with no fees is not a finding", () => {
    const b = bodies();
    // 1e10 traded, no fees; the two sides differ in the 20th digit only.
    b.networthParity.fees!.total.order = "0";
    b.networthParity.fees!.traded = { buys: "10000000000.000000025", sells: "0" };
    b.networthParity.txSummary = { totalInvested: "10000000000", totalProceeds: "0" };
    expect(rules(b)).toEqual([]);
  });

  it("FEES_TRADING_PARITY: abstains without the bodies or in another currency", () => {
    const b = bodies();
    delete b.networthParity.fees;
    b.portfolios[0]!.parity.fees!.currency = "USD";
    const { findings, abstentions } = runIntegrity(b);
    expect(findings).toEqual([]);
    expect(abstentions).toEqual([
      { rule: "FEES_TRADING_PARITY", scope: "networth", reason: "not_available" },
      { rule: "FEES_TRADING_PARITY", scope: "portfolio:p1", reason: "currency_mismatch" },
    ]);
  });

  it("YEARS_TOTALS: the years do not add up to their sources", () => {
    for (const mutate of [
      (b: IntegrityBodies) => (b.years!.years[0]!.netContributed = "901"),
      (b: IntegrityBodies) => (b.years!.years[1]!.income.net = "21"),
      (b: IntegrityBodies) => (b.years!.years[1]!.fees.total = "6"),
    ]) {
      const b = bodies();
      mutate(b);
      expect(rules(b)).toEqual(["YEARS_TOTALS"]);
    }
  });

  it("YEARS_EXPECTED_INCOME: the ytd row differs from /income's forecast", () => {
    const withExpected = () => {
      const b = bodies();
      const [done, ytd] = b.years!.years;
      done!.ytd = false;
      done!.income.expectedRestOfYear = null;
      ytd!.ytd = true;
      ytd!.income.expectedRestOfYear = "7";
      b.networthParity.income.forecastRestOfYear = "7";
      return b;
    };
    expect(rules(withExpected())).toEqual([]);
    for (const mutate of [
      (b: IntegrityBodies) => (b.years!.years[1]!.income.expectedRestOfYear = "8"),
      (b: IntegrityBodies) => (b.years!.years[1]!.income.expectedRestOfYear = null),
      (b: IntegrityBodies) => (b.years!.years[0]!.income.expectedRestOfYear = "0"),
    ]) {
      const b = withExpected();
      mutate(b);
      expect(rules(b)).toEqual(["YEARS_EXPECTED_INCOME"]);
    }
    // The one-portfolio ledger is held to that portfolio's own /income.
    const p = withExpected();
    p.portfolios[0]!.years = structuredClone(p.years!);
    p.portfolios[0]!.parity.income.forecastRestOfYear = "6";
    expect(runIntegrity(p).findings.map((f) => [f.rule, f.scope])).toEqual([
      ["YEARS_EXPECTED_INCOME", `portfolio:${p.portfolios[0]!.id}`],
    ]);
  });

  it("YEARS_NET_WORTH: the year end is not the year's last history point", () => {
    const b = bodies();
    b.years!.years[1]!.netWorthYearEnd = { value: "1200", date: "2026-06-30" };
    expect(rules(b)).toEqual(["YEARS_NET_WORTH"]);
    const c = bodies();
    c.years!.years[1]!.netWorthYearEnd = { value: "1200", date: "2026-06-29" };
    expect(rules(c)).toEqual(["YEARS_NET_WORTH"]);
    const d = bodies();
    d.years!.years[1]!.netWorthYearEnd = null;
    expect(rules(d)).toEqual(["YEARS_NET_WORTH"]);
  });

  it("YEARS_TAX: the year's tax differs from the holders' estimatedTax; abstains under ID", () => {
    const b = bodies();
    b.years!.years[0]!.tax.estimated = "90.00";
    expect(rules(b)).toEqual(["YEARS_TAX"]);
    // The allowance used is compared the same way; a null (ID, unavailable) is not compared.
    const u = bodies();
    u.years!.years[0]!.tax.allowanceUsed = "150.00";
    expect(rules(u)).toEqual(["YEARS_TAX"]);
    const n = bodies();
    n.years!.years[0]!.tax.allowanceUsed = null;
    expect(rules(n)).toEqual([]);
    const c = bodies();
    delete c.tax![0]!.tax[0]!.allowanceUsage;
    const { abstentions } = runIntegrity(c);
    expect(abstentions).toContainEqual({
      rule: "YEARS_TAX",
      scope: "networth:2025",
      reason: "not_available",
    });
  });

  describe("YEARS_GAIN", () => {
    // 2025 ends at 1,000; 2026 (ytd, to 06-30) ends at 1,260 with 100 paid in: gain 160.
    const withGain = () => {
      const b = bodies();
      const [first, second] = b.years!.years;
      first!.netWorthYearEnd = { value: "1000", date: "2025-12-31" };
      first!.netWorthYearStart = null;
      first!.gain = null;
      second!.ytd = true;
      second!.netWorthYearStart = { value: "1000", date: "2025-12-31" };
      second!.gain = "160";
      b.portfolios[0]!.cashCounted = true;
      b.networthParity.contributions.dailySeries = [
        // On the start snapshot's day: already in the start value.
        { date: "2025-12-31", contributed: "50" },
        { date: "2026-02-01", contributed: "100" },
        // After the latest snapshot: not in the end value, so not netted.
        { date: "2026-07-01", contributed: "999" },
      ];
      return b;
    };
    const gainRules = (b: IntegrityBodies) =>
      runIntegrity(b)
        .findings.filter((f) => f.rule === "YEARS_GAIN")
        .map((f) => f.scope);

    it("accepts a gain that nets the flows, and checks a portfolio's own ledger", () => {
      const b = withGain();
      expect(gainRules(b)).toEqual([]);
      b.portfolios[0]!.years = structuredClone(b.years!);
      b.portfolios[0]!.parity.contributions.dailySeries = [];
      expect(gainRules(b)).toEqual([`portfolio:${b.portfolios[0]!.id}:2026`]);
    });

    it("nets the flows between the snapshots of a finished year, not of its calendar year", () => {
      const b = withGain();
      const [first, second] = b.years!.years;
      second!.ytd = false;
      first!.netWorthYearEnd = { value: "1000", date: "2025-12-29" };
      second!.netWorthYearStart = { value: "1000", date: "2025-12-29" };
      // 2025-12-31 (50) is now after the start snapshot, so it is netted here: 260 − 150.
      // 2026-07-01 stays after the end snapshot.
      second!.gain = "110";
      expect(gainRules(b)).toEqual([]);
    });

    it("flags a wrong start, a wrong gain, and a gain without both ends", () => {
      for (const breakIt of [
        (r: NonNullable<IntegrityBodies["years"]>["years"]) =>
          (r[1]!.netWorthYearStart = { value: "999", date: "2025-12-31" }),
        (r: NonNullable<IntegrityBodies["years"]>["years"]) => (r[1]!.gain = "260"),
        (r: NonNullable<IntegrityBodies["years"]>["years"]) => (r[1]!.gain = null),
        (r: NonNullable<IntegrityBodies["years"]>["years"]) => (r[0]!.gain = "0"),
      ]) {
        const b = withGain();
        breakIt(b.years!.years);
        expect(gainRules(b).length).toBeGreaterThan(0);
      }
    });

    it("abstains on the amount where the flows cannot be rebuilt", () => {
      for (const [breakIt, reason] of [
        [(b: IntegrityBodies) => (b.portfolios[0]!.cashCounted = false), "not_available"],
        [
          (b: IntegrityBodies) => (b.portfolios[0]!.summary.cashDisplay = { USD: "1" }),
          "foreign_currency",
        ],
        [(b: IntegrityBodies) => (b.years!.fxMissingCurrencies = ["CAD"]), "no_fx_rate"],
      ] as const) {
        const b = withGain();
        b.years!.years[1]!.gain = "1";
        breakIt(b);
        expect(gainRules(b)).toEqual([]);
        expect(runIntegrity(b).abstentions).toContainEqual({
          rule: "YEARS_GAIN",
          scope: "networth:2026",
          reason,
        });
      }
    });
  });

  it("the year rules abstain without the years body", () => {
    const b = bodies();
    delete b.years;
    const { findings, abstentions } = runIntegrity(b);
    expect(findings).toEqual([]);
    for (const rule of ["YEARS_TOTALS", "YEARS_NET_WORTH", "YEARS_GAIN", "YEARS_TAX"]) {
      expect(abstentions).toContainEqual({ rule, scope: "networth", reason: "not_available" });
    }
  });

  it("checkIntegrity returns exactly the findings of runIntegrity", () => {
    const b = bodies();
    b.networth.netWorth = "1261";
    expect(checkIntegrity(b)).toEqual(runIntegrity(b).findings);
  });
});

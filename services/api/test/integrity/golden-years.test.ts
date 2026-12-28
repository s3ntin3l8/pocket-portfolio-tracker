import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { Decimal } from "decimal.js";
import { closeDb } from "../../src/db/client.js";
import {
  buildIntegrityApp,
  loadLedger,
  expectDecimal,
  type App,
  type LoadedLedger,
} from "./ledger.js";
import { years, yearsExpected, yearsFx, yearsFxExpected } from "./ledgers/years.js";

// The year ledger's golden ledgers (golden.test.ts's sibling).

// The average-cost pool carries 20 significant digits, so figures derived from it are exact only
// to ~1e-15 (959.99999999999999998 for 960). Deliberate; see "Average-cost precision" in
// docs/integrity.md (#1159).
const ROUNDING = "1e-12";

let app: App;
let sign: (sub: string) => Promise<string>;

beforeAll(async () => {
  ({ app, sign } = await buildIntegrityApp());
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  await app.close();
  await closeDb();
  delete process.env.AUTHENTIK_ISSUER;
  delete process.env.AUTHENTIK_AUDIENCE;
  delete process.env.RATE_LIMIT_MAX;
});

async function get(l: LoadedLedger, url: string) {
  const res = await app.inject({ method: "GET", url, headers: l.headers });
  expect(res.statusCode, url).toBe(200);
  return res.json();
}

describe("years: one row per calendar year, each figure its source endpoint's", () => {
  let l: LoadedLedger;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(years.asOf) });
    l = await loadLedger(app, sign, years);
    body = await get(l, "/networth/years");
  }, 60_000);

  it("derives every column by hand", () => {
    expect(body.currency).toBe("EUR");
    expect(body.regime).toBe("DE");
    expect(body.years.map((y: { year: number }) => y.year)).toEqual([2024, 2025, 2026]);
    for (const want of yearsExpected.rows) {
      const got = body.years.find((y: { year: number }) => y.year === want.year);
      const label = String(want.year);
      expect(got.ytd, `${label} ytd`).toBe(want.ytd);
      expectDecimal(got.netContributed, want.netContributed, `${label} netContributed`, ROUNDING);
      expectDecimal(got.income.net, want.income.net, `${label} income.net`);
      expectDecimal(got.income.taxWithheld, want.income.taxWithheld, `${label} income.tax`);
      expectDecimal(got.income.gross, want.income.gross, `${label} income.gross`);
      expect(got.income.payments, `${label} payments`).toBe(want.income.payments);
      expectDecimal(
        got.income.cashInterest,
        want.income.cashInterest,
        `${label} income.cashInterest`,
      );
      if (want.expectedRestOfYear === null) {
        expect(got.income.expectedRestOfYear, `${label} expected`).toBeNull();
      } else {
        expectDecimal(
          got.income.expectedRestOfYear,
          new Decimal(want.expectedRestOfYear.numerator)
            .div(want.expectedRestOfYear.denominator)
            .toString(),
          `${label} expected`,
          "1e-15",
        );
      }
      expect(got.tax.allowanceUsed, `${label} allowanceUsed`).toBe(want.allowanceUsed);
      expectDecimal(got.realizedGains, want.realizedGains, `${label} realized`, ROUNDING);
      expectDecimal(got.fees.total, want.feesTotal, `${label} fees`);
      expect(got.tax.estimated, `${label} tax`).toBe(want.tax);
      expect(got.tax.partial, `${label} partial`).toBe(false);
      expect(got.netWorthYearEnd, `${label} net worth`).toEqual(want.netWorthYearEnd);
      expect(got.netWorthYearStart, `${label} start`).toEqual(want.netWorthYearStart);
      if (want.gain === null) expect(got.gain, `${label} gain`).toBeNull();
      else expectDecimal(got.gain, want.gain, `${label} gain`);
      expectDecimal(
        got.twr,
        new Decimal(want.twr.numerator).div(want.twr.denominator).sub(1).toString(),
        `${label} twr`,
        "1e-15",
      );
    }
    expect(body.basis).toEqual({
      costBasisMode: "purchase_price",
      realizedMethod: "average",
      currentSettings: true,
    });
  });

  it("each column equals its source endpoint for that year", async () => {
    const contributions = await get(l, "/networth/contributions");
    const income = await get(l, "/networth/income");
    const trades = await get(l, "/networth/trades");
    const history = await get(l, "/networth/history?range=all");
    const insights = await get(l, "/insights?range=all");
    const feesBody = await get(l, "/networth/fees");
    for (const row of body.years) {
      const y = String(row.year);
      const contributed = contributions.series
        .filter((m: { month: string }) => m.month.startsWith(`${y}-`))
        .reduce((a: Decimal, m: { contributed: string }) => a.add(m.contributed), new Decimal(0));
      expectDecimal(row.netContributed, contributed.toString(), `${y} contributions`);
      const inc = income.byYear.find((b: { year: string }) => b.year === y);
      expectDecimal(row.income.net, inc?.total ?? "0", `${y} income`);
      expectDecimal(row.income.taxWithheld, inc?.taxWithheld ?? "0", `${y} income tax`);
      expect(row.income.expectedRestOfYear, `${y} expected`).toBe(
        row.ytd ? income.forecastRestOfYear : null,
      );
      const realized = trades.realizedByYear.find((r: { year: number }) => r.year === row.year);
      expectDecimal(row.realizedGains, realized?.amount ?? "0", `${y} realized`);
      const tax = (await get(l, `/networth/tax?year=${y}`))[0].allowanceUsage.estimatedTax;
      expect(row.tax.estimated, `${y} tax`).toBe(tax);
      const last = history.filter((p: { date: string }) => p.date.startsWith(`${y}-`)).at(-1);
      expect(row.netWorthYearEnd, `${y} history`).toEqual({
        value: last.netWorth,
        date: last.date,
      });
      const yr = insights.yearlyReturns.find((r: { year: number }) => r.year === row.year);
      expect(row.twr, `${y} twr`).toBe(yr.portfolioTwr);
      expect(row.xirr, `${y} xirr`).toBe(yr.portfolioXirr);
      const fy = feesBody.byYear.find((f: { year: number }) => f.year === row.year);
      expectDecimal(row.fees.total, fy?.total ?? "0", `${y} fees`);
    }
  });

  it("answers per portfolio in its base currency, tax at holder level", async () => {
    const pf = await get(l, `/portfolios/${l.portfolioIds.depot}/years`);
    expect(pf.years.map((y: { year: number }) => y.year)).toEqual([2024, 2025, 2026]);
    expect(pf.years[1].tax).toEqual({
      estimated: null,
      allowanceUsed: null,
      unavailable: "holder_level",
      partial: false,
    });
    const pfIncome = await get(l, `/portfolios/${l.portfolioIds.depot}/income`);
    expect(
      pf.years.map(
        (y: { income: { expectedRestOfYear: string | null } }) => y.income.expectedRestOfYear,
      ),
    ).toEqual([null, null, pfIncome.forecastRestOfYear]);
    expectDecimal(pf.years[1].realizedGains, "250", "portfolio realized", ROUNDING);
    expect(pf.years[1].netWorthYearEnd).toEqual({ value: "800", date: "2025-12-31" });
  });
});

describe("years: an FX move with no trades is the whole gain", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(yearsFx.asOf) });
  });

  it("converts each year end at its own date", async () => {
    const l = await loadLedger(app, sign, yearsFx);
    const row = (await get(l, "/networth/years")).years.find(
      (y: { year: number }) => y.year === 2025,
    );
    expect(row.netWorthYearStart).toEqual(yearsFxExpected.netWorthYearStart);
    expect(row.netWorthYearEnd).toEqual(yearsFxExpected.netWorthYearEnd);
    expectDecimal(row.gain, yearsFxExpected.gain, "gain");
    expectDecimal(row.netContributed, "0", "netContributed");
  });
});

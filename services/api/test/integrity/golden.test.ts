import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { Decimal } from "decimal.js";
import { eq } from "drizzle-orm";
import { corporateActions } from "@portfolio/db";
import { closeDb } from "../../src/db/client.js";
import {
  buildIntegrityApp,
  loadLedger,
  expectDecimal,
  type App,
  type LoadedLedger,
} from "./ledger.js";
import { eurBasic, eurBasicExpected } from "./ledgers/eur-basic.js";
import { cashInside, cashInsideExpected } from "./ledgers/cash-inside.js";
import { transfers, transfersExpected } from "./ledgers/transfers.js";
import { split, splitExpected } from "./ledgers/split.js";
import { usdFx, usdFxExpected } from "./ledgers/usd-fx.js";
import { degraded, degradedExpected } from "./ledgers/degraded.js";
import { deTax, deTaxExpected } from "./ledgers/de-tax.js";
import { deTaxPots, deTaxPotsExpected } from "./ledgers/de-tax-pots.js";
import { history, historyExpected } from "./ledgers/history.js";
import { twrFundedBuy, twrFundedBuyExpected } from "./ledgers/twr-funded-buy.js";
import { twrVPair, twrVPairExpected } from "./ledgers/twr-v-pair.js";
import { insightsSeries, insightsSeriesExpected } from "./ledgers/insights-series.js";
import { income, incomeExpected } from "./ledgers/income.js";
import { ytd, ytdExpected, ytdExpectedByDepot } from "./ledgers/ytd.js";
import { merger, mergerExpected } from "./ledgers/merger.js";
import { mergerExit, mergerExitExpected } from "./ledgers/merger-exit.js";
import { mixedBoundary, mixedBoundaryExpected } from "./ledgers/mixed-boundary.js";
import { deTaxSlice, deTaxSliceExpected } from "./ledgers/de-tax-slice.js";
import { deTaxDepots, deTaxDepotsExpected } from "./ledgers/de-tax-depots.js";
import { deTaxAllowanceYear, deTaxAllowanceYearExpected } from "./ledgers/de-tax-allowance-year.js";
import {
  deTaxSummary,
  deTaxSummaryExpected,
  deTaxSummaryRates,
  deTaxSummaryRatesExpected,
  deTaxChurchCredit,
  deTaxChurchCreditExpected,
} from "./ledgers/de-tax-summary.js";
import { taxYearSummaryResponseSchema } from "@portfolio/schema";
import {
  deTaxYearSettings,
  deTaxYearSettingsExpected,
  deTaxYearSettingsRow,
} from "./ledgers/de-tax-year-settings.js";
import {
  deTaxDepotAllocationRow,
  deTaxDepotAllocationYear,
  deTaxDepotAllocationYearExpected,
} from "./ledgers/de-tax-depot-allocation-year.js";
import { anomalies, anomaliesExpected } from "./ledgers/anomalies.js";
import { metaBase, metaBaseExpected } from "./ledgers/meta-base.js";
import { multiBase, multiBaseExpected } from "./ledgers/multi-base.js";
import { fxCarry, fxCarryExpected, fxStale, fxStaleExpected } from "./ledgers/fx-carry.js";
import { fees, feesExpected } from "./ledgers/fees.js";
import { financedPurchase, financedPurchaseExpected } from "./ledgers/financed-purchase.js";

// Golden ledgers: fixed-date scenarios, hand-derived expectations (see ledger.ts). The clock is
// frozen at each ledger's `asOf` (Date only, so PGlite/Fastify timers keep running) because route
// handlers call `new Date()` and quotes older than the stale window count as missing.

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

describe("eur-basic", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(eurBasic.asOf) });
    l = await loadLedger(app, sign, eurBasic);
  }, 60_000);

  it("summary gain figures match the hand-derived ones", async () => {
    const s = await get(l, `/portfolios/${l.portfolioIds.depot}/summary`);
    const e = eurBasicExpected;
    expectDecimal(s.gain.value, e.value, "value", ROUNDING);
    expectDecimal(s.gain.costOfOpen, e.costOfOpen, "costOfOpen", ROUNDING);
    expectDecimal(s.gain.unrealized, e.unrealized, "unrealized", ROUNDING);
    expectDecimal(s.gain.realized, e.realized, "realized", ROUNDING);
    expectDecimal(s.gain.income, e.income, "income");
    expect(s.gain.boundary).toBe("outside");
  });

  it("holds the hand-derived share count", async () => {
    const h = await get(l, `/portfolios/${l.portfolioIds.depot}/holdings`);
    expect(h.holdings).toHaveLength(1);
    expectDecimal(h.holdings[0].quantity, eurBasicExpected.openShares, "openShares");
  });

  it("/networth agrees with the single portfolio", async () => {
    const nw = await get(l, "/networth");
    expectDecimal(nw.netWorth, eurBasicExpected.value, "netWorth", ROUNDING);
  });
});

function expectGain(gain: Record<string, string>, e: Record<string, string>, label: string) {
  for (const [k, v] of Object.entries(e)) expectDecimal(gain[k], v, `${label}.${k}`, ROUNDING);
}

describe("cash-inside", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(cashInside.asOf) });
    l = await loadLedger(app, sign, cashInside);
  }, 60_000);

  it("value includes cash; contribution is deposits − withdrawals; interest is return", async () => {
    const s = await get(l, `/portfolios/${l.portfolioIds.savings}/summary`);
    expect(s.gain.boundary).toBe("inside");
    expectGain(s.gain, cashInsideExpected, "gain");
  });
});

describe("transfers", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(transfers.asOf) });
    l = await loadLedger(app, sign, transfers);
  }, 60_000);

  it("each depot carries the moved shares at carried cost, with no P&L on the transfer", async () => {
    for (const key of ["a", "b"] as const) {
      const s = await get(l, `/portfolios/${l.portfolioIds[key]}/summary`);
      expect(s.gain.boundary).toBe("outside");
      expectGain(s.gain, transfersExpected[key], `gain[${key}]`);
    }
  });

  it("the aggregate is the sum of the depots (a transfer is net zero)", async () => {
    const nw = await get(l, "/networth");
    expect(nw.gain.boundary).toBe("outside");
    expectDecimal(nw.netWorth, transfersExpected.all.value, "netWorth", ROUNDING);
    expectGain(nw.gain, transfersExpected.all, "gain[all]");
  });
});

describe("split", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(split.asOf) });
    l = await loadLedger(app, sign, split);
  }, 60_000);

  it("holds split-adjusted shares", async () => {
    const h = await get(l, `/portfolios/${l.portfolioIds.depot}/holdings`);
    expect(h.holdings).toHaveLength(1);
    expectDecimal(h.holdings[0].quantity, splitExpected.openShares, "openShares");
  });

  it("cost of sold shares, realized and contribution use the split-adjusted pool (#823)", async () => {
    const s = await get(l, `/portfolios/${l.portfolioIds.depot}/summary`);
    expectGain(s.gain, splitExpected.gain, "gain");
  });
});

describe("usd-fx", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(usdFx.asOf) });
    l = await loadLedger(app, sign, usdFx);
  }, 60_000);

  it("values and costs the holding at today's rate, so a flat price shows no gain", async () => {
    const s = await get(l, `/portfolios/${l.portfolioIds.depot}/summary`);
    expect(s.fxMissingCurrencies).toEqual([]);
    expectDecimal(s.netWorth, usdFxExpected.value, "netWorth", ROUNDING);
    expect(s.gain.boundary).toBe("outside");
    expectGain(s.gain, usdFxExpected, "gain");
  });
});

describe("degraded", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(degraded.asOf) });
    l = await loadLedger(app, sign, degraded);
  }, 60_000);

  it("values an unpriced holding at cost and excludes a holding with no FX rate", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${l.portfolioIds.depot}/summary`,
      headers: l.headers,
    });
    expect(res.statusCode).toBe(200);
    const s = res.json();
    expect(s.fxMissingCurrencies).toEqual(degradedExpected.fxMissingCurrencies);
    expect(res.headers["x-fx-missing-currencies"]).toContain("CAD");
    expectDecimal(s.netWorth, degradedExpected.netWorth, "netWorth", ROUNDING);
    for (const [k, v] of Object.entries(degradedExpected.totals)) {
      expectDecimal(s[k], v, k, ROUNDING);
    }

    const byId = new Map<string, Record<string, unknown>>(
      s.holdings.map((h: { instrumentId: string }) => [h.instrumentId, h]),
    );
    expect(byId.get(l.instrumentIds.noq)?.valuedAtCost).toBe(true);
    expect(byId.get(l.instrumentIds.cad)?.fxMissing).toBe(true);
    // No display-currency cost for a holding with no rate (#1161): not the native 30 CAD, which
    // used to be summed into display-currency cost totals. The at-cost EUR holding still has one.
    expect(byId.get(l.instrumentIds.cad)?.costBasisDisplay).toBeNull();
    expect(byId.get(l.instrumentIds.noq)?.costBasisDisplay).toBe("100");
  });
});

describe.each([
  ["fx-carry (rate 5 days old: carried forward)", fxCarry, fxCarryExpected],
  ["fx-stale (rate 15 days old: missing, never today's)", fxStale, fxStaleExpected],
])("%s", (_name, ledger, expected) => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(ledger.asOf) });
    l = await loadLedger(app, sign, ledger);
  }, 60_000);

  it("converts only with a rate inside the carry-forward window", async () => {
    const s = await get(l, `/portfolios/${l.portfolioIds.depot}/summary`);
    expect(s.fxMissingCurrencies).toEqual(expected.fxMissingCurrencies);
    expectDecimal(s.netWorth, expected.netWorth, "netWorth", ROUNDING);
  });
});

describe("multi-base", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(multiBase.asOf) });
    l = await loadLedger(app, sign, multiBase);
  }, 60_000);

  it("summarises each depot in its own base currency", async () => {
    const eu = await get(l, `/portfolios/${l.portfolioIds.eu}/summary`);
    const se = await get(l, `/portfolios/${l.portfolioIds.se}/summary`);
    expect(eu.displayCurrency).toBe("EUR");
    expect(se.displayCurrency).toBe("SEK");
    expectDecimal(eu.netWorth, multiBaseExpected.euSummary, "eu.netWorth", ROUNDING);
    expectDecimal(se.netWorth, multiBaseExpected.seSummarySek, "se.netWorth", ROUNDING);
  });

  it("/networth converts the SEK depot at today's rate into the display currency", async () => {
    const nw = await get(l, "/networth");
    expect(nw.displayCurrency).toBe("EUR");
    expectDecimal(nw.netWorth, multiBaseExpected.networth, "netWorth", ROUNDING);
  });
});

describe("meta-base", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(metaBase.asOf) });
    l = await loadLedger(app, sign, metaBase);
  }, 60_000);

  it("matches the hand-derived figures the metamorphic relations start from", async () => {
    const s = await get(l, `/portfolios/${l.portfolioIds.a}/summary`);
    expect(s.gain.boundary).toBe("outside");
    expectGain(s.gain, metaBaseExpected, "gain");
  });
});

describe("anomalies", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(anomalies.asOf) });
    l = await loadLedger(app, sign, anomalies);
  }, 60_000);

  it("flags the oversell and the zero-price trade, per depot and in the aggregate", async () => {
    const codes = async (url: string) =>
      ((await get(l, url)).anomalies as { code: string }[]).map((a) => a.code).sort();
    expect(await codes(`/portfolios/${l.portfolioIds.a}/anomalies`)).toEqual(anomaliesExpected.a);
    expect(await codes(`/portfolios/${l.portfolioIds.b}/anomalies`)).toEqual(anomaliesExpected.b);
    expect(await codes("/networth/anomalies")).toEqual(
      [...anomaliesExpected.a, ...anomaliesExpected.b].sort(),
    );
  });
});

// The route reports the tax to the cent; the hand-derived tax (e.g. 92.3125) is compared to
// within half a cent. Every other figure here is exact, so a sub-cent engine error is visible.
const CENT = "0.005";

describe.each([
  ["de-tax: both pots positive, taxable above the allowance", deTax, deTaxExpected],
  ["de-tax-pots: a stock loss is not netted against general income", deTaxPots, deTaxPotsExpected],
])("%s", (_name, ledger, e) => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(ledger.asOf) });
    l = await loadLedger(app, sign, ledger);
  }, 60_000);

  it("splits the pots, applies the allowance and taxes the excess", async () => {
    const t = await get(l, `/portfolios/${l.portfolioIds.depot}/tax?year=${e.year}`);
    const u = t.allowanceUsage;
    expect(t.regime).toBe("DE");
    expect(u.taxRate).toBe("0.26375");
    expectDecimal(u.stockPot.netGainLoss, e.stockPot, "stockPot");
    expectDecimal(u.generalPot.netGainLoss, e.generalPot, "generalPot");
    expectDecimal(u.usedYtd, e.allowanceUsed, "usedYtd");
    expectDecimal(u.taxableExcess, e.taxableExcess, "taxableExcess");
    expectDecimal(u.estimatedTax, e.estimatedTax, "estimatedTax", CENT);
    expectDecimal(u.remaining, "0", "remaining");
    expectDecimal(
      new Decimal(u.usedYtd).add(u.taxableExcess),
      e.taxableBeforeAllowance,
      "usedYtd + taxableExcess = pots counted",
    );
  });
});

describe("de-tax-slice: the depot's slice, not the holder's cap, is the allowance", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(deTaxSlice.asOf) });
    l = await loadLedger(app, sign, deTaxSlice);
  }, 60_000);

  it("nets against the 400 slice and taxes the excess at the holder's explicit rate", async () => {
    const e = deTaxSliceExpected;
    const t = await get(l, `/portfolios/${l.portfolioIds.depot}/tax?year=${e.year}`);
    const u = t.allowanceUsage;
    expect(u.taxRate).toBe(e.taxRate);
    expectDecimal(u.allowanceAnnual, e.allowanceAnnual, "allowanceAnnual");
    expectDecimal(u.stockPot.netGainLoss, e.stockPot, "stockPot");
    expectDecimal(u.usedYtd, e.allowanceUsed, "usedYtd");
    expectDecimal(u.taxableExcess, e.taxableExcess, "taxableExcess");
    expectDecimal(u.estimatedTax, e.estimatedTax, "estimatedTax", CENT);
  });

  it("warns that the slices (400 + 800) exceed the holder's cap (1000), without changing the tax", async () => {
    const e = deTaxSliceExpected;
    const t = await get(l, `/portfolios/${l.portfolioIds.depot}/tax?year=${e.year}`);
    expectDecimal(t.holderDistribution.holderAllowanceCap, e.holderAllowanceCap, "cap");
    expectDecimal(t.holderDistribution.totalAllocated, e.totalAllocated, "totalAllocated");
    expect(t.holderDistribution.overAllocated).toBe(true);
  });
});

describe("de-tax-allowance-year: an unset cap follows the statutory default of the year", () => {
  let l: LoadedLedger;
  const e = deTaxAllowanceYearExpected;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(deTaxAllowanceYear.asOf) });
    l = await loadLedger(app, sign, deTaxAllowanceYear);
  }, 60_000);

  it("/networth/tax and the year summary read the 2022 cap", async () => {
    const [entry] = await get(l, `/networth/tax?year=${e.y2022.year}`);
    const u = entry.allowanceUsage;
    expect(u.allowanceAnnual).toBe(e.y2022.allowanceAnnual);
    expectDecimal(u.taxableExcess, e.y2022.taxableExcess, "taxableExcess");
    expect(u.estimatedTax).toBe(e.y2022.estimatedTax);
    expect(entry.distribution.holderAllowanceCap).toBe(e.y2022.allowanceAnnual);
    expect(entry.distribution.remainingToDistribute).toBe(e.y2022.remainingToDistribute);
    expect(entry.distribution.overAllocated).toBe(e.y2022.overAllocated);

    const [summary] = await get(l, `/networth/tax/summary?year=${e.y2022.year}`);
    expect(summary.allowanceUsage).toEqual(u);
  });

  it("the 2024 cap covers the same allocation", async () => {
    const [entry] = await get(l, `/networth/tax?year=${e.y2024.year}`);
    expect(entry.distribution.remainingToDistribute).toBe(e.y2024.remainingToDistribute);
    expect(entry.distribution.overAllocated).toBe(e.y2024.overAllocated);
  });

  it("the portfolio route distributes the 2022 cap", async () => {
    const t = await get(l, `/portfolios/${l.portfolioIds.depot}/tax?year=${e.y2022.year}`);
    expect(t.holderDistribution.holderAllowanceCap).toBe(e.y2022.allowanceAnnual);
    expect(t.holderDistribution.remainingToDistribute).toBe(e.y2022.remainingToDistribute);
    expect(t.holderDistribution.overAllocated).toBe(e.y2022.overAllocated);
  });

  it("the years route applies each year's cap", async () => {
    const body = await get(l, "/networth/years");
    for (const want of [e.y2022, e.y2024]) {
      const row = body.years.find((y: { year: number }) => y.year === want.year);
      expect(row.tax.estimated, String(want.year)).toBe(want.estimatedTax);
      expect(row.tax.allowanceUsed, String(want.year)).toBe(want.allowanceAnnual);
    }
  });
});

describe("de-tax-year-settings: a year's own holder settings beat today's", () => {
  let l: LoadedLedger;
  const e = deTaxYearSettingsExpected;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(deTaxYearSettings.asOf) });
    l = await loadLedger(app, sign, deTaxYearSettings);
    const [holder] = await get(l, "/account-holders");
    const res = await app.inject({
      method: "PUT",
      url: `/account-holders/${holder.id}/tax-settings`,
      headers: l.headers,
      payload: deTaxYearSettingsRow,
    });
    expect(res.statusCode).toBe(200);
  }, 60_000);

  it.each([e.y2023, e.y2024])(
    "$year: routes and summary use that year's settings",
    async (want) => {
      const [entry] = await get(l, `/networth/tax?year=${want.year}`);
      const u = entry.allowanceUsage;
      expect(u.allowanceAnnual).toBe(want.allowanceAnnual);
      expectDecimal(u.taxableExcess, want.taxableExcess, "taxableExcess");
      expect(u.taxRate).toBe(want.taxRate);
      expect(u.estimatedTax).toBe(want.estimatedTax);

      const portfolio = await get(l, `/portfolios/${l.portfolioIds.depot}/tax?year=${want.year}`);
      expect(portfolio.allowanceUsage.taxRate).toBe(want.taxRate);
      expect(portfolio.allowanceUsage.estimatedTax).toBe(want.estimatedTax);

      const body = await get(l, `/networth/tax/summary?year=${want.year}`);
      taxYearSummaryResponseSchema.parse(body);
      expect(body[0].allowanceUsage).toEqual(u);
      expect(body[0].summary.basis.holderSettings).toBe(want.holderSettings);
      expect(body[0].summary.estimatedTax.total).toBe(want.estimatedTax);
    },
  );

  it("splits the 2024 tax with the year's church tax", async () => {
    const [summary] = await get(l, "/networth/tax/summary?year=2024");
    expect(summary.holder.churchTax).toBe(true);
    expect(summary.summary.estimatedTax).toMatchObject({ split: "church_tax", ...e.y2024.split });
  });

  it("the years route applies each year's settings", async () => {
    const body = await get(l, "/networth/years");
    for (const want of [e.y2023, e.y2024]) {
      const row = body.years.find((y: { year: number }) => y.year === want.year);
      expect(row.tax.estimated, String(want.year)).toBe(want.estimatedTax);
    }
  });
});

describe("de-tax-depots: each depot's FSA usage is its own bookings against its own allocation", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(deTaxDepots.asOf) });
    l = await loadLedger(app, sign, deTaxDepots);
  }, 60_000);

  type DepotRow = {
    portfolioId: string;
    allocated: string;
    used: string | null;
    taxableExcess: string | null;
  };
  const byId = (rows: DepotRow[]) => new Map(rows.map((r) => [r.portfolioId, r]));

  it("/networth/tax lists both depots: a over its allocation, b with its loss kept apart", async () => {
    const e = deTaxDepotsExpected;
    const [h] = await get(l, `/networth/tax?year=${e.year}`);
    const u = h.allowanceUsage;
    expectDecimal(u.stockPot.netGainLoss, e.holder.stockPot, "holder stockPot");
    expectDecimal(u.generalPot.netGainLoss, e.holder.generalPot, "holder generalPot");
    expectDecimal(u.usedYtd, e.holder.usedYtd, "holder usedYtd");
    expectDecimal(u.taxableExcess, e.holder.taxableExcess, "holder taxableExcess");

    const rows = byId(h.distribution.depots);
    expect(rows.size).toBe(2);
    for (const key of ["a", "b"] as const) {
      const row = rows.get(l.portfolioIds[key]!)!;
      const want = e.depots[key];
      expect(row.allocated, `${key} allocated`).toBe(want.allocated);
      expect(row.used, `${key} used`).toBe(want.used);
      expect(row.taxableExcess, `${key} taxableExcess`).toBe(want.taxableExcess);
    }
    // The documented gap: the depots don't sum to the holder figure.
    const sum = [...rows.values()].reduce((s, r) => s.add(r.used!), new Decimal(0));
    expectDecimal(new Decimal(u.usedYtd).sub(sum), e.holderMinusDepots, "holder − Σ depots");
  });

  it("each depot's own /portfolios/:id/tax agrees with its row, and lists the sibling too", async () => {
    const e = deTaxDepotsExpected;
    for (const key of ["a", "b"] as const) {
      const want = e.depots[key];
      const t = await get(l, `/portfolios/${l.portfolioIds[key]}/tax?year=${e.year}`);
      const u = t.allowanceUsage;
      expectDecimal(u.stockPot.netGainLoss, want.stockPot, `${key} stockPot`);
      expectDecimal(u.generalPot.netGainLoss, want.generalPot, `${key} generalPot`);
      if ("vorabAccrued" in want) {
        expectDecimal(u.vorabpauschaleAccrued, want.vorabAccrued, `${key} vorab accrued`);
      }
      expectDecimal(u.usedYtd, want.used, `${key} usedYtd`);
      expectDecimal(u.taxableExcess, want.taxableExcess, `${key} taxableExcess`);
      const rows = byId(t.holderDistribution.depots);
      expect(rows.size).toBe(2);
      for (const other of ["a", "b"] as const) {
        const row = rows.get(l.portfolioIds[other]!)!;
        expect(row.used, `${key} view: ${other} used`).toBe(e.depots[other].used);
        expect(row.taxableExcess, `${key} view: ${other} excess`).toBe(
          e.depots[other].taxableExcess,
        );
      }
    }
  });
});

describe("de-tax-depot-allocation-year: a past year's depot allocation beats today's", () => {
  let l: LoadedLedger;
  const e = deTaxDepotAllocationYearExpected;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(deTaxDepotAllocationYear.asOf) });
    l = await loadLedger(app, sign, deTaxDepotAllocationYear);
    const res = await app.inject({
      method: "PUT",
      url: `/portfolios/${l.portfolioIds.depot}/tax-allocation`,
      headers: l.headers,
      payload: deTaxDepotAllocationRow,
    });
    expect(res.statusCode).toBe(200);
  }, 60_000);

  it.each([e.y2023, e.y2024])(
    "$year: /portfolios/:id/tax and /networth/tax use that year's allocation",
    async (want) => {
      const t = await get(l, `/portfolios/${l.portfolioIds.depot}/tax?year=${want.year}`);
      expectDecimal(t.allowanceUsage.allowanceAnnual, want.allowanceAnnual, "allowanceAnnual");
      expectDecimal(t.allowanceUsage.usedYtd, want.used, "usedYtd");
      expectDecimal(t.allowanceUsage.taxableExcess, want.taxableExcess, "taxableExcess");
      const depotRow = t.holderDistribution.depots.find(
        (d: { portfolioId: string }) => d.portfolioId === l.portfolioIds.depot,
      );
      expect(depotRow.allocated).toBe(want.allowanceAnnual);
      expect(depotRow.used).toBe(want.used);
      expect(depotRow.taxableExcess).toBe(want.taxableExcess);
      expect(t.holderDistribution.totalAllocated).toBe(want.totalAllocated);
      expect(t.holderDistribution.remainingToDistribute).toBe(want.remainingToDistribute);

      const [entry] = await get(l, `/networth/tax?year=${want.year}`);
      expect(entry.distribution.totalAllocated).toBe(want.totalAllocated);
      expect(entry.distribution.remainingToDistribute).toBe(want.remainingToDistribute);
      const row = entry.distribution.depots.find(
        (d: { portfolioId: string }) => d.portfolioId === l.portfolioIds.depot,
      );
      expect(row.allocated).toBe(want.allowanceAnnual);
      expect(row.used).toBe(want.used);
      expect(row.taxableExcess).toBe(want.taxableExcess);
    },
  );

  it("year-less requests keep today's allocation", async () => {
    const t = await get(l, `/portfolios/${l.portfolioIds.depot}/tax`);
    expect(t.year).toBe(2025);
    expectDecimal(t.allowanceUsage.allowanceAnnual, "600.00", "year-less allowanceAnnual");
    expect(t.holderDistribution.totalAllocated).toBe("600.00");
  });
});
describe("merger", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(merger.asOf) });
    l = await loadLedger(app, sign, merger);
  }, 60_000);

  // First on purpose: derivations are cached per request key, so a later test could be served
  // a cached result and never re-run the engine path whose stderr this watches.
  it("agrees with its corporate-action row: the pair's proceeds and basis equal the taxable market value", async () => {
    // The engine cross-checks a pre-priced pair against the merger row's `taxableMarketValue` and
    // writes a structured warning to stderr on a mismatch (it never fails the request). A
    // consistent ledger must stay silent; with the row at a wrong value this emits warnings.
    // Guard the premise: the cross-check below is only meaningful if the row is really there.
    const rows = await app.db
      .select()
      .from(corporateActions)
      .where(eq(corporateActions.instrumentId, l.instrumentIds.a!));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: "merger",
      targetInstrumentId: l.instrumentIds.b,
      portfolioId: l.portfolioIds.depot,
      taxableMarketValue: "1500",
    });

    const writes: string[] = [];
    const spy = vi.spyOn(process.stderr, "write").mockImplementation(((chunk: unknown) => {
      writes.push(String(chunk));
      return true;
    }) as never);
    try {
      for (const view of ["summary", "holdings", "trades"]) {
        await get(l, `/portfolios/${l.portfolioIds.depot}/${view}`);
      }
    } finally {
      spy.mockRestore();
    }
    expect(writes.filter((w) => w.includes("merger_importer"))).toEqual([]);
  });

  it("realizes the step-up on the sale leg, carries the new basis, and stays contribution-neutral", async () => {
    const s = await get(l, `/portfolios/${l.portfolioIds.depot}/summary`);
    expect(s.gain.boundary).toBe("outside");
    expectGain(s.gain, mergerExpected, "gain");
  });

  it("opens the new fund and leaves the old one closed with the realized step-up", async () => {
    const h = await get(l, `/portfolios/${l.portfolioIds.depot}/holdings`);
    const by = new Map<string, { quantity: string; realizedPnL: string }>(
      h.holdings.map((x: { instrumentId: string; quantity: string; realizedPnL: string }) => [
        x.instrumentId,
        x,
      ]),
    );
    expectDecimal(by.get(l.instrumentIds.b!)!.quantity, "20", "FUNDB quantity");
    // The closed position stays listed (it carries the realized P&L): 10 × 150 − 1,000 = 500.
    expectDecimal(by.get(l.instrumentIds.a!)!.quantity, "0", "FUNDA quantity");
    expectDecimal(by.get(l.instrumentIds.a!)!.realizedPnL, "500", "FUNDA realized");
  });
});

describe("merger-exit", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(mergerExit.asOf) });
    l = await loadLedger(app, sign, mergerExit);
  }, 60_000);

  it("withdraws the invested money, not the stepped-up basis, when the new fund is sold", async () => {
    const s = await get(l, `/portfolios/${l.portfolioIds.depot}/summary`);
    expect(s.gain.boundary).toBe("outside");
    expectGain(s.gain, mergerExitExpected, "gain");
  });
});

describe("mixed-boundary", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(mixedBoundary.asOf) });
    l = await loadLedger(app, sign, mixedBoundary);
  }, 60_000);

  it("keeps each portfolio on its own boundary", async () => {
    for (const key of ["savings", "depot"] as const) {
      const { boundary, ...figures } = mixedBoundaryExpected[key];
      const s = await get(l, `/portfolios/${l.portfolioIds[key]}/summary`);
      expect(s.gain.boundary, `${key} boundary`).toBe(boundary);
      expectGain(s.gain, figures, `gain[${key}]`);
    }
  });

  it("sums the same-boundary pairs and reports the aggregate as mixed", async () => {
    const { boundary, ...figures } = mixedBoundaryExpected.all;
    const nw = await get(l, "/networth");
    expect(nw.gain.boundary).toBe(boundary);
    expectGain(nw.gain, figures, "gain[all]");
    expectDecimal(nw.netWorth, figures.value, "netWorth", ROUNDING);
  });
});

/**
 * Net present value of hand-listed flows plus a terminal value at `asOf`, on XIRR's own
 * convention (365-day years from the first flow), so a rate the API reports can be checked
 * against the hand-derived flow list rather than pasted from a run.
 */
function npv(
  flows: { date: string; amount: number }[],
  terminal: number,
  asOf: string,
  rate: number,
): number {
  const year = 1000 * 60 * 60 * 24 * 365;
  const all = [...flows, { date: asOf, amount: terminal }];
  const t0 = new Date(all[0]!.date).getTime();
  return all.reduce(
    (s, f) => s + f.amount / Math.pow(1 + rate, (new Date(f.date).getTime() - t0) / year),
    0,
  );
}

describe("financed-purchase: a cicilan contributes the investor's own money only (#1459)", () => {
  let l: LoadedLedger;
  const e = financedPurchaseExpected;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(financedPurchase.asOf) });
    l = await loadLedger(app, sign, financedPurchase);
  }, 60_000);

  it("cash outside: value nets the outstanding principal, contribution is down payment + installments", async () => {
    const { boundary, ...figures } = e.gold.gain;
    const s = await get(l, `/portfolios/${l.portfolioIds.gold}/summary`);
    expect(s.gain.boundary).toBe(boundary);
    expectGain(s.gain, figures, "gain[gold]");
    // value − contribution = the gold's gain − the financing costs paid: 1,000,000 − 350,000.
    expectDecimal(
      new Decimal(s.gain.value).minus(s.gain.netContributed).toString(),
      "650000",
      "value − netContributed",
    );
  });

  it("cash outside: the Savings figures, per month, and the total return net of financing", async () => {
    const c = await get(l, `/portfolios/${l.portfolioIds.gold}/contributions`);
    expectDecimal(c.netContributed, e.gold.gain.netContributed, "netContributed");
    expectDecimal(c.totalContributed, e.gold.totalContributed, "totalContributed");
    expectDecimal(c.totalWithdrawn, e.gold.totalWithdrawn, "totalWithdrawn");
    expect(c.series.map((m: { month: string }) => m.month)).toEqual(
      e.gold.series.map((m) => m.month),
    );
    e.gold.series.forEach((m, i) =>
      expectDecimal(c.series[i].contributed, m.contributed, `series[${m.month}]`),
    );
    expect(c.totalReturnPct).toBeCloseTo(e.gold.totalReturnPct, 12);
  });

  it("cash outside: XIRR is the root of the hand-listed own-money flows", async () => {
    const c = await get(l, `/portfolios/${l.portfolioIds.gold}/contributions`);
    const p = await get(l, `/portfolios/${l.portfolioIds.gold}/performance`);
    for (const [label, rate] of [
      ["contributions", c.xirr],
      ["performance", p.xirr],
    ] as const) {
      expect(rate, label).toEqual(expect.any(Number));
      // A gain after financing costs: a positive rate.
      expect(rate, label).toBeGreaterThan(0);
      expect(
        Math.abs(npv(e.gold.flows, e.gold.terminal, financedPurchase.asOf, rate)),
        label,
      ).toBeLessThan(1);
    }
  });

  it("cash inside: unchanged — value nets cash and the liability, contribution is the deposit", async () => {
    const { boundary, ...figures } = e.savings.gain;
    const s = await get(l, `/portfolios/${l.portfolioIds.savings}/summary`);
    expect(s.gain.boundary).toBe(boundary);
    expectGain(s.gain, figures, "gain[savings]");
    expectDecimal(s.cash.IDR, e.savings.cash, "cash");
    expectDecimal(s.totalLiabilities, e.savings.liabilities, "liabilities");
    const c = await get(l, `/portfolios/${l.portfolioIds.savings}/contributions`);
    expectDecimal(c.netContributed, e.savings.gain.netContributed, "netContributed");
    expect(
      Math.abs(npv(e.savings.flows, e.savings.terminal, financedPurchase.asOf, c.xirr)),
    ).toBeLessThan(1);
  });

  it("cash outside, exited: a sale takes the financing costs out with the shares", async () => {
    const x = e.exited;
    const s = await get(l, `/portfolios/${l.portfolioIds.exited}/summary`);
    expectDecimal(s.gain.value, x.value, "value", ROUNDING);
    expectDecimal(s.gain.netContributed, x.netContributed, "netContributed", ROUNDING);
    expectDecimal(s.gain.realized, x.realized, "realized", ROUNDING);
    const c = await get(l, `/portfolios/${l.portfolioIds.exited}/contributions`);
    expectDecimal(c.totalContributed, x.totalContributed, "totalContributed");
    expectDecimal(c.totalWithdrawn, x.totalWithdrawn, "totalWithdrawn", ROUNDING);
    expect(c.totalReturnPct).toBeCloseTo(x.totalReturnPct, 12);
  });

  it("the aggregate sums the two same-boundary pairs", async () => {
    const { boundary, ...figures } = e.all;
    const nw = await get(l, "/networth");
    expect(nw.gain.boundary).toBe(boundary);
    expectGain(nw.gain, figures, "gain[all]");
    const c = await get(l, "/networth/contributions");
    expectDecimal(c.netContributed, e.all.netContributed, "networth/contributions");
  });
});

describe("history", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(history.asOf) });
    l = await loadLedger(app, sign, history);
  }, 60_000);

  const points = (body: { date: string; netWorth: string; marketValue: string }[]) =>
    body.map((p) => ({ date: p.date, netWorth: p.netWorth, marketValue: p.marketValue }));

  it("the aggregate netWorth carries a portfolio's last value over a hole, and flags that point (#1172)", async () => {
    const raw = (await get(l, "/networth/history?range=all")) as {
      date: string;
      netWorthCarried?: boolean;
    }[];
    expect(raw.filter((p) => p.netWorthCarried).map((p) => p.date)).toEqual(["2026-06-27"]);
  });

  it("the aggregate netWorth sums each date's snapshots, a hole keeping the portfolio's last value", async () => {
    const agg = points(await get(l, "/networth/history?range=all"));
    expect(agg.map((p) => p.date)).toEqual(historyExpected.aggregateNetWorth.map((p) => p.date));
    for (const [i, e] of historyExpected.aggregateNetWorth.entries()) {
      expectDecimal(agg[i]!.netWorth, e.netWorth, `${e.date} netWorth`);
    }
  });

  it("a portfolio's own series is exactly its stored snapshots", async () => {
    const b = points(await get(l, `/portfolios/${l.portfolioIds.b}/history?range=all`));
    expect(b.map((p) => p.date)).toEqual(historyExpected.b.map((p) => p.date));
    for (const [i, e] of historyExpected.b.entries()) {
      expectDecimal(b[i]!.netWorth, e.netWorth, `${e.date} netWorth`);
      expectDecimal(b[i]!.marketValue, e.marketValue, `${e.date} marketValue`);
    }
  });
});

it.each([
  {
    ledger: twrFundedBuy,
    expected: twrFundedBuyExpected,
    portfolio: null,
    tolerance: ROUNDING,
  },
  { ledger: twrVPair, expected: twrVPairExpected.pct, portfolio: "depot", tolerance: "0" },
])(
  "history TWR: $ledger.name",
  async ({ ledger, expected, portfolio, tolerance }) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(ledger.asOf) });
    const l = await loadLedger(app, sign, ledger);
    const scope = portfolio ? `/portfolios/${l.portfolioIds[portfolio]}` : "/networth";
    const points: { date: string; pct: string }[] = await get(l, `${scope}/history?range=all`);
    expect(points.map(({ date }) => date)).toEqual(expected.map(({ date }) => date));
    for (const [i, { date, pct }] of expected.entries()) {
      expectDecimal(points[i]!.pct, pct, `${date} pct`, tolerance);
    }
  },
  60_000,
);

describe("insights-series", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(insightsSeries.asOf) });
    l = await loadLedger(app, sign, insightsSeries);
  }, 60_000);

  it("the underwater curve keeps the mid-month trough; its minimum is the max drawdown", async () => {
    const body = (await get(l, "/insights?range=all")) as {
      drawdown: {
        maxDrawdownPct: string;
        peakDate: string;
        troughDate: string;
        currentDrawdownPct: string;
        underwater: { date: string; pct: string }[];
      };
    };
    const e = insightsSeriesExpected.drawdown;
    const dd = body.drawdown;
    expectDecimal(dd.maxDrawdownPct, e.maxDrawdownPct, "maxDrawdownPct");
    expect(dd.peakDate).toBe(e.peakDate);
    expect(dd.troughDate).toBe(e.troughDate);
    expectDecimal(dd.currentDrawdownPct, e.currentDrawdownPct, "currentDrawdownPct");
    expect(dd.underwater.map((p) => p.date)).toEqual(e.underwater.map((p) => p.date));
    for (const [i, p] of e.underwater.entries()) {
      expectDecimal(dd.underwater[i]!.pct, p.pct, `underwater ${p.date}`);
    }
    // The same step on the same index: the trough point is maxDrawdownPct as the same string.
    expect(dd.underwater.find((p) => p.date === dd.troughDate)!.pct).toBe(dd.maxDrawdownPct);
    expect(dd.underwater.at(-1)!.pct).toBe(dd.currentDrawdownPct);
  });

  it("returns every month's return (a fraction, float precision)", async () => {
    const body = (await get(l, "/insights?range=all")) as {
      streaks: { months: { month: string; returnPct: string }[]; totalMonths: number };
    };
    const e = insightsSeriesExpected.months;
    expect(body.streaks.months.map((m) => m.month)).toEqual(e.map((m) => m.month));
    expect(body.streaks.totalMonths).toBe(e.length);
    for (const [i, m] of e.entries()) {
      expectDecimal(body.streaks.months[i]!.returnPct, m.returnPct, m.month, ROUNDING);
    }
  });

  it("the benchmark legs are measured from the first common date and reconcile exactly", async () => {
    const body = (await get(l, "/insights?range=all")) as {
      benchmark: {
        symbol: string;
        since: string;
        portfolioReturn: string;
        benchmarkReturn: string;
        activeReturn: string;
      };
    };
    const e = insightsSeriesExpected.benchmark;
    const bm = body.benchmark;
    expect(bm.symbol).toBe("INSIGHTS-BM");
    expect(bm.since).toBe(e.since);
    expectDecimal(bm.portfolioReturn, e.portfolioReturn, "portfolioReturn");
    expectDecimal(bm.benchmarkReturn, e.benchmarkReturn, "benchmarkReturn");
    expectDecimal(bm.activeReturn, e.activeReturn, "activeReturn");
  });
});

describe("income", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(income.asOf) });
    l = await loadLedger(app, sign, income);
  }, 60_000);

  it("the summary counts dividend (net of fee) + interest + bonus − the tax debit", async () => {
    const s = await get(l, `/portfolios/${l.portfolioIds.depot}/summary`);
    expectDecimal(s.totalIncome, incomeExpected.total, "totalIncome");
    expectDecimal(s.gain.income, incomeExpected.total, "gain.income");
  });

  it("the Income page's totals are the same figure (#1167), per year and per month", async () => {
    const i = await get(l, `/portfolios/${l.portfolioIds.depot}/income`);
    expectDecimal(i.lifetimeTotal, incomeExpected.total, "lifetimeTotal");
    expect(i.paymentCount).toBe(incomeExpected.paymentCount);
    expect(i.byYear).toMatchObject(incomeExpected.byYear);
    expect(
      i.monthly.map((m: { month: string; total: string }) => [m.month, Number(m.total)]),
    ).toEqual(incomeExpected.monthly.map((m) => [m.month, Number(m.total)]));
    expectDecimal(i.thisYear, incomeExpected.total, "thisYear");
    expectDecimal(i.ttm, incomeExpected.total, "ttm");
  });

  it("averages the payments only: (28 + 12 + 5) / 3, the tax debit is not a payment", async () => {
    const i = await get(l, `/portfolios/${l.portfolioIds.depot}/income`);
    expectDecimal(i.averagePerPayment, "15", "averagePerPayment");
  });

  it("shows the same net amount for a payment in the recent window and the lazy year", async () => {
    const recent = await get(l, "/networth/income");
    const lazy = await get(l, "/networth/income?eventsYear=2026");
    const net = (rows: { type: string; amount?: string; price?: string }[]) =>
      rows.filter((r) => r.type === "dividend").map((r) => Number(r.amount ?? r.price));
    expect(net(recent.events)).toEqual([28]); // 30 − 2 fee
    expect(net(lazy.events)).toEqual([28]);
  });

  it("splits the total into the dividend (equity) and cash income, which add up to it", async () => {
    const i = await get(l, `/portfolios/${l.portfolioIds.depot}/income`);
    const byClass = Object.fromEntries(
      i.byAssetClass.map((c: { assetClass: string; total: string }) => [c.assetClass, c.total]),
    );
    expectDecimal(byClass.equity, incomeExpected.byClass.equity, "equity");
    expectDecimal(byClass.cash, incomeExpected.byClass.cash, "cash");
  });

  it("keeps the per-instrument bars about securities: the dividend is 100% of them", async () => {
    const i = await get(l, `/portfolios/${l.portfolioIds.depot}/income`);
    expect(i.byInstrument).toHaveLength(1);
    expectDecimal(i.byInstrument[0].total, incomeExpected.byInstrumentTotals[0]!, "STOCK");
    expect(i.byInstrument[0].pct).toBe(1);
  });
});

describe("loadLedger", () => {
  // Several target columns are nullable, so an unknown symbolic key must fail loudly instead of
  // inserting NULL and leaving a scenario that silently no longer tests what it claims to. One
  // case per lookup site, each with its own message.
  const unique = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2)}`;
  const mergerCa = merger.corporateActions![0]! as Extract<
    NonNullable<typeof merger.corporateActions>[number],
    { type: "merger" }
  >;

  it.each([
    [
      "transaction instrument",
      () => ({
        ...eurBasic,
        name: unique("bad-tx-instrument"),
        transactions: [{ ...eurBasic.transactions[0]!, instrument: "nope" }],
      }),
    ],
    [
      "transaction portfolio",
      () => ({
        ...eurBasic,
        name: unique("bad-tx-portfolio"),
        transactions: [{ ...eurBasic.transactions[0]!, portfolio: "nope" }],
      }),
    ],
    [
      "corporate action instrument",
      () => ({
        ...merger,
        name: unique("bad-ca-instrument"),
        corporateActions: [{ ...mergerCa, instrument: "nope" }],
      }),
    ],
    [
      "merger portfolio",
      () => ({
        ...merger,
        name: unique("bad-ca-portfolio"),
        corporateActions: [{ ...mergerCa, portfolio: "nope" }],
      }),
    ],
    [
      "merger target instrument",
      () => ({
        ...merger,
        name: unique("bad-ca-target"),
        corporateActions: [{ ...mergerCa, target: "nope" }],
      }),
    ],
  ])("rejects an unknown %s", async (what, build) => {
    const ledger = build() as typeof merger;
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(ledger.asOf) });
    await expect(loadLedger(app, sign, ledger)).rejects.toThrow(
      new RegExp(`unknown ${what} "nope"`),
    );
  });
});

describe("aggregate boundary on single-boundary ledgers", () => {
  // Each ledger needs its own clock and user; the cash-inside one is loaded here under a
  // second user so it does not collide with the portfolio-level describe above.
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(cashInside.asOf) });
    l = await loadLedger(app, sign, cashInside, "aggregate-cash-inside");
  }, 60_000);

  it("cash-inside: /networth carries the inside boundary and the same figures", async () => {
    const nw = await get(l, "/networth");
    expect(nw.gain.boundary).toBe("inside");
    expectDecimal(nw.netWorth, cashInsideExpected.value, "netWorth", ROUNDING);
    expectGain(nw.gain, cashInsideExpected, "gain[all]");
  });
});

describe("ytd", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(ytd.asOf) });
    l = await loadLedger(app, sign, ytd);
  }, 60_000);

  type Row = { instrumentId: string; ytdChangePct: string | null };
  const byKey = (rows: Row[]) => {
    const out: Record<string, string | null> = {};
    for (const [key, id] of Object.entries(l.instrumentIds)) {
      const row = rows.find((r) => r.instrumentId === id);
      if (row) {
        // Present on every row, as a number or null: never missing, never 0 for "unknown".
        expect(row, `${key}.ytdChangePct`).toHaveProperty("ytdChangePct");
        out[key] = row.ytdChangePct;
      }
    }
    return out;
  };

  it("merged /networth rows carry the hand-derived year-to-date change", async () => {
    const nw = await get(l, "/networth");
    expect(byKey(nw.holdings)).toEqual(ytdExpected);
  });

  it("each depot row carries its own hand-derived value", async () => {
    const nw = await get(l, "/networth");
    const depots = new Map<string, { holdings: Row[] }>(
      nw.byPortfolio.map((p: { portfolioId: string; holdings: Row[] }) => [p.portfolioId, p]),
    );
    const a = byKey(depots.get(l.portfolioIds.a!)!.holdings);
    const b = byKey(depots.get(l.portfolioIds.b!)!.holdings);
    expect(a).toEqual(ytdExpectedByDepot.a);
    expect(b).toEqual(ytdExpectedByDepot.b);
    // A merged row and its depot rows can disagree: depot a's priced row has a value while the
    // merged row, OR-merged fxMissing from depot b, is null.
    expect(a.dual).toBe("25");
    expect(b.dual).toBeNull();
    expect(byKey(nw.holdings).dual).toBeNull();
  });

  it("/portfolios/:id/summary rows carry it too", async () => {
    const s = await get(l, `/portfolios/${l.portfolioIds.b}/summary`);
    expect(byKey(s.holdings)).toEqual(ytdExpectedByDepot.b);
  });
});

describe("de-tax-summary: the year's figures for the tax return", () => {
  let l: LoadedLedger;
  const e = deTaxSummaryExpected;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let entry: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let taxEntry: any;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(deTaxSummary.asOf) });
    l = await loadLedger(app, sign, deTaxSummary);
    const body = await get(l, `/networth/tax/summary?year=${e.year}`);
    taxYearSummaryResponseSchema.parse(body);
    expect(body).toHaveLength(1);
    entry = body[0];
    taxEntry = (await get(l, `/networth/tax?year=${e.year}`))[0];
  }, 60_000);

  it("counts each sale once as a gain or a loss, before and after Teilfreistellung", () => {
    expect(entry.regime).toBe("DE");
    expect(entry.summary.disposals).toEqual(e.disposals);
  });

  it("reports income by kind, the Vorabpauschale (booked vs estimated) and the exempt amounts", () => {
    const s = entry.summary;
    expect(s.income).toEqual(e.income);
    expect(s.vorabpauschale).toEqual(e.vorabpauschale);
    expect(s.partialExemption.total).toBe(e.partialExemption.total);
    const bySymbol = Object.fromEntries(
      Object.entries(l.instrumentIds).map(([key, id]) => [id, key]),
    );
    const rows = Object.fromEntries(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      s.partialExemption.byInstrument.map((r: any) => [bySymbol[r.instrumentId], r]),
    );
    expect(Object.keys(rows).sort()).toEqual(["etf", "etf2", "etf3"]);
    for (const [key, want] of Object.entries(e.partialExemption.byInstrument)) {
      const { instrumentId: _id, ...got } = rows[key];
      expect(got, key).toEqual(want);
    }
  });

  it("sums withheld tax once per transaction: itemised where a document has it, else not itemised", () => {
    const { transactionIds: _ids, ...withheld } = entry.summary.withheld;
    expect(withheld).toEqual(e.withheld);
    expect(entry.summary.withheldVsEstimated).toEqual(e.withheldVsEstimated);
  });

  it("splits foreign tax into withheld, creditable, credited and not creditable, by country", () => {
    const { bankCredited, byCountry, ...totals } = entry.summary.foreignTax;
    const { byCountry: wantByCountry, ...wantTotals } = e.foreignTax;
    expect(totals).toEqual(wantTotals);
    expect(
      byCountry.map(({ transactionIds: _ids, ...c }: { transactionIds: string[] }) => c),
    ).toEqual(wantByCountry);
    expect(bankCredited).toEqual({ status: "unavailable", reason: "not_in_source_documents" });
  });

  it("lists the transactions behind each withheld kind and each country", async () => {
    const list = await get(l, "/networth/transactions?page=1&pageSize=200");
    const label = new Map<string, string>(
      list.rows.map((r: { id: string; type: string; instrument: { symbol: string } | null }) => [
        r.id,
        `${r.instrument?.symbol.split(":").at(-1) ?? "-"}:${r.type}`,
      ]),
    );
    const labels = (ids: string[]) => ids.map((id) => label.get(id) ?? id).sort();
    for (const [kind, want] of Object.entries(e.withheldIds)) {
      expect(labels(entry.summary.withheld.transactionIds[kind]), kind).toEqual(want);
    }
    for (const c of entry.summary.foreignTax.byCountry) {
      expect(labels(c.transactionIds), c.country).toEqual(
        e.byCountryIds[c.country as keyof typeof e.byCountryIds],
      );
    }
    // The list opens exactly those rows by id (the drill-down the page uses).
    const ids = entry.summary.withheld.transactionIds.notItemised as string[];
    const page = await get(l, `/networth/transactions?page=1&pageSize=50&ids=${ids.join(",")}`);
    expect(page.total).toBe(ids.length);
  });

  it("splits the estimated tax into its parts, summing to the total", () => {
    expect(entry.summary.estimatedTax).toEqual(e.estimatedTax);
    expect(entry.allowanceUsage.taxableExcess).toBe(e.taxableExcess);
    expect(entry.allowanceUsage.usedYtd).toBe(e.allowanceUsed);
  });

  it("groups the figures a filer needs and states its basis", () => {
    expect(entry.summary.filing).toEqual(e.filing);
    expect(entry.summary.basis).toEqual({
      holderSettings: "current",
      partialExemptionRates: "current",
      fxRate: "today",
    });
    expect(entry.holder.name).toBeUndefined();
  });

  it("excludes the instrument without an FX rate and names its currency", () => {
    expect(entry.fxMissingCurrencies).toEqual(e.fxMissingCurrencies);
  });

  it("agrees with /networth/tax: pot nets, credited foreign tax and estimated tax", () => {
    const u = taxEntry.allowanceUsage;
    expect(entry.summary.pots.stock.net).toBe(e.pots.stockNet);
    expect(entry.summary.pots.general.net).toBe(e.pots.generalNet);
    expect(u.stockPot.netGainLoss).toBe(e.pots.stockNet);
    expect(u.generalPot.netGainLoss).toBe(e.pots.generalNet);
    expect(u.foreignTaxCredit).toBe(e.foreignTax.credited);
    expect(u.estimatedTax).toBe(e.estimatedTax.total);
    expect(entry.allowanceUsage).toEqual(u);
    expect(entry.distribution).toEqual(taxEntry.distribution);
  });
});

describe("de-tax-summary-rates: church tax splits, a holder-specific rate does not", () => {
  let l: LoadedLedger;
  const e = deTaxSummaryRatesExpected;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(deTaxSummaryRates.asOf) });
    l = await loadLedger(app, sign, deTaxSummaryRates);
  }, 60_000);

  it("splits church tax in proportion and leaves a custom rate unsplit", async () => {
    const body = await get(l, `/networth/tax/summary?year=${e.year}`);
    taxYearSummaryResponseSchema.parse(body);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const byChurch = Object.fromEntries(body.map((b: any) => [String(b.holder.churchTax), b]));
    const church = byChurch["true"];
    const custom = byChurch["false"];
    expect(church.allowanceUsage.taxRate).toBe(e.church.taxRate);
    expect(church.summary.estimatedTax).toEqual(e.church.estimatedTax);
    expect(custom.allowanceUsage.taxRate).toBe(e.custom.taxRate);
    expect(custom.summary.estimatedTax).toEqual(e.custom.estimatedTax);
  });
});

describe("de-tax-summary-church-credit: the foreign credit reduces the KapESt before church tax and Soli", () => {
  let l: LoadedLedger;
  const e = deTaxChurchCreditExpected;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(deTaxChurchCredit.asOf) });
    l = await loadLedger(app, sign, deTaxChurchCredit);
  }, 60_000);

  const expectUsage = (u: Record<string, string>) => {
    expect(u.taxRate).toBe(e.taxRate);
    expect(u.taxableExcess).toBe(e.taxableExcess);
    expect(u.foreignTaxCredit).toBe(e.foreignTaxCredit);
    expect(u.estimatedTax).toBe(e.estimatedTax.total);
  };

  it("/networth/tax and the depot's tax route tax the reduced KapESt", async () => {
    const [holder] = await get(l, `/networth/tax?year=${e.year}`);
    expectUsage(holder.allowanceUsage);
    const depot = await get(l, `/portfolios/${l.portfolioIds.depot}/tax?year=${e.year}`);
    expectUsage(depot.allowanceUsage);
  });

  it("/networth/tax/summary splits it", async () => {
    const body = await get(l, `/networth/tax/summary?year=${e.year}`);
    taxYearSummaryResponseSchema.parse(body);
    const [holder] = body;
    expectUsage(holder.allowanceUsage);
    expect(holder.summary.estimatedTax).toEqual(e.estimatedTax);
  });
});

describe("fees: costs per year, depot, instrument and currency, by kind", () => {
  let l: LoadedLedger;
  const e = feesExpected;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const expectKinds = (got: any, want: Record<string, string>, label: string) => {
    for (const [k, v] of Object.entries(want)) expectDecimal(got?.[k], v, `${label}.${k}`);
  };
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(fees.asOf) });
    l = await loadLedger(app, sign, fees);
    body = await get(l, "/networth/fees");
  }, 60_000);

  it("totals each kind and the amount traded, and names the missing currency", () => {
    expect(body.currency).toBe("EUR");
    expectKinds(body.total, e.total, "total");
    expectKinds(body.traded, e.traded, "traded");
    expect(body.fxMissingCurrencies).toEqual(e.fxMissingCurrencies);
    expect(body.notIncluded).toEqual([
      "fund_ongoing_charges",
      "bid_ask_spread",
      "fx_conversion_markup",
      "costs_inside_the_price",
    ]);
  });

  it("splits by year, with the trading cost share of the amount traded", () => {
    expect(body.byYear.map((y: { year: number }) => y.year)).toEqual([2025, 2026]);
    for (const [year, want] of Object.entries(e.byYear)) {
      const got = body.byYear.find((y: { year: number }) => y.year === Number(year));
      const { traded, tradingCostShare, ...k } = want;
      expectKinds(got, k, `${year}`);
      expectKinds(got.traded, traded, `${year}.traded`);
      expectDecimal(
        got.tradingCostShare,
        new Decimal(tradingCostShare.numerator).div(tradingCostShare.denominator).toString(),
        `${year}.tradingCostShare`,
        "1e-15",
      );
    }
  });

  it("splits by depot, by instrument (loan legs on the financed instrument) and by currency", () => {
    for (const [key, want] of Object.entries(e.byPortfolio)) {
      const got = body.byPortfolio.find(
        (p: { portfolioId: string }) => p.portfolioId === l.portfolioIds[key],
      );
      expectKinds(got, want, `portfolio ${key}`);
    }
    expect(body.byInstrument).toHaveLength(Object.keys(e.byInstrument).length);
    for (const [key, want] of Object.entries(e.byInstrument)) {
      const id = key === "none" ? null : l.instrumentIds[key];
      const got = body.byInstrument.find(
        (r: { instrumentId: string | null }) => r.instrumentId === id,
      );
      expectKinds(got, want, `instrument ${key}`);
    }
    expect(body.byCurrency.map((c: { currency: string }) => c.currency)).toEqual(
      Object.keys(e.byCurrency),
    );
    for (const [ccy, { fxMissing, ...want }] of Object.entries(e.byCurrency)) {
      const got = body.byCurrency.find((c: { currency: string }) => c.currency === ccy);
      expect(got.fxMissing, ccy).toBe(fxMissing);
      expectKinds(got, want, `currency ${ccy}`);
    }
  });

  it("its trading fees are the fees folded into the transaction summary", async () => {
    const list = await get(l, "/networth/transactions?page=1&pageSize=1");
    expectDecimal(list.summary.totalInvested, e.summary.totalInvested, "totalInvested");
    expectDecimal(list.summary.totalProceeds, e.summary.totalProceeds, "totalProceeds");
  });

  it("?year= narrows the breakdowns to that year; they sum to its byYear row", async () => {
    const y = await get(l, "/networth/fees?year=2026");
    expect(y.year).toBe(2026);
    expect(body.year).toBeNull();
    // Lifetime figures are unchanged.
    expectKinds(y.total, e.total, "year total");
    expect(y.byYear).toEqual(body.byYear);
    const w = e.year2026;
    expect(y.byPortfolio).toHaveLength(2);
    for (const [key, want] of Object.entries(w.byPortfolio)) {
      const got = y.byPortfolio.find(
        (p: { portfolioId: string }) => p.portfolioId === l.portfolioIds[key],
      );
      expectKinds(got, want, `2026 portfolio ${key}`);
    }
    expect(y.byInstrument).toHaveLength(2);
    for (const [key, want] of Object.entries(w.byInstrument)) {
      const got = y.byInstrument.find(
        (r: { instrumentId: string | null }) => r.instrumentId === l.instrumentIds[key],
      );
      expectKinds(got, want, `2026 instrument ${key}`);
    }
    expect(y.byCurrency.map((c: { currency: string }) => c.currency)).toEqual(
      Object.keys(w.byCurrency),
    );
    for (const [ccy, want] of Object.entries(w.byCurrency)) {
      const got = y.byCurrency.find((c: { currency: string }) => c.currency === ccy);
      expectKinds(got, want, `2026 currency ${ccy}`);
    }
    // The invariant, for every year: Σ byPortfolio = Σ byInstrument = that year's byYear row,
    // kind by kind.
    for (const row of body.byYear as { year: number; [k: string]: unknown }[]) {
      const yr = await get(l, `/networth/fees?year=${row.year}`);
      for (const k of ["order", "savingsPlan", "account", "financing", "other", "total"]) {
        const sum = (rows: Record<string, string>[]) =>
          rows.reduce((acc, r) => acc.add(r[k]!), new Decimal(0)).toString();
        expectDecimal(sum(yr.byPortfolio), String(row[k]), `${row.year} Σ byPortfolio.${k}`);
        expectDecimal(sum(yr.byInstrument), String(row[k]), `${row.year} Σ byInstrument.${k}`);
      }
    }
    const bad = await app.inject({
      method: "GET",
      url: "/networth/fees?year=20x6",
      headers: l.headers,
    });
    expect(bad.statusCode).toBe(400);
  });

  it("each list row names its fee kind; the lists and the export filter on it", async () => {
    const all = await get(l, "/networth/transactions?page=1&pageSize=100");
    const counts: Record<string, number> = {};
    for (const r of all.rows as { feeKind: string | null }[]) {
      if (r.feeKind) counts[r.feeKind] = (counts[r.feeKind] ?? 0) + 1;
    }
    expect(counts).toEqual(e.rowKinds);
    const nRows = Object.values(e.rowKinds).reduce((a, b) => a + b, 0);
    expect((await get(l, "/networth/transactions?page=1&pageSize=5&hasFees=true")).total).toBe(
      nRows,
    );
    for (const [kind, n] of Object.entries(e.rowKinds)) {
      const page = await get(l, `/networth/transactions?page=1&pageSize=100&feeKind=${kind}`);
      expect(page.total, kind).toBe(n);
      expect(page.rows.every((r: { feeKind: string }) => r.feeKind === kind)).toBe(true);
    }
    const gold = await get(
      l,
      `/portfolios/${l.portfolioIds.gold}/transactions?page=1&pageSize=100&hasFees=true`,
    );
    expect(gold.total).toBe(e.rowKinds.financing);
    const csv = await app.inject({
      method: "GET",
      url: "/networth/transactions/export?feeKind=financing",
      headers: l.headers,
    });
    expect(csv.body.trimEnd().split("\r\n")).toHaveLength(e.rowKinds.financing + 1);
    for (const url of [
      "/networth/transactions?page=1&feeKind=custody",
      "/networth/transactions/export?feeKind=custody",
    ]) {
      const res = await app.inject({ method: "GET", url, headers: l.headers });
      expect(res.statusCode, url).toBe(400);
      expect(res.json()).toEqual({ error: "invalid_fee_kind" });
    }
  });

  it("answers per portfolio in its base currency", async () => {
    const gold = await get(l, `/portfolios/${l.portfolioIds.gold}/fees`);
    expect(gold.currency).toBe("IDR");
    // 200,000 + 3 × 100,000 of financing, no conversion.
    expectDecimal(gold.total.financing, "500000", "gold financing");
    expectDecimal(gold.traded.buys, "10000000", "gold traded");
  });
});

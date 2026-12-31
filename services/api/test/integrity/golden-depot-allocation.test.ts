import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { closeDb } from "../../src/db/client.js";
import {
  buildIntegrityApp,
  loadLedger,
  expectDecimal,
  type App,
  type LoadedLedger,
} from "./ledger.js";
import {
  deTaxDepotAllocationRow,
  deTaxDepotAllocationYear,
  deTaxDepotAllocationYearExpected,
} from "./ledgers/de-tax-depot-allocation-year.js";

// Per-year depot allocation golden ledger, apart from golden.test.ts for the file-size limit.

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

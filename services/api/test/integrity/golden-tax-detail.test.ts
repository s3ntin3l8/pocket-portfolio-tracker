import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { networthTaxDetailResponseSchema, taxYearDetailResponseSchema } from "@portfolio/schema";
import { closeDb } from "../../src/db/client.js";
import { buildIntegrityApp, loadLedger, type App, type LoadedLedger } from "./ledger.js";
import { taxYearDetailLedger, taxYearDetailExpected } from "./ledgers/tax-year-detail.js";

// Golden ledger for `/tax/detail`, apart from golden.test.ts for the file-size limit.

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

describe("tax-year-detail: the rows behind the German Tax page", () => {
  let l: LoadedLedger;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(taxYearDetailLedger.asOf) });
    l = await loadLedger(app, sign, taxYearDetailLedger);
  }, 60_000);

  const e = taxYearDetailExpected;

  it("/networth/tax/detail groups the sales and splits cash income per depot", async () => {
    const [entry, ...others] = networthTaxDetailResponseSchema.parse(
      await get(l, `/networth/tax/detail?year=${e.year}`),
    );
    expect(others).toEqual([]);
    expect(entry!.currency).toBe("EUR");
    expect(entry!.fxMissingCurrencies).toEqual([]);
    expect(entry!.disposals).toHaveLength(1);
    const { lots, instrumentId, ...row } = entry!.disposals[0]!;
    expect(instrumentId).toBe(l.instrumentIds.fund);
    expect(row).toEqual(e.disposal);
    expect(lots.map((x) => [x.quantity, x.proceeds, x.gain])).toEqual(e.lots);
    expect(entry!.totalProceeds).toBe(e.disposal.proceeds);
    expect(entry!.totalGain).toBe(e.disposal.gain);
    // Depot by depot, newest first within each.
    expect(entry!.dividendRows).toEqual([
      { ...e.cashRow, portfolioId: l.portfolioIds.a },
      e.dividend,
      { ...e.cashRow, portfolioId: l.portfolioIds.b },
    ]);
    expect(entry!.dividendTotalsByCurrency).toEqual(e.totals);
  });

  it("/portfolios/:id/tax/detail covers that depot alone", async () => {
    const b = taxYearDetailResponseSchema.parse(
      await get(l, `/portfolios/${l.portfolioIds.b}/tax/detail?year=${e.year}`),
    );
    expect(b.disposals).toEqual([]);
    expect(b.dividendRows).toEqual([{ ...e.cashRow, portfolioId: l.portfolioIds.b }]);
    expect(b.dividendTotalsByCurrency).toEqual([
      { currency: "EUR", gross: "10.01", tax: "0.00", net: "10.01" },
    ]);
  });
});

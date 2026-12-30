import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair } from "jose";
import { dividendEvents, instruments } from "@portfolio/db";
import type { CoreTransaction, PortfolioSummary } from "@portfolio/core";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { restOfYearForecastGross } from "../../src/routes/transactions/tax-helpers.js";

// Audit B12: the rest-of-year income forecast (fed into the FSA usage estimate) summed
// converted amounts as JS floats. These pin the Decimal version to the old results on
// ordinary fixtures and show the half-cent case where the float sum rounded wrong.

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;

const NOW = new Date("2026-06-01T12:00:00.000Z");

async function instrument(symbol: string): Promise<string> {
  const [row] = await app.db
    .insert(instruments)
    .values({ symbol, market: "XETRA", assetClass: "equity", currency: "EUR", name: symbol })
    .returning({ id: instruments.id });
  return row!.id;
}

const summaryOf = (holdings: { instrumentId: string; quantity: string }[]) =>
  ({ holdings }) as unknown as PortfolioSummary;

describe("restOfYearForecastGross — Decimal sums (audit B12)", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("matches the float result on representative fixtures (gross-up + announced)", async () => {
    const a = await instrument("FCAST-A");
    const b = await instrument("FCAST-B");
    // A: last September paid 8.50 net with 1.50 withheld → projected again this September,
    // grossed up by the trailing ratio (8.5 + 1.5) / 8.5 → 10.00.
    const coreTxns: CoreTransaction[] = [
      {
        id: "div-a",
        instrumentId: a,
        type: "dividend",
        quantity: "0",
        price: "8.5",
        fees: "0",
        tax: "1.5",
        currency: "EUR",
        executedAt: new Date("2025-09-15T00:00:00.000Z"),
      },
    ];
    // B: an announced 0.10/share on 3 shares → 0.30 (floats: 0.30000000000000004).
    await app.db
      .insert(dividendEvents)
      .values({ instrumentId: b, exDate: "2026-09-01", amountPerShare: "0.1", currency: "EUR" });

    const out = await restOfYearForecastGross(
      app,
      coreTxns,
      summaryOf([
        { instrumentId: a, quantity: "10" },
        { instrumentId: b, quantity: "3" },
      ]),
      "EUR",
      2026,
      NOW,
    );
    // Old float path: (8.5 × ((8.5 + 1.5) / 8.5) + 0.1 × 3).toFixed(2) = "10.30".
    expect(out).toBe((8.5 * ((8.5 + 1.5) / 8.5) + 0.1 * 3).toFixed(2));
    expect(out).toBe("10.30");
  });

  it("replaces only the projected payment an announced row covers", async () => {
    const dId = await instrument("FCAST-D");
    const pay = (id: string, iso: string): CoreTransaction => ({
      id,
      instrumentId: dId,
      type: "dividend",
      quantity: "0",
      price: "10",
      fees: "0",
      tax: "0",
      currency: "EUR",
      executedAt: new Date(`${iso}T00:00:00.000Z`),
    });
    // Quarterly history projects Sep 15 and Dec 15 2026 at 10 each. The announced 2.00/share
    // x 10 shares (ex-date Sep 20) covers the September slot, so December stays: 20 + 10.
    await app.db.insert(dividendEvents).values({
      instrumentId: dId,
      exDate: "2026-09-20",
      amountPerShare: "2",
      currency: "EUR",
    });
    const out = await restOfYearForecastGross(
      app,
      [pay("div-d1", "2025-09-15"), pay("div-d2", "2025-12-15")],
      summaryOf([{ instrumentId: dId, quantity: "10" }]),
      "EUR",
      2026,
      NOW,
    );
    expect(out).toBe("30.00");
  });

  it("keeps the regular projection when a special is announced near its slot", async () => {
    const eId = await instrument("FCAST-E");
    const buy = (id: string, iso: string, quantity: string): CoreTransaction => ({
      id,
      instrumentId: eId,
      type: "buy",
      quantity,
      price: "100",
      fees: "0",
      currency: "EUR",
      executedAt: new Date(`${iso}T00:00:00.000Z`),
    });
    const pay = (id: string, iso: string): CoreTransaction => ({
      id,
      instrumentId: eId,
      type: "dividend",
      quantity: "0",
      price: "10",
      fees: "0",
      tax: "0",
      currency: "EUR",
      executedAt: new Date(`${iso}T00:00:00.000Z`),
    });
    // Quarterly history of 1.00/share (10 total on 10 shares) projects Sep 15 and Dec 15 2026
    // at 10 each. The announced 5.00/share special (ex-date Sep 20) is 5x the run-rate, so it
    // is outside the amount band and consumes neither slot: 10 + 10 + 50 = 70.
    await app.db.insert(dividendEvents).values({
      instrumentId: eId,
      exDate: "2026-09-20",
      amountPerShare: "5",
      currency: "EUR",
    });
    const out = await restOfYearForecastGross(
      app,
      [buy("buy-e0", "2024-01-02", "10"), pay("div-e1", "2025-09-15"), pay("div-e2", "2025-12-15")],
      summaryOf([{ instrumentId: eId, quantity: "10" }]),
      "EUR",
      2026,
      NOW,
    );
    expect(out).toBe("70.00");
  });

  it("still replaces its slot for a regular announcement after the position grew >3x", async () => {
    const fId = await instrument("FCAST-F");
    const buy = (id: string, iso: string, quantity: string): CoreTransaction => ({
      id,
      instrumentId: fId,
      type: "buy",
      quantity,
      price: "100",
      fees: "0",
      currency: "EUR",
      executedAt: new Date(`${iso}T00:00:00.000Z`),
    });
    // The September 2025 payment of 10 was made on 1 share (10.00/share); the position grew
    // to 10 shares before today. The announced regular 10.00/share (100 total) is therefore
    // in band with the historical run-rate and replaces the projected September slot
    // instead of being double-counted alongside a projection computed from today's quantity.
    await app.db.insert(dividendEvents).values({
      instrumentId: fId,
      exDate: "2026-09-20",
      amountPerShare: "10",
      currency: "EUR",
    });
    const out = await restOfYearForecastGross(
      app,
      [
        buy("buy-f0", "2024-09-01", "1"),
        {
          id: "div-f1",
          instrumentId: fId,
          type: "dividend",
          quantity: "0",
          price: "10",
          fees: "0",
          tax: "0",
          currency: "EUR",
          executedAt: new Date("2025-09-15T00:00:00.000Z"),
        },
        buy("buy-f2", "2026-01-15", "9"),
      ],
      summaryOf([{ instrumentId: fId, quantity: "10" }]),
      "EUR",
      2026,
      NOW,
    );
    expect(out).toBe("100.00");
  });

  it("treats per-unit dividend rows as total cash for the band and projection", async () => {
    const gId = await instrument("FCAST-G");
    const buy: CoreTransaction = {
      id: "buy-g0",
      instrumentId: gId,
      type: "buy",
      quantity: "100",
      price: "100",
      fees: "0",
      currency: "EUR",
      executedAt: new Date("2024-01-02T00:00:00.000Z"),
    };
    // Per-unit rows: quantity 100 x price 0.50 = 50 net per payment (0.50/share).
    const pay = (id: string, iso: string): CoreTransaction => ({
      id,
      instrumentId: gId,
      type: "dividend",
      quantity: "100",
      price: "0.5",
      fees: "0",
      tax: "0",
      currency: "EUR",
      executedAt: new Date(`${iso}T00:00:00.000Z`),
    });
    await app.db.insert(dividendEvents).values({
      instrumentId: gId,
      exDate: "2026-09-20",
      amountPerShare: "0.5",
      currency: "EUR",
    });
    const out = await restOfYearForecastGross(
      app,
      [buy, pay("div-g1", "2025-09-15"), pay("div-g2", "2025-12-15")],
      summaryOf([{ instrumentId: gId, quantity: "100" }]),
      "EUR",
      2026,
      NOW,
    );
    // A regular 0.50/share announcement replaces the September slot, leaving December: 50 + 50.
    expect(out).toBe("100.00");
  });

  it("rounds the exact half-cent the float sum got wrong", async () => {
    const c = await instrument("FCAST-C");
    await app.db
      .insert(dividendEvents)
      .values({ instrumentId: c, exDate: "2026-10-01", amountPerShare: "1.005", currency: "EUR" });
    const out = await restOfYearForecastGross(
      app,
      [],
      summaryOf([{ instrumentId: c, quantity: "1" }]),
      "EUR",
      2026,
      NOW,
    );
    // Float: (1.005).toFixed(2) === "1.00" (1.00499…); the exact value rounds to 1.01.
    expect((1.005).toFixed(2)).toBe("1.00");
    expect(out).toBe("1.01");
  });

  it("is 0 outside the current year", async () => {
    expect(await restOfYearForecastGross(app, [], summaryOf([]), "EUR", 2025, NOW)).toBe("0");
  });
});

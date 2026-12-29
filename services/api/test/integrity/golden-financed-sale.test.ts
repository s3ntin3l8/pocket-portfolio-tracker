import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { closeDb } from "../../src/db/client.js";
import { buildIntegrityApp, loadLedger, type App, type LoadedLedger } from "./ledger.js";
import { financedSaleExpected, financedSaleLedger } from "./ledgers/financed-sale.js";

let app: App;
let ledger: LoadedLedger;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(financedSaleLedger.asOf) });
  const setup = await buildIntegrityApp();
  app = setup.app;
  ledger = await loadLedger(app, setup.sign, financedSaleLedger);
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  await app.close();
  await closeDb();
  delete process.env.AUTHENTIK_ISSUER;
  delete process.env.AUTHENTIK_AUDIENCE;
  delete process.env.RATE_LIMIT_MAX;
});

it.each(["half", "full"] as const)(
  "allocates total-paid financing in the %s sale",
  async (depot) => {
    const url = `/portfolios/${ledger.portfolioIds[depot]}`;
    const expected = financedSaleExpected[depot];
    const summary = await app.inject({
      method: "GET",
      url: `${url}/summary?costBasis=total_paid`,
      headers: ledger.headers,
    });
    const trades = await app.inject({
      method: "GET",
      url: `${url}/trades?costBasis=total_paid`,
      headers: ledger.headers,
    });
    expect(summary.statusCode).toBe(200);
    expect(trades.statusCode).toBe(200);
    expect(summary.json().gain).toMatchObject({
      costOfOpen: expected.cost,
      realized: expected.realized,
      unrealized: expected.unrealized,
    });
    expect(trades.json()).toMatchObject({
      totalRealized: expected.realized,
      trades: [
        {
          invested: expected.invested,
          realizedPnL: expected.realized,
          unrealizedPnL: expected.unrealized,
        },
      ],
    });
  },
);

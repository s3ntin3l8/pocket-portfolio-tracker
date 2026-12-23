import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq, sql } from "drizzle-orm";
import { fxRates, instruments, portfolioSnapshots, transactions, users } from "@portfolio/db";
import { FixtureProvider, MarketDataService } from "@portfolio/market-data";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { overrideMarketData, invalidateMarketData } from "../../src/services/market-data.js";

// GET /networth/contributions/export and /portfolios/:id/contributions/export (CSV,
// docs/contributions-export.md). Both share a 10-a-minute limit per credential that
// RATE_LIMIT_MAX does not raise: keep each token's export requests under it.

// A provider that would serve a rate, so a read-scoped request that fetched one would show.
const FX_URL = "https://fx.test/latest";
process.env.FX_BASE_URL = FX_URL;
const fetchMock = vi.fn(async (input: string | URL | Request) => {
  void input;
  return new Response(JSON.stringify({ rates: { EUR: 0.9 } }), { status: 200 });
});
vi.stubGlobal("fetch", fetchMock);

const ISSUER = "https://auth.test/application/o/portfolio-contrib-export/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;
let stockId: string;
let usdStockId: string;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const token = (sub: string) =>
  new SignJWT({ email: `${sub}@example.com` })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);

async function user(sub: string) {
  const t = await token(sub);
  await app.inject({ method: "GET", url: "/me", headers: auth(t) });
  await app.db.update(users).set({ displayCurrency: "EUR" }).where(eq(users.authSub, sub));
  return t;
}

async function portfolio(t: string, name: string, cashCounted: boolean, extra = {}) {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name, baseCurrency: "EUR", cashCounted, ...extra },
  });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}

async function holder(t: string, name: string) {
  const res = await app.inject({
    method: "POST",
    url: "/account-holders",
    headers: auth(t),
    payload: { name, type: "self" },
  });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}

const cash = (
  portfolioId: string,
  type: "deposit" | "withdrawal",
  amount: string,
  day: string,
) => ({
  portfolioId,
  type,
  quantity: "0",
  price: amount,
  currency: "EUR",
  executedAt: new Date(`${day}T10:00:00Z`),
});

const buy = (
  portfolioId: string,
  quantity: string,
  price: string,
  day: string,
  instrumentId = stockId,
  currency = "EUR",
) => ({
  portfolioId,
  instrumentId,
  type: "buy" as const,
  quantity,
  price,
  currency,
  executedAt: new Date(`${day}T10:00:00Z`),
});

const snapshot = (portfolioId: string, date: string, netWorth: string) => ({
  portfolioId,
  date,
  netWorth,
  marketValue: netWorth,
  effectiveFlow: "0",
  currency: "EUR",
});

const get = (t: string, url: string) => app.inject({ method: "GET", url, headers: auth(t) });

/** The file's lines, after checking the BOM and that every line ends in CRLF. */
function lines(body: string): string[] {
  expect(body.startsWith("\uFEFF")).toBe(true);
  expect(body.endsWith("\r\n")).toBe(true);
  const out = body.slice(1, -2).split("\r\n");
  expect(out.some((l) => l.includes("\n"))).toBe(false);
  return out;
}
const dataRows = (body: string) =>
  lines(body)
    .slice(1)
    .filter((l) => !l.startsWith("#"))
    .map((l) => l.split(","));

/** Every month from `first` through the current one. */
function monthsFrom(first: string): string[] {
  const out: string[] = [];
  const d = new Date(`${first}-01T00:00:00Z`);
  while (d.toISOString().slice(0, 7) <= new Date().toISOString().slice(0, 7)) {
    out.push(d.toISOString().slice(0, 7));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

const BASIS =
  "# net contributed on each depot's own cash boundary at today's FX rate; value is the month's last snapshot at that snapshot's rate";

beforeAll(async () => {
  const kp = await generateKeyPair("ES256");
  privateKey = kp.privateKey;
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.RATE_LIMIT_MAX = "10000";
  app = await buildApp({ authKey: kp.publicKey });
  overrideMarketData(new MarketDataService([new FixtureProvider({})]));
  const [eur, usd] = await app.db
    .insert(instruments)
    .values([
      { symbol: "CEXP-E", market: "XETRA", assetClass: "equity", currency: "EUR", name: "E AG" },
      { symbol: "CEXP-U", market: "NASDAQ", assetClass: "equity", currency: "USD", name: "U Inc" },
    ])
    .returning();
  stockId = eur!.id;
  usdStockId = usd!.id;
});

afterAll(async () => {
  invalidateMarketData();
  vi.unstubAllGlobals();
  delete process.env.FX_BASE_URL;
  delete process.env.AUTHENTIK_ISSUER;
  delete process.env.AUTHENTIK_AUDIENCE;
  delete process.env.RATE_LIMIT_MAX;
  await app.close();
  await closeDb();
});

describe("contributions CSV export", () => {
  let owner: string;
  let savings: string;
  let broker: string;
  let holderId: string;

  // Hand-derived ledger. "Alpha savings" counts cash (contribution = deposits − withdrawals);
  // "=Broker" does not (contribution = buys; its deposit is ignored).
  //   2025-01: +1000 deposit          | +500 buy (5 × 100)   → 1500
  //   2025-03: −200 withdrawal        | +300 buy (1 × 300)   →  100
  // Month-end values: 2025-01 = 1010 + 600 (the later savings snapshot wins);
  // 2025-02 none; 2025-03 = 900 + the broker's carried 600.
  beforeAll(async () => {
    owner = await user("contrib-export-owner");
    holderId = await holder(owner, "Me");
    savings = await portfolio(owner, "Alpha savings", true, { accountHolderId: holderId });
    broker = await portfolio(owner, "=Broker", false);
    await app.db
      .insert(transactions)
      .values([
        cash(savings, "deposit", "1000", "2025-01-10"),
        cash(savings, "withdrawal", "200", "2025-03-05"),
        cash(broker, "deposit", "5000", "2025-01-02"),
        buy(broker, "5", "100", "2025-01-20"),
        buy(broker, "1", "300", "2025-03-15"),
      ]);
    await app.db
      .insert(portfolioSnapshots)
      .values([
        snapshot(savings, "2025-01-15", "990"),
        snapshot(savings, "2025-01-31", "1010"),
        snapshot(broker, "2025-01-31", "600"),
        snapshot(savings, "2025-03-31", "900"),
      ]);
  });

  it("writes one row per month with each depot on its own boundary", async () => {
    const res = await get(owner, "/networth/contributions/export");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-disposition"]).toMatch(
      /^attachment; filename="contributions-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(res.headers["x-fx-missing-currencies"]).toBeUndefined();

    const later = monthsFrom("2025-04").map((m) => `${m},0,1600,,EUR,0,0`);
    expect(lines(res.body)).toEqual([
      "month,net_contributed,cumulative_net_contributed,value,currency,net_contributed:'=Broker,net_contributed:Alpha savings",
      "2025-01,1500,1500,1610,EUR,500,1000",
      "2025-02,0,1500,,EUR,0,0",
      "2025-03,100,1600,1500,EUR,300,-200",
      ...later,
      BASIS,
    ]);
  });

  it("agrees month by month with GET /networth/contributions", async () => {
    for (const query of ["", `?holderId=${holderId}`]) {
      const json = (await get(owner, `/networth/contributions${query}`)).json();
      const res = await get(owner, `/networth/contributions/export${query}`);
      const nonZero = dataRows(res.body)
        .filter((r) => r[1] !== "0")
        .map((r) => ({ month: r[0], contributed: r[1] }));
      expect(nonZero).toEqual(json.series);
    }
  });

  it("narrows to one holder, and to one depot", async () => {
    const mine = await get(owner, `/networth/contributions/export?holderId=${holderId}`);
    expect(lines(mine.body).slice(0, 4)).toEqual([
      "month,net_contributed,cumulative_net_contributed,value,currency,net_contributed:Alpha savings",
      "2025-01,1000,1000,1010,EUR,1000",
      "2025-02,0,1000,,EUR,0",
      "2025-03,-200,800,900,EUR,-200",
    ]);

    const depot = await get(owner, `/portfolios/${broker}/contributions/export`);
    expect(depot.statusCode).toBe(200);
    expect(lines(depot.body).slice(0, 4)).toEqual([
      "month,net_contributed,cumulative_net_contributed,value,currency,net_contributed:'=Broker",
      "2025-01,500,500,600,EUR,500",
      "2025-02,0,500,,EUR,0",
      "2025-03,300,800,,EUR,300",
    ]);
  });

  it("is a header-only file without contributions", async () => {
    const t = await user("contrib-export-empty");
    const res = await get(t, "/networth/contributions/export");
    expect(res.statusCode).toBe(200);
    expect(lines(res.body)).toEqual([
      "month,net_contributed,cumulative_net_contributed,value,currency",
      BASIS,
    ]);
  });

  it("404s a foreign holder and another user's portfolio", async () => {
    const other = await user("contrib-export-other");
    const foreign = await get(other, `/networth/contributions/export?holderId=${holderId}`);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().error).toBe("holder_not_found");
    const depot = await get(other, `/portfolios/${savings}/contributions/export`);
    expect(depot.statusCode).toBe(404);
  });

  it("excludes a currency without a rate and lets a read-scoped token read it", async () => {
    const t = await user("contrib-export-fx");
    const clean = await portfolio(t, "Clean", false);
    const mixed = await portfolio(t, "Mixed", false);
    await app.db
      .insert(transactions)
      .values([
        buy(clean, "1", "10", "2025-01-05"),
        buy(mixed, "2", "50", "2025-01-06"),
        buy(mixed, "1", "999", "2025-01-07", usdStockId, "USD"),
      ]);
    const minted = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(t),
      payload: { name: "read", scope: "read" },
    });
    expect(minted.statusCode).toBe(201);

    const fxRowCount = async () => {
      const [row] = await app.db.select({ n: sql<number>`count(*)::int` }).from(fxRates);
      return Number(row!.n);
    };
    const rowsBefore = await fxRowCount();
    fetchMock.mockClear();
    const res = await get(minted.json().token as string, "/networth/contributions/export");
    expect(res.statusCode).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await fxRowCount()).toBe(rowsBefore);

    expect(res.headers["x-fx-missing-currencies"]).toBe("USD");
    const out = lines(res.body);
    // The scope keeps what converts (10 + 100); "Mixed" has no complete series of its own.
    expect(out[1]).toBe("2025-01,110,110,,EUR,10,");
    expect(dataRows(res.body).every((r) => r[6] === "")).toBe(true);
    expect(out.slice(-2)).toEqual([BASIS, "# no FX rate, amounts excluded: USD"]);
  });
});

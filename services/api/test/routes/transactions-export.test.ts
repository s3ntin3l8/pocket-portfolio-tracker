import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { sql } from "drizzle-orm";
import { instruments, transactions } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

// GET /portfolios/:id/transactions/export and /networth/transactions/export (CSV).
// Both routes share a literal 10-a-minute limit per credential that RATE_LIMIT_MAX does not
// raise: keep this suite's export requests per token under it (the read-scoped token's request
// counts against its own key), or split cases across tokens.

const ISSUER = "https://auth.test/application/o/portfolio-export/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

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

async function portfolio(t: string, name: string, cashCounted = true) {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name, baseCurrency: "EUR", cashCounted },
  });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}

const lines = (body: string) =>
  body
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split("\r\n");

describe("transactions CSV export", () => {
  let owner: string;
  let pf: string;
  let investOnly: string;
  let instrumentId: string;

  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });

    owner = await token("export-owner");
    await app.inject({ method: "GET", url: "/me", headers: auth(owner) });
    pf = await portfolio(owner, "Main, depot");
    investOnly = await portfolio(owner, "Invest only", false);
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "EXP-A",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Alpha AG",
        isin: "DE000EXPA001",
      })
      .returning();
    instrumentId = inst!.id;
    await app.db.insert(transactions).values([
      {
        portfolioId: pf,
        instrumentId,
        type: "buy",
        quantity: "10",
        price: "100",
        fees: "1.5",
        currency: "EUR",
        executedAt: new Date("2025-03-01T10:00:00Z"),
        source: "csv",
        externalId: "ext-1",
        description: 'bought "A", first lot',
      },
      {
        portfolioId: pf,
        instrumentId,
        type: "sell",
        quantity: "4",
        price: "120",
        fees: "1",
        tax: "5.27",
        currency: "EUR",
        executedAt: new Date("2025-09-01T10:00:00Z"),
        description: "=SUM(A1:A2)",
      },
      {
        portfolioId: pf,
        type: "deposit",
        quantity: "0",
        price: "500",
        currency: "EUR",
        executedAt: new Date("2024-12-01T10:00:00Z"),
      },
      // Hidden in the list of an invest-only portfolio, so hidden in its export too.
      {
        portfolioId: investOnly,
        type: "deposit",
        quantity: "0",
        price: "50",
        currency: "EUR",
        executedAt: new Date("2025-01-01T10:00:00Z"),
      },
    ]);

    // Another user's rows must never appear.
    const other = await token("export-other");
    await app.inject({ method: "GET", url: "/me", headers: auth(other) });
    const otherPf = await portfolio(other, "Other");
    await app.db.insert(transactions).values({
      portfolioId: otherPf,
      type: "deposit",
      quantity: "0",
      price: "999",
      currency: "EUR",
      executedAt: new Date("2025-02-01T10:00:00Z"),
      description: "not yours",
    });
  });

  afterAll(async () => {
    await app.close();
    closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("requires authentication; 404 on another user's portfolio", async () => {
    expect(
      (await app.inject({ method: "GET", url: "/networth/transactions/export" })).statusCode,
    ).toBe(401);
    const other = await token("export-other");
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${pf}/transactions/export`,
      headers: auth(other),
    });
    expect(res.statusCode).toBe(404);
  });

  it("is a UTF-8 CSV with a BOM, a header, quoting and the formula guard", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${pf}/transactions/export`,
      headers: auth(owner),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="transactions-/);
    expect(res.body.startsWith("\uFEFF")).toBe(true);
    const [header, ...rows] = lines(res.body);
    expect(header).toBe(
      "date,type,portfolio,symbol,isin,name,quantity,price,currency,fees,tax,amount,source,external_id,note,status",
    );
    // Newest first: sell, buy, deposit.
    expect(rows).toEqual([
      `2025-09-01T10:00:00.000Z,sell,"Main, depot",EXP-A,DE000EXPA001,Alpha AG,4,120,EUR,1,5.27,473.73,manual,,'=SUM(A1:A2),normal`,
      `2025-03-01T10:00:00.000Z,buy,"Main, depot",EXP-A,DE000EXPA001,Alpha AG,10,100,EUR,1.5,,-1001.5,csv,ext-1,"bought ""A"", first lot",normal`,
      `2024-12-01T10:00:00.000Z,deposit,"Main, depot",,,,0,500,EUR,0,,500,manual,,,normal`,
    ]);
  });

  it("honours the list's filters, and matches the list's total", async () => {
    const sells = await app.inject({
      method: "GET",
      url: `/portfolios/${pf}/transactions/export?type=sell`,
      headers: auth(owner),
    });
    expect(lines(sells.body)).toHaveLength(2);
    const y2025 = await app.inject({
      method: "GET",
      url: `/networth/transactions/export?year=2025&q=Alpha`,
      headers: auth(owner),
    });
    const list = await app.inject({
      method: "GET",
      url: `/networth/transactions?page=1&pageSize=50&year=2025&q=Alpha`,
      headers: auth(owner),
    });
    expect(lines(y2025.body)).toHaveLength(list.json().total + 1);
    expect(list.json().total).toBe(2);
  });

  it("all portfolios: only the caller's rows, each portfolio's cash boundary applied", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/networth/transactions/export",
      headers: auth(owner),
    });
    expect(res.body).not.toContain("not yours");
    expect(res.body).not.toContain("Invest only");
    const list = await app.inject({
      method: "GET",
      url: "/networth/transactions?page=1&pageSize=50",
      headers: auth(owner),
    });
    expect(lines(res.body)).toHaveLength(list.json().total + 1);
  });

  it("holderId narrows to that holder's portfolios, never another user's", async () => {
    // Its own user: the other cases count the owner's rows.
    const user = await token("export-holders");
    await app.inject({ method: "GET", url: "/me", headers: auth(user) });
    const holderIds: string[] = [];
    for (const [i, name] of ["Holder one", "Holder two"].entries()) {
      const holder = await app.inject({
        method: "POST",
        url: "/account-holders",
        headers: auth(user),
        payload: { name, type: "self" },
      });
      expect(holder.statusCode).toBe(201);
      holderIds.push(holder.json().id as string);
      const depot = await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(user),
        payload: {
          name: `${name} depot`,
          baseCurrency: "EUR",
          cashCounted: true,
          accountHolderId: holderIds[i],
        },
      });
      expect(depot.statusCode).toBe(201);
      await app.db.insert(transactions).values({
        portfolioId: depot.json().id as string,
        type: "deposit",
        quantity: "0",
        price: String(i + 1),
        currency: "EUR",
        executedAt: new Date("2025-06-01T10:00:00Z"),
        description: `row of ${name}`,
      });
    }
    const get = (t: string, holderId: string) =>
      app.inject({
        method: "GET",
        url: `/networth/transactions/export?holderId=${holderId}`,
        headers: auth(t),
      });
    const own = await get(user, holderIds[0]!);
    expect(own.statusCode).toBe(200);
    expect(lines(own.body)).toHaveLength(2);
    expect(own.body).toContain("row of Holder one");
    expect(own.body).not.toContain("row of Holder two");

    const foreign = await get(owner, holderIds[0]!);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toEqual({ error: "holder_not_found" });

    expect((await get(user, "abc")).statusCode).toBe(404);
  });

  it("a read-scoped token may read it", async () => {
    const minted = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(owner),
      payload: { name: "export", scope: "read" },
    });
    expect(minted.statusCode).toBe(201);
    const res = await app.inject({
      method: "GET",
      url: "/networth/transactions/export",
      headers: auth(minted.json().token as string),
    });
    expect(res.statusCode).toBe(200);
  });

  it("rows differing below a millisecond are neither skipped nor repeated across batches", async () => {
    const micro = await portfolio(owner, "Micro");
    // 1,200 rows within one millisecond, a microsecond apart: a cursor in JS milliseconds
    // would lose or repeat them at every batch boundary.
    await app.db.execute(sql`
      INSERT INTO transactions (portfolio_id, type, quantity, price, currency, executed_at)
      SELECT ${micro}::uuid, 'deposit', 0, k + 1, 'EUR',
             '2025-05-05T10:00:00Z'::timestamptz + make_interval(secs => k / 1000000.0 / 2)
      FROM generate_series(0, 1199) AS k`);
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${micro}/transactions/export`,
      headers: auth(owner),
    });
    const amounts = lines(res.body)
      .slice(1)
      .map((r) => r.split(",")[11]);
    expect(amounts).toHaveLength(1_200);
    expect(new Set(amounts).size).toBe(1_200);
  });

  it("amount follows cashFlow: cash_neutral moves only fees, a draft shows its confirmed amount", async () => {
    const pf2 = await portfolio(owner, "Statuses");
    await app.db.insert(transactions).values([
      {
        portfolioId: pf2,
        instrumentId,
        type: "buy",
        quantity: "2",
        price: "50",
        fees: "0.5",
        currency: "EUR",
        status: "cash_neutral",
        executedAt: new Date("2025-04-03T10:00:00Z"),
      },
      {
        portfolioId: pf2,
        instrumentId,
        type: "buy",
        quantity: "1",
        price: "40",
        currency: "EUR",
        status: "draft",
        executedAt: new Date("2025-04-02T10:00:00Z"),
      },
      {
        portfolioId: pf2,
        type: "transfer_in",
        instrumentId,
        quantity: "1",
        price: "40",
        fees: "0.00000005",
        currency: "EUR",
        executedAt: new Date("2025-04-01T10:00:00Z"),
      },
    ]);
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${pf2}/transactions/export`,
      headers: auth(owner),
    });
    const amounts = lines(res.body)
      .slice(1)
      .map((r) => [r.split(",")[11], r.split(",").at(-1)]);
    expect(amounts).toEqual([
      ["-0.5", "cash_neutral"],
      ["-40", "draft"],
      // Dust: a plain decimal, not 5e-8.
      ["-0.00000005", "normal"],
    ]);
  });

  it("a malformed instrumentId is a 400", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/networth/transactions/export?instrumentId=abc",
      headers: auth(owner),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "invalid_instrument_id" });
  });

  it("streams a large set across batches", async () => {
    const big = await portfolio(owner, "Big");
    await app.db.insert(transactions).values(
      Array.from({ length: 1_200 }, (_, i) => ({
        portfolioId: big,
        type: "deposit" as const,
        quantity: "0",
        price: String(i + 1),
        currency: "EUR",
        // Same timestamp for pairs, so the keyset's id tie-break is exercised.
        executedAt: new Date(Date.UTC(2025, 0, 1) + Math.floor(i / 2) * 60_000),
      })),
    );
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${big}/transactions/export`,
      headers: auth(owner),
    });
    const rows = lines(res.body).slice(1);
    expect(rows).toHaveLength(1_200);
    const amounts = new Set(rows.map((r) => r.split(",")[11]));
    expect(amounts.size).toBe(1_200);
  });
});

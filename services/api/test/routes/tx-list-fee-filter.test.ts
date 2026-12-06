import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { instruments, loans, transactions } from "@portfolio/db";
import { paginatedTransactionsResponseSchema } from "@portfolio/schema";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

// The fee filter's edge cases (docs/fees.md "Fee kind on each transaction"): a row matches a kind
// when any of its cost parts has it; `hasFees` must be a boolean.

const ISSUER = "https://auth.test/application/o/portfolio-fee-filter/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let headers: { authorization: string };
let pf: string;
let feeLeg: string;

beforeAll(async () => {
  const kp = await generateKeyPair("ES256");
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.RATE_LIMIT_MAX = "10000";
  app = await buildApp({ authKey: kp.publicKey });
  const token = await new SignJWT({ email: "fees@example.com" })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject("fee-filter-user")
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(kp.privateKey);
  headers = { authorization: `Bearer ${token}` };
  await app.inject({ method: "GET", url: "/me", headers });
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers,
    payload: { name: "Gold plan", baseCurrency: "IDR", cashCounted: true },
  });
  pf = res.json().id;
  const [g] = await app.db
    .insert(instruments)
    .values({
      symbol: "FEEFILTER-G",
      market: "ANTAM",
      assetClass: "gold",
      currency: "IDR",
      name: "Gold",
    })
    .returning();
  const [loan] = await app.db
    .insert(loans)
    .values({
      portfolioId: pf,
      instrumentId: g!.id,
      purchasePrice: "1000000",
      principal: "800000",
      marginTotal: "100000",
      tenorMonths: 12,
      startDate: "2025-02-03",
      currency: "IDR",
    })
    .returning({ id: loans.id });
  const rows = await app.db
    .insert(transactions)
    .values([
      // A loan's admin fee leg that also books a fee of its own: financing 20,000 + other 500.
      {
        portfolioId: pf,
        type: "fee",
        quantity: "0",
        price: "20000",
        fees: "500",
        loanId: loan!.id,
        currency: "IDR",
        executedAt: new Date("2025-02-03T10:00:00Z"),
      },
      // A custody fee: account.
      {
        portfolioId: pf,
        type: "fee",
        quantity: "0",
        price: "15000",
        currency: "IDR",
        executedAt: new Date("2025-03-01T10:00:00Z"),
      },
      {
        portfolioId: pf,
        type: "deposit",
        quantity: "0",
        price: "1000000",
        currency: "IDR",
        executedAt: new Date("2025-01-01T10:00:00Z"),
      },
    ])
    .returning({ id: transactions.id });
  feeLeg = rows[0]!.id;
});

afterAll(async () => {
  await app.close();
  closeDb();
  delete process.env.AUTHENTIK_ISSUER;
  delete process.env.AUTHENTIK_AUDIENCE;
  delete process.env.RATE_LIMIT_MAX;
});

const list = async (qs: string) => {
  const res = await app.inject({
    method: "GET",
    url: `/portfolios/${pf}/transactions?page=1&pageSize=50${qs}`,
    headers,
  });
  return res;
};

describe("fee filter", () => {
  it("labels the loan fee leg financing and matches it for both of its kinds", async () => {
    const all = paginatedTransactionsResponseSchema.parse((await list("")).json());
    const byId = new Map(all.rows.map((r) => [r.id, r.feeKind]));
    expect(byId.get(feeLeg)).toBe("financing");
    expect([...byId.values()].sort()).toEqual(["account", "financing", null].sort());
    for (const [kind, n] of [
      ["financing", 1],
      ["other", 1],
      ["account", 1],
      ["order", 0],
    ] as const) {
      const page = (await list(`&feeKind=${kind}`)).json();
      expect(page.total, kind).toBe(n);
    }
    expect((await list("&feeKind=other")).json().rows[0].id).toBe(feeLeg);
  });

  it("hasFees takes true/1, false/0 means no filter, anything else is a 400", async () => {
    expect((await list("&hasFees=true")).json().total).toBe(2);
    expect((await list("&hasFees=1")).json().total).toBe(2);
    expect((await list("&hasFees=false")).json().total).toBe(3);
    // An empty value is absent, as an empty `year` is.
    expect((await list("&hasFees=&feeKind=")).json().total).toBe(3);
    const bad = await list("&hasFees=yes");
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: "invalid_fee_kind" });
  });
});

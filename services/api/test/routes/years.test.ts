import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { yearLedgerResponseSchema } from "@portfolio/schema";
import { fxRates, instruments, portfolioSnapshots, transactions, users } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

// GET /networth/years and /portfolios/:id/years — the routes' edges. The figures are pinned by
// the `years` golden ledger (test/integrity/ledgers/years.ts).

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function token(sub: string) {
  const t = await new SignJWT({ email: `${sub}@example.com` })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
  await app.inject({ method: "GET", url: "/me", headers: auth(t) });
  await app.db.update(users).set({ displayCurrency: "EUR" }).where(eq(users.authSub, sub));
  return t;
}

async function depot(t: string, opts: { holder?: boolean; allowance?: string } = {}) {
  let accountHolderId: string | undefined;
  if (opts.holder !== false) {
    const h = await app.inject({
      method: "POST",
      url: "/account-holders",
      headers: auth(t),
      payload: { name: "Holder", type: "self", taxAllowanceAnnual: "100" },
    });
    expect(h.statusCode).toBe(201);
    accountHolderId = h.json().id as string;
  }
  const p = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: {
      name: "Depot",
      baseCurrency: "EUR",
      ...(accountHolderId ? { accountHolderId } : {}),
      ...(opts.allowance ? { taxAllowanceAnnual: opts.allowance } : {}),
    },
  });
  expect(p.statusCode).toBe(201);
  const portfolioId = p.json().id as string;
  const tx = await app.inject({
    method: "POST",
    url: `/portfolios/${portfolioId}/transactions`,
    headers: auth(t),
    payload: {
      type: "interest",
      quantity: "0",
      price: "300",
      currency: "EUR",
      executedAt: "2025-06-01T00:00:00.000Z",
    },
  });
  expect(tx.statusCode).toBe(201);
  return { holderId: accountHolderId, portfolioId };
}

const years = async (t: string, url = "/networth/years") => {
  const res = await app.inject({ method: "GET", url, headers: auth(t) });
  expect(res.statusCode, url).toBe(200);
  return yearLedgerResponseSchema.parse(res.json());
};

describe("GET /networth/years and /portfolios/:id/years", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
  });

  afterAll(async () => {
    await app.close();
    closeDb();
  });

  it("requires authentication", async () => {
    expect((await app.inject({ method: "GET", url: "/networth/years" })).statusCode).toBe(401);
  });

  it("an account with no portfolios: no rows, and the integrity check still runs", async () => {
    const t = await token("years-empty");
    expect((await years(t)).years).toEqual([]);
    const integrity = await app.inject({ method: "GET", url: "/me/integrity", headers: auth(t) });
    expect(integrity.statusCode).toBe(200);
  });

  it("a row per year from the first transaction; 404 on another user's holder", async () => {
    const t = await token("years-rows");
    const { holderId } = await depot(t, { allowance: "100" });
    const body = await years(t, `/networth/years?holderId=${holderId}`);
    const current = new Date().getUTCFullYear();
    expect(body.years.map((y) => y.year)).toEqual(
      Array.from({ length: current - 2024 }, (_, i) => 2025 + i),
    );
    const y2025 = body.years[0]!;
    // 300 of interest, allowance 100: excess 200 × 26.375% = 52.75.
    // The 100 allowance is used up by the 300.
    expect(y2025.tax).toEqual({
      estimated: "52.75",
      allowanceUsed: "100.00",
      unavailable: null,
      partial: false,
    });
    expect(y2025.income.net).toBe("300");
    // Account interest (no paying instrument): all of the year's income is cash interest.
    expect(y2025.income.cashInterest).toBe("300");
    expect(body.years.at(-1)!.ytd).toBe(true);

    const other = await token("years-other");
    const res = await app.inject({
      method: "GET",
      url: `/networth/years?holderId=${holderId}`,
      headers: auth(other),
    });
    expect(res.statusCode).toBe(404);
  });

  it("expected rest of year: /income's forecast on the ytd row, null on finished years", async () => {
    const t = await token("years-expected");
    const { portfolioId } = await depot(t);
    // Last month's interest is carried forward, so the forecast is not zero (bar on 31 Dec).
    const lastMonth = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const tx = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "interest",
        quantity: "0",
        price: "365",
        currency: "EUR",
        executedAt: lastMonth,
      },
    });
    expect(tx.statusCode).toBe(201);
    for (const [ledgerUrl, incomeUrl] of [
      ["/networth/years", "/networth/income"],
      [`/portfolios/${portfolioId}/years`, `/portfolios/${portfolioId}/income`],
    ] as const) {
      const body = await years(t, ledgerUrl);
      const income = await app.inject({ method: "GET", url: incomeUrl, headers: auth(t) });
      expect(body.years.at(-1)!.income.expectedRestOfYear).toBe(income.json().forecastRestOfYear);
      for (const row of body.years.slice(0, -1)) {
        expect(row.income.expectedRestOfYear).toBeNull();
      }
    }
  });

  it("a ytd row with nothing to expect says 0, not null", async () => {
    const t = await token("years-expected-zero");
    const p = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "Depot", baseCurrency: "EUR" },
    });
    const portfolioId = p.json().id as string;
    const tx = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "deposit",
        quantity: "0",
        price: "10",
        currency: "EUR",
        executedAt: new Date().toISOString(),
      },
    });
    expect(tx.statusCode).toBe(201);
    for (const url of ["/networth/years", `/portfolios/${portfolioId}/years`]) {
      const body = await years(t, url);
      expect(body.years.at(-1)!.income.expectedRestOfYear).toBe("0");
    }
  });

  it("a year whose rows all lack an FX rate still has its row", async () => {
    const t = await token("years-fx-first");
    const { portfolioId } = await depot(t, { allowance: "100" });
    const [nok] = await app.db
      .insert(instruments)
      .values({
        symbol: "YEARS-NOK",
        market: "OSE",
        assetClass: "equity",
        currency: "NOK",
        name: "N",
      })
      .returning();
    await app.db.insert(transactions).values({
      portfolioId,
      instrumentId: nok!.id,
      type: "buy",
      quantity: "1",
      price: "100",
      fees: "2",
      currency: "NOK",
      executedAt: new Date("2023-05-02"),
    });
    const body = await years(t);
    // The NOK buy (no rate) is the first transaction: 2023 is a row, with nothing converted in it.
    expect(body.years[0]!.year).toBe(2023);
    expect(body.years[0]!.netContributed).toBe("0");
    expect(body.fxMissingCurrencies).toContain("NOK");
  });

  it("no FSA allocation: no German estimate, and a depot outside the tax is flagged partial", async () => {
    const t = await token("years-no-fsa");
    await depot(t);
    const [row] = (await years(t)).years;
    expect(row!.tax).toEqual({
      estimated: null,
      allowanceUsed: null,
      unavailable: "no_tax_allowance",
      partial: true,
    });
  });

  it("under the Indonesian regime the estimate is the regime's own", async () => {
    const t = await token("years-id");
    const { portfolioId } = await depot(t, { holder: false });
    const pref = await app.inject({
      method: "PUT",
      url: "/me/preferences",
      headers: auth(t),
      payload: { taxRegime: "ID" },
    });
    expect(pref.statusCode).toBe(200);
    const body = await years(t);
    expect(body.regime).toBe("ID");
    const [row] = body.years;
    // EUR interest with no portfolio country is foreign income: outside the final tax.
    // No Sparerpauschbetrag under the ID regime.
    expect(row!.tax).toEqual({
      estimated: "0.00",
      allowanceUsed: null,
      unavailable: null,
      partial: false,
    });
    const pf = await years(t, `/portfolios/${portfolioId}/years`);
    expect(pf.years[0]!.tax.unavailable).toBe("holder_level");
  });
});

describe("year start and gain on the year", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    app = await buildApp({ authKey: kp.publicKey });
    // HUF→EUR, used by no other case here.
    await app.db.insert(fxRates).values(
      [
        ["2023-01-02", "0.004"],
        ["2023-12-29", "0.004"],
        ["2024-03-01", "0.003"],
        ["2024-12-31", "0.002"],
        // Today's rate: what the today-converted figures need.
        [new Date().toISOString().slice(0, 10), "0.002"],
      ].map(([date, rate]) => ({ base: "HUF", quote: "EUR", date: date!, rate: rate! })),
    );
  });

  afterAll(async () => {
    await app.close();
    closeDb();
  });

  async function portfolio(t: string, cashCounted: boolean, baseCurrency = "EUR") {
    const p = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: `Depot ${cashCounted}`, baseCurrency, cashCounted },
    });
    expect(p.statusCode).toBe(201);
    return p.json().id as string;
  }

  async function book(t: string, portfolioId: string, payload: Record<string, unknown>) {
    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: { quantity: "0", currency: "EUR", ...payload },
    });
    expect(res.statusCode, res.body).toBe(201);
  }

  async function snapshots(portfolioId: string, currency: string, rows: [string, string][]) {
    await app.db.insert(portfolioSnapshots).values(
      rows.map(([date, value]) => ({
        portfolioId,
        date,
        currency,
        netWorth: value,
        marketValue: value,
        totalCost: value,
      })),
    );
  }

  const row = (body: Awaited<ReturnType<typeof years>>, year: number) =>
    body.years.find((y) => y.year === year)!;

  it("mixed boundaries, a deposit and a sale, on both routes", async () => {
    const t = await token("years-gain-mixed");
    // Cash inside: 1,000 deposited in 2023, 500 (in HUF, at its own date) in 2024.
    const inside = await portfolio(t, true);
    await book(t, inside, { type: "deposit", price: "1000", executedAt: "2023-01-02T10:00:00Z" });
    await book(t, inside, {
      type: "deposit",
      price: "100000",
      currency: "HUF",
      executedAt: "2024-03-01T10:00:00Z",
    });
    await snapshots(inside, "EUR", [
      ["2023-12-29", "1000"],
      ["2024-12-31", "1350"],
      ["2025-06-30", "1400"],
    ]);
    // Cash outside: 10 shares bought at 100, 5 sold at 150 in 2024.
    const outside = await portfolio(t, false);
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "YEARS-GAIN",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "G",
      })
      .returning();
    const trade = { instrumentId: inst!.id, price: "100", quantity: "10" };
    await book(t, outside, { ...trade, type: "buy", executedAt: "2023-01-02T10:00:00Z" });
    await book(t, outside, {
      ...trade,
      type: "sell",
      price: "150",
      quantity: "5",
      executedAt: "2024-03-01T10:00:00Z",
    });
    await snapshots(outside, "EUR", [
      ["2023-12-29", "1100"],
      ["2024-12-31", "800"],
    ]);

    // Inside: 1,350 − 1,000 − 100,000 × 0.003 = 50. Outside: 800 − 1,100 + 750 = 450.
    const all = await years(t);
    expect(row(all, 2023)).toMatchObject({ netWorthYearStart: null, gain: null });
    expect(row(all, 2024).netWorthYearStart).toEqual(row(all, 2023).netWorthYearEnd);
    expect(row(all, 2024).netWorthYearStart).toEqual({ value: "2100", date: "2023-12-29" });
    expect(row(all, 2024).gain).toBe("500");
    expect(row(await years(t, `/portfolios/${inside}/years`), 2024).gain).toBe("50");
    expect(row(await years(t, `/portfolios/${outside}/years`), 2024).gain).toBe("450");
    // A quiet year's gain is its value change (the other depot carries its last value).
    expect(row(all, 2025)).toMatchObject({
      netWorthYearStart: { value: "2150", date: "2024-12-31" },
      netWorthYearEnd: { value: "2200", date: "2025-06-30" },
      gain: "50",
    });
  });

  it("a flow after a finished year's last snapshot counts in the next year", async () => {
    const t = await token("years-gain-late");
    const id = await portfolio(t, true);
    await book(t, id, { type: "deposit", price: "1000", executedAt: "2023-01-02T10:00:00Z" });
    await book(t, id, { type: "deposit", price: "500", executedAt: "2024-12-31T23:00:00Z" });
    await snapshots(id, "EUR", [
      ["2023-12-29", "1000"],
      ["2024-12-30", "1100"],
      ["2025-12-31", "1650"],
    ]);
    const all = await years(t, `/portfolios/${id}/years`);
    // 2024: 1,100 − 1,000. 2025: 1,650 − 1,100 − 500.
    expect(row(all, 2024).gain).toBe("100");
    expect(row(all, 2025).gain).toBe("50");
  });

  it("a held position through an FX move: the gain is the move on the value side", async () => {
    const t = await token("years-gain-fx");
    const id = await portfolio(t, false, "HUF");
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "YEARS-HUF",
        market: "BSE",
        assetClass: "equity",
        currency: "HUF",
        name: "H",
      })
      .returning();
    await book(t, id, {
      type: "buy",
      instrumentId: inst!.id,
      quantity: "10",
      price: "10000",
      currency: "HUF",
      executedAt: "2023-01-02T10:00:00Z",
    });
    await snapshots(id, "HUF", [
      ["2023-12-29", "100000"],
      ["2024-12-31", "100000"],
    ]);
    // 100,000 × (0.002 − 0.004).
    expect(row(await years(t), 2024).gain).toBe("-200");
    // In the portfolio's own currency nothing moved.
    expect(row(await years(t, `/portfolios/${id}/years`), 2024).gain).toBe("0");
  });

  it("a currency without a rate: 200, disclosed, and no gain", async () => {
    const t = await token("years-gain-nofx");
    const id = await portfolio(t, true);
    await book(t, id, { type: "deposit", price: "100", executedAt: "2023-01-02T10:00:00Z" });
    await book(t, id, {
      type: "deposit",
      price: "100",
      currency: "NOK",
      executedAt: "2024-03-01T10:00:00Z",
    });
    await snapshots(id, "EUR", [
      ["2023-12-29", "100"],
      ["2024-12-31", "100"],
    ]);
    for (const url of ["/networth/years", `/portfolios/${id}/years`]) {
      const res = await app.inject({ method: "GET", url, headers: auth(t) });
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-fx-missing-currencies"]).toContain("NOK");
      const body = yearLedgerResponseSchema.parse(res.json());
      expect(body.fxMissingCurrencies).toContain("NOK");
      expect(row(body, 2024).gain).toBeNull();
    }
  });
});

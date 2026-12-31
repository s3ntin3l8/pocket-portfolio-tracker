import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

async function token(sub: string, email = `${sub}@example.com`) {
  return new SignJWT({ email })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function createHolder(t: string) {
  const res = await app.inject({
    method: "POST",
    url: "/account-holders",
    headers: auth(t),
    payload: { name: "Holder", type: "self", taxResidence: "DE", taxAllowanceAnnual: "1000" },
  });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}

async function createPortfolio(t: string, holderId: string, allocation: string | null) {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: {
      name: "Depot",
      baseCurrency: "EUR",
      cashCounted: false,
      accountHolderId: holderId,
      taxAllowanceAnnual: allocation,
    },
  });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}

async function eurUser(sub: string) {
  const t = await token(sub);
  await app.inject({ method: "GET", url: "/me", headers: auth(t) });
  await app.inject({
    method: "PATCH",
    url: "/me",
    headers: auth(t),
    payload: { displayCurrency: "EUR" },
  });
  return t;
}

const allocationUrl = (portfolioId: string) => `/portfolios/${portfolioId}/tax-allocation`;
const putAllocation = (t: string, portfolioId: string, payload: Record<string, unknown>) =>
  app.inject({
    method: "PUT",
    url: allocationUrl(portfolioId),
    headers: auth(t),
    payload,
  });
const getAllocation = (t: string, portfolioId: string, taxYear: number) =>
  app.inject({
    method: "GET",
    url: `${allocationUrl(portfolioId)}?taxYear=${taxYear}`,
    headers: auth(t),
  });

describe("portfolio per-year tax allocation routes", () => {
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
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("reads, writes, replaces and deletes one year's row", async () => {
    const t = await eurUser("pta-crud");
    const holderId = await createHolder(t);
    const portfolioId = await createPortfolio(t, holderId, "600");

    expect((await getAllocation(t, portfolioId, 2023)).json()).toEqual({
      taxYear: 2023,
      taxAllowanceAnnual: null,
    });

    const first = await putAllocation(t, portfolioId, {
      taxYear: 2023,
      taxAllowanceAnnual: "1000",
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ taxYear: 2023, taxAllowanceAnnual: "1000" });
    expect((await getAllocation(t, portfolioId, 2023)).json()).toEqual({
      taxYear: 2023,
      taxAllowanceAnnual: "1000",
    });

    // Replace, not merge.
    await putAllocation(t, portfolioId, { taxYear: 2023, taxAllowanceAnnual: "900" });
    expect((await getAllocation(t, portfolioId, 2023)).json().taxAllowanceAnnual).toBe("900");

    // Null deletes the row (back to today's value).
    const deleted = await putAllocation(t, portfolioId, {
      taxYear: 2023,
      taxAllowanceAnnual: null,
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ taxYear: 2023, taxAllowanceAnnual: null });
    expect((await getAllocation(t, portfolioId, 2023)).json().taxAllowanceAnnual).toBeNull();
  });

  it("rejects a missing year and a malformed body", async () => {
    const t = await eurUser("pta-invalid");
    const holderId = await createHolder(t);
    const portfolioId = await createPortfolio(t, holderId, "600");

    const noYear = await app.inject({
      method: "GET",
      url: allocationUrl(portfolioId),
      headers: auth(t),
    });
    expect(noYear.statusCode).toBe(400);
    expect(noYear.json().error).toBe("tax_year_required");
    expect((await putAllocation(t, portfolioId, { taxAllowanceAnnual: "1000" })).statusCode).toBe(
      400,
    );
    expect(
      (await putAllocation(t, portfolioId, { taxYear: 2023, taxAllowanceAnnual: "x" })).statusCode,
    ).toBe(400);
  });

  it("a write is visible to the next tax derivation for that year, not other years", async () => {
    const t = await eurUser("pta-fresh");
    const holderId = await createHolder(t);
    const portfolioId = await createPortfolio(t, holderId, "600");
    const networth = async (year: number) =>
      (
        await app.inject({
          method: "GET",
          url: `/networth/tax?year=${year}`,
          headers: auth(t),
        })
      ).json()[0];

    // Warm the valuation/trade-log cache, then write: the next derivation must see the write.
    expect((await networth(2023)).distribution.depots[0].allocated).toBe("600.00");
    expect((await networth(2024)).distribution.depots[0].allocated).toBe("600.00");

    const put = await putAllocation(t, portfolioId, {
      taxYear: 2023,
      taxAllowanceAnnual: "1000",
    });
    expect(put.statusCode).toBe(200);

    const y2023 = await networth(2023);
    expect(y2023.distribution.depots[0].allocated).toBe("1000.00");
    expect(y2023.distribution.totalAllocated).toBe("1000.00");
    const y2024 = await networth(2024);
    expect(y2024.distribution.depots[0].allocated).toBe("600.00");
    expect(y2024.distribution.totalAllocated).toBe("600.00");

    const depotTax2023 = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/tax?year=2023`,
        headers: auth(t),
      })
    ).json();
    expect(depotTax2023.allowanceUsage.allowanceAnnual).toBe("1000.00");
    expect(depotTax2023.holderDistribution.depots[0].allocated).toBe("1000.00");
    const depotTax2024 = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/tax?year=2024`,
        headers: auth(t),
      })
    ).json();
    expect(depotTax2024.allowanceUsage.allowanceAnnual).toBe("600.00");
    expect(depotTax2024.holderDistribution.depots[0].allocated).toBe("600.00");
  });

  it("a year row counts for its year even when today's allocation is unset", async () => {
    const t = await eurUser("pta-only-year");
    const holderId = await createHolder(t);
    const portfolioId = await createPortfolio(t, holderId, null);
    await putAllocation(t, portfolioId, { taxYear: 2023, taxAllowanceAnnual: "500" });
    const seeded = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "interest",
        price: "300",
        currency: "EUR",
        executedAt: "2023-06-15T10:00:00.000Z",
      },
    });
    expect(seeded.statusCode).toBe(201);

    const tax2023 = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2023`,
      headers: auth(t),
    });
    expect(tax2023.statusCode).toBe(200);
    expect(tax2023.json().allowanceUsage.allowanceAnnual).toBe("500.00");
    expect(tax2023.json().holderDistribution.totalAllocated).toBe("500.00");

    const tax2024 = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2024`,
      headers: auth(t),
    });
    expect(tax2024.statusCode).toBe(422);
    expect(tax2024.json().error).toBe("tax_allowance_not_configured");

    const nw2023 = await app.inject({
      method: "GET",
      url: "/networth/tax?year=2023",
      headers: auth(t),
    });
    expect(nw2023.statusCode).toBe(200);
    expect(nw2023.json()[0].distribution.depots[0].allocated).toBe("500.00");

    // The year ledger's year-less DE holder filter must count the 2023 row too, not drop
    // the holder because today's allocation is unset.
    const years = await app.inject({
      method: "GET",
      url: `/networth/years?holderId=${holderId}`,
      headers: auth(t),
    });
    expect(years.statusCode).toBe(200);
    const row2023 = years.json().years.find((y: { year: number }) => y.year === 2023);
    expect(row2023.tax.unavailable).toBeNull();
    expect(row2023.tax.allowanceUsed).toBe("300.00");
  });

  it("404s another user's depot without touching its rows", async () => {
    const owner = await eurUser("pta-owner");
    const other = await eurUser("pta-other");
    const holderId = await createHolder(owner);
    const portfolioId = await createPortfolio(owner, holderId, "600");
    await putAllocation(owner, portfolioId, { taxYear: 2023, taxAllowanceAnnual: "1000" });

    const read = await getAllocation(other, portfolioId, 2023);
    expect(read.statusCode).toBe(404);
    expect(read.json().error).toBe("portfolio_not_found");
    const write = await putAllocation(other, portfolioId, {
      taxYear: 2023,
      taxAllowanceAnnual: null,
    });
    expect(write.statusCode).toBe(404);
    expect(write.json().error).toBe("portfolio_not_found");

    expect((await getAllocation(owner, portfolioId, 2023)).json().taxAllowanceAnnual).toBe("1000");
  });

  it("refuses a read-scoped token's write with 403 read_only_token", async () => {
    const t = await eurUser("pta-pat");
    const holderId = await createHolder(t);
    const portfolioId = await createPortfolio(t, holderId, "600");
    const minted = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(t),
      payload: { name: "ro", scope: "read" },
    });
    expect(minted.statusCode).toBe(201);
    const pat = minted.json().token as string;

    expect((await getAllocation(pat, portfolioId, 2023)).statusCode).toBe(200);
    const res = await putAllocation(pat, portfolioId, {
      taxYear: 2023,
      taxAllowanceAnnual: "1000",
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe("read_only_token");
    expect((await getAllocation(t, portfolioId, 2023)).json().taxAllowanceAnnual).toBeNull();
  });
});

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { fxRates, instruments } from "@portfolio/db";
import { toDateKey } from "@portfolio/core";
import {
  app,
  token,
  auth,
  setTaxRegime,
  seedTransaction,
  createHolder,
  createPortfolio,
  setupTaxIdApp,
  teardownTaxIdApp,
} from "./tax-id-fixture.js";

describe("Indonesian income tax — a rate per income type, foreign income kept apart", () => {
  beforeAll(async () => {
    await setupTaxIdApp();
  });

  afterAll(async () => {
    await teardownTaxIdApp();
  });

  type Category = {
    category: string;
    rate: string | null;
    gross: string;
    tax: string | null;
    withheldAtSource: boolean;
  };
  type IncomeRow = {
    symbol: string;
    category: string;
    rate: string | null;
    gross: string;
    tax: string | null;
    withheldAtSource: boolean;
    taxBasis: string | null;
    foreignTaxWithheld: string | null;
    cashSource?: { type: string; currency: string; portfolioId?: string };
  };

  /** One IDR portfolio with a mixed 2025: an IDX dividend, two IDR bond coupons (one with
   *  a recorded withholding), IDR cash interest, an IDX reksa dana distribution, a US
   *  dividend (with US withholding) and EUR interest at a foreign bank. */
  async function seedMixedYear(sub: string) {
    const t = await token(sub);
    await setTaxRegime(t, "ID");
    const today = toDateKey(new Date());
    await app.db
      .insert(fxRates)
      .values([
        { base: "USD", quote: "IDR", rate: "16000", date: today },
        { base: "EUR", quote: "IDR", rate: "17000", date: today },
      ])
      .onConflictDoNothing();
    const mk = async (symbol: string, market: string, assetClass: string, currency: string) => {
      const [row] = await app.db
        .insert(instruments)
        .values({
          symbol,
          market,
          assetClass: assetClass as "equity",
          currency,
          name: symbol,
        })
        .returning();
      return row!;
    };
    const idxStock = await mk(`${sub}-BBCA`, "IDX", "equity", "IDR");
    const idrBond = await mk(`${sub}-ORI`, "IDX", "bond", "IDR");
    const reksaDana = await mk(`${sub}-RD`, "IDX", "mutual_fund", "IDR");
    const usStock = await mk(`${sub}-AAPL`, "US", "equity", "USD");
    const holderId = await createHolder(t, { name: "Mixed Holder" });
    const portfolioId = await createPortfolio(t, {
      baseCurrency: "IDR",
      accountHolderId: holderId,
    });
    const income = (payload: Record<string, unknown>) =>
      seedTransaction(app, portfolioId, auth(t), { quantity: "0", ...payload });
    // Domestic dividend: 10% of gross, self-paid (no withholding for residents).
    await income({
      type: "dividend",
      instrumentId: idxStock.id,
      price: "1000000",
      currency: "IDR",
      executedAt: "2025-04-10T00:00:00.000Z",
    });
    // Bond coupons: 10% final, withheld. One without a recorded withholding (estimated),
    // one net 425,000 with 75,000 recorded (the recorded figure wins over 10%).
    await income({
      type: "coupon",
      instrumentId: idrBond.id,
      price: "500000",
      currency: "IDR",
      executedAt: "2025-03-15T00:00:00.000Z",
    });
    await income({
      type: "coupon",
      instrumentId: idrBond.id,
      price: "425000",
      tax: "75000",
      currency: "IDR",
      executedAt: "2025-09-15T00:00:00.000Z",
    });
    // IDR cash interest: 20% final, withheld by the bank.
    await income({
      type: "interest",
      price: "200000",
      currency: "IDR",
      executedAt: "2025-06-30T00:00:00.000Z",
    });
    // Reksa dana distribution: not an income-tax object for the unit holder.
    await income({
      type: "dividend",
      instrumentId: reksaDana.id,
      price: "300000",
      currency: "IDR",
      executedAt: "2025-07-01T00:00:00.000Z",
    });
    // Foreign: US dividend net 100 USD + 15 USD US withholding; EUR interest 10 EUR.
    await income({
      type: "dividend",
      instrumentId: usStock.id,
      price: "100",
      tax: "15",
      currency: "USD",
      executedAt: "2025-05-15T00:00:00.000Z",
    });
    await income({
      type: "interest",
      price: "10",
      currency: "EUR",
      executedAt: "2025-12-31T00:00:00.000Z",
    });
    return { t, portfolioId };
  }

  function expectMixedYear(id: {
    income: IncomeRow[];
    incomeByCategory: Category[];
    totalIncomeGross: string;
    totalIncomeTax: string;
    foreignIncomeGross: string;
    foreignTaxWithheld: string;
    estimatedTax: string;
    taxWithheldAtSource: string;
    taxToSelfPay: string;
    byYear: { year: number; income: string; foreignIncome: string; tax: string }[];
  }) {
    const cat = (c: string) => id.incomeByCategory.find((x) => x.category === c);
    expect(cat("domestic_dividend")).toMatchObject({
      rate: "0.10",
      gross: "1000000.00",
      tax: "100000.00",
      withheldAtSource: false,
    });
    expect(cat("bond_interest")).toMatchObject({
      rate: "0.10",
      gross: "1000000.00",
      // 50,000 (10% of the unrecorded coupon) + 75,000 recorded.
      tax: "125000.00",
      withheldAtSource: true,
    });
    expect(cat("deposit_interest")).toMatchObject({
      rate: "0.20",
      gross: "200000.00",
      tax: "40000.00",
      withheldAtSource: true,
    });
    expect(cat("fund_distribution")).toMatchObject({
      rate: "0",
      gross: "300000.00",
      tax: "0.00",
    });
    // Foreign income: gross in IDR (115 USD × 16,000 + 10 EUR × 17,000), no final tax.
    expect(cat("foreign")).toMatchObject({ rate: null, gross: "2010000.00", tax: null });
    expect(id.foreignIncomeGross).toBe("2010000.00");
    expect(id.foreignTaxWithheld).toBe("240000.00");
    const us = id.income.find((r) => r.symbol.endsWith("-AAPL"))!;
    expect(us).toMatchObject({ category: "foreign", tax: null, foreignTaxWithheld: "240000.00" });
    const bond = id.income.find((r) => r.category === "bond_interest")!;
    expect(bond.taxBasis).toBe("mixed");
    // Cash interest (no instrument) is labelled by type and its own currency, never by
    // the bare type key — this payload is what the MCP/assistant tools pass through.
    expect(id.income.map((r) => r.symbol)).not.toContain("interest");
    expect(id.income.find((r) => r.category === "deposit_interest")).toMatchObject({
      symbol: "Cash interest · IDR",
      cashSource: { type: "interest", currency: "IDR" },
    });
    expect(id.income.find((r) => r.cashSource?.currency === "EUR")).toMatchObject({
      symbol: "Cash interest · EUR",
      category: "foreign",
      gross: "170000.00",
    });
    // Totals: only Indonesian income is in the final-tax estimate.
    expect(id.totalIncomeGross).toBe("2500000.00");
    expect(id.totalIncomeTax).toBe("265000.00");
    expect(id.estimatedTax).toBe("265000.00");
    expect(id.taxWithheldAtSource).toBe("165000.00");
    expect(id.taxToSelfPay).toBe("100000.00");
    const y2025 = id.byYear.find((y) => y.year === 2025)!;
    expect(y2025).toMatchObject({
      income: "2500000.00",
      foreignIncome: "2010000.00",
      tax: "265000.00",
    });
  }

  it("applies each income type's rate on /portfolios/:id/tax", async () => {
    const { t, portfolioId } = await seedMixedYear("tax-id-mix-1");
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    expectMixedYear(res.json().indonesianFinalTax);
  });

  it("applies the same rates on /networth/tax (display currency IDR)", async () => {
    const { t } = await seedMixedYear("tax-id-mix-2");
    const res = await app.inject({
      method: "GET",
      url: "/networth/tax?year=2025",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const [entry] = res.json() as { indonesianFinalTax: Parameters<typeof expectMixedYear>[0] }[];
    expectMixedYear(entry!.indonesianFinalTax);
  });
});

describe("Indonesian income tax — cash interest follows the portfolio's country", () => {
  beforeAll(async () => {
    await setupTaxIdApp();
  });

  afterAll(async () => {
    await teardownTaxIdApp();
  });

  type Cat = { category: string; gross: string; tax: string | null };

  /** One holder, three IDR portfolios: an Indonesian bank paying USD interest, a German
   *  bank paying IDR interest, and one with no country paying IDR interest. */
  async function seedCountries(sub: string) {
    const t = await token(sub);
    await setTaxRegime(t, "ID");
    await app.db
      .insert(fxRates)
      .values({ base: "USD", quote: "IDR", rate: "16000", date: toDateKey(new Date()) })
      .onConflictDoNothing();
    const holderId = await createHolder(t, { name: "Country Holder" });
    const interest = async (portfolioId: string, price: string, currency: string) =>
      seedTransaction(app, portfolioId, auth(t), {
        type: "interest",
        quantity: "0",
        price,
        currency,
        executedAt: "2025-06-30T00:00:00.000Z",
      });
    const idBank = await createPortfolio(t, {
      name: "ID bank",
      baseCurrency: "IDR",
      accountHolderId: holderId,
      country: "ID",
    });
    const deBank = await createPortfolio(t, {
      name: "DE bank",
      baseCurrency: "IDR",
      accountHolderId: holderId,
      country: "DE",
    });
    const unset = await createPortfolio(t, {
      name: "No country",
      baseCurrency: "IDR",
      accountHolderId: holderId,
    });
    await interest(idBank, "100", "USD"); // 1,600,000 IDR
    await interest(deBank, "500000", "IDR");
    await interest(unset, "100000", "IDR");
    return { t, idBank, deBank, unset };
  }

  const portfolioTax = async (t: string, portfolioId: string) => {
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    return res.json().indonesianFinalTax as { incomeByCategory: Cat[] };
  };

  it("splits cash interest per paying portfolio on /networth/tax, by id only", async () => {
    // Two Indonesian banks paying IDR interest: two rows, each with its portfolio's id (and no
    // name); the category and the category total are what they were as one row.
    const t = await token("tax-id-cash-per-depot");
    await setTaxRegime(t, "ID");
    const holderId = await createHolder(t, { name: "Per Depot Holder" });
    const mk = (name: string) =>
      createPortfolio(t, { name, baseCurrency: "IDR", accountHolderId: holderId, country: "ID" });
    const bankA = await mk("Bank A savings");
    const bankB = await mk("Bank B savings");
    for (const [pid, price] of [
      [bankA, "100000"],
      [bankB, "50000"],
    ] as const) {
      await seedTransaction(app, pid, auth(t), {
        type: "interest",
        quantity: "0",
        price,
        currency: "IDR",
        executedAt: "2025-06-30T00:00:00.000Z",
      });
    }
    const res = await app.inject({
      method: "GET",
      url: "/networth/tax?year=2025",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const [entry] = res.json() as {
      indonesianFinalTax: {
        income: { symbol: string; category: string; gross: string; cashSource?: unknown }[];
        incomeByCategory: Cat[];
      };
    }[];
    const id = entry!.indonesianFinalTax;
    const cash = id.income.filter((r) => r.cashSource);
    expect(cash).toHaveLength(2);
    expect(cash).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          category: "deposit_interest",
          gross: "100000.00",
          cashSource: { type: "interest", currency: "IDR", portfolioId: bankA },
        }),
        expect.objectContaining({
          category: "deposit_interest",
          gross: "50000.00",
          cashSource: { type: "interest", currency: "IDR", portfolioId: bankB },
        }),
      ]),
    );
    // Balance unknown (no cash movements) -> the full 20% on both, as before the split.
    expect(id.incomeByCategory).toEqual([
      expect.objectContaining({
        category: "deposit_interest",
        gross: "150000.00",
        tax: "30000.00",
      }),
    ]);
    expect(JSON.stringify(id)).not.toContain("Bank A");
  });

  it("taxes USD interest at an Indonesian bank as 20% final bank interest", async () => {
    const { t, idBank } = await seedCountries("tax-id-country-1");
    const id = await portfolioTax(t, idBank);
    expect(id.incomeByCategory).toEqual([
      expect.objectContaining({
        category: "deposit_interest",
        gross: "1600000.00",
        tax: "320000.00",
      }),
    ]);
  });

  it("counts the cash rows in the deposit-interest base, even for a cash-outside portfolio", async () => {
    // The Rp7.5M small-balance exemption is judged on the paying portfolio's cash balance
    // at the payment's date. The cash sits at the bank whatever the portfolio's boundary is
    // ("cash outside the performance boundary still sits at the bank and earns interest") —
    // so the deposit row has to be *stored*, or the balance is unknown and the interest is
    // taxed at the full 20% instead of being exempt.
    const t = await token("tax-id-cash-boundary");
    await setTaxRegime(t, "ID");
    const holderId = await createHolder(t, { name: "Cash Boundary Holder" });
    const pid = await createPortfolio(t, {
      name: "ID bank invest-only",
      baseCurrency: "IDR",
      accountHolderId: holderId,
      country: "ID",
      cashCounted: false,
    });
    // A 5,000,000 IDR deposit — under the Rp7.5M threshold — and the interest it earns.
    await seedTransaction(app, pid, auth(t), {
      type: "deposit",
      quantity: "0",
      price: "5000000",
      currency: "IDR",
      executedAt: "2025-01-15T00:00:00.000Z",
    });
    await seedTransaction(app, pid, auth(t), {
      type: "interest",
      quantity: "0",
      price: "100000",
      currency: "IDR",
      executedAt: "2025-06-30T00:00:00.000Z",
    });

    const id = await portfolioTax(t, pid);
    expect(id.incomeByCategory).toEqual([
      expect.objectContaining({
        category: "deposit_interest",
        gross: "100000.00",
        // The 5,000,000 IDR balance is under the threshold → exempt → no final tax.
        tax: "0.00",
      }),
    ]);
  });

  it("reports IDR interest at a bank outside Indonesia as foreign income", async () => {
    const { t, deBank } = await seedCountries("tax-id-country-2");
    const id = await portfolioTax(t, deBank);
    expect(id.incomeByCategory).toEqual([
      expect.objectContaining({ category: "foreign", gross: "500000.00", tax: null }),
    ]);
  });

  it("falls back to the currency when the portfolio has no country", async () => {
    const { t, unset } = await seedCountries("tax-id-country-3");
    const id = await portfolioTax(t, unset);
    expect(id.incomeByCategory).toEqual([
      expect.objectContaining({
        category: "deposit_interest",
        gross: "100000.00",
        tax: "20000.00",
      }),
    ]);
  });

  it("classifies each portfolio's interest by its own country on /networth/tax", async () => {
    const { t } = await seedCountries("tax-id-country-4");
    const res = await app.inject({
      method: "GET",
      url: "/networth/tax?year=2025",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const [entry] = res.json() as {
      indonesianFinalTax: { incomeByCategory: Cat[]; foreignIncomeGross: string };
    }[];
    const cats = entry!.indonesianFinalTax.incomeByCategory;
    // ID bank (USD) + no country (IDR) are Indonesian; the DE bank's IDR interest is foreign.
    expect(cats).toEqual([
      expect.objectContaining({
        category: "deposit_interest",
        gross: "1700000.00",
        tax: "340000.00",
      }),
      expect.objectContaining({ category: "foreign", gross: "500000.00", tax: null }),
    ]);
    expect(entry!.indonesianFinalTax.foreignIncomeGross).toBe("500000.00");
  });
});

describe("Indonesian income tax — the Rp7.5M small-balance exemption for bank interest", () => {
  beforeAll(async () => {
    await setupTaxIdApp();
  });

  afterAll(async () => {
    await teardownTaxIdApp();
  });

  type Row = {
    category: string;
    exemption: string | null;
    rate: string | null;
    gross: string;
    tax: string | null;
  };
  type IdTax = {
    income: Row[];
    incomeByCategory: { category: string; gross: string; exemptGross: string; tax: string }[];
    totalIncomeGross: string;
    estimatedTax: string;
  };

  /**
   * One holder, two Indonesian bank portfolios:
   * - "Small": Rp7,490,000 deposited; interest of 10,000 (balance before it 7,490,000) and
   *   20,000 (7,500,000 — exactly the threshold) is exempt, 30,000 (7,520,000) is taxed.
   * - "FX": Rp7,000,000 + USD 50 (Rp800,000 at 16,000): 7,800,000, so its interest is taxed
   *   although the rupiah balance alone would be exempt.
   */
  async function seed(sub: string) {
    const t = await token(sub);
    await setTaxRegime(t, "ID");
    for (const date of ["2025-01-01", toDateKey(new Date())]) {
      await app.db
        .insert(fxRates)
        .values({ base: "USD", quote: "IDR", rate: "16000", date })
        .onConflictDoNothing();
    }
    const holderId = await createHolder(t, { name: "Exemption Holder" });
    const cash = (portfolioId: string, type: string, price: string, currency: string, at: string) =>
      seedTransaction(app, portfolioId, auth(t), {
        type,
        quantity: "0",
        price,
        currency,
        executedAt: `${at}T00:00:00.000Z`,
      });
    const small = await createPortfolio(t, {
      name: "Small",
      baseCurrency: "IDR",
      accountHolderId: holderId,
      country: "ID",
    });
    await cash(small, "deposit", "7490000", "IDR", "2025-01-02");
    await cash(small, "interest", "10000", "IDR", "2025-01-31");
    await cash(small, "interest", "20000", "IDR", "2025-02-28");
    await cash(small, "interest", "30000", "IDR", "2025-03-31");
    const fx = await createPortfolio(t, {
      name: "FX",
      baseCurrency: "IDR",
      accountHolderId: holderId,
      country: "ID",
    });
    await cash(fx, "deposit", "7000000", "IDR", "2025-01-02");
    await cash(fx, "deposit", "50", "USD", "2025-01-03");
    await cash(fx, "interest", "5000", "IDR", "2025-01-31");
    return { t, small, fx };
  }

  const portfolioTax = async (headers: Record<string, string>, portfolioId: string) => {
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers,
    });
    expect(res.statusCode).toBe(200);
    return res.json().indonesianFinalTax as IdTax;
  };

  it("exempts interest on a balance up to Rp7.5M, taxes it above, and shows both", async () => {
    const { t, small } = await seed("tax-id-exempt-1");
    const id = await portfolioTax(auth(t), small);
    // Exempt and taxed payments of one source are two rows, each with its own rate.
    expect(id.income).toHaveLength(2);
    expect(id.income).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          category: "deposit_interest",
          exemption: "small_balance",
          rate: "0",
          gross: "30000.00",
          tax: "0.00",
        }),
        expect.objectContaining({
          category: "deposit_interest",
          exemption: null,
          rate: "0.20",
          gross: "30000.00",
          tax: "6000.00",
        }),
      ]),
    );
    // Exempt interest stays in the gross, but adds nothing to the estimate.
    expect(id.totalIncomeGross).toBe("60000.00");
    expect(id.estimatedTax).toBe("6000.00");
    expect(id.incomeByCategory).toEqual([
      expect.objectContaining({
        category: "deposit_interest",
        gross: "60000.00",
        exemptGross: "30000.00",
        tax: "6000.00",
      }),
    ]);
  });

  it("counts a foreign-currency balance, converted to IDR, toward the threshold", async () => {
    const { t, fx } = await seed("tax-id-exempt-2");
    const id = await portfolioTax(auth(t), fx);
    expect(id.income).toEqual([
      expect.objectContaining({ exemption: null, gross: "5000.00", tax: "1000.00" }),
    ]);
  });

  it("judges each portfolio by its own balance on /networth/tax", async () => {
    const { t } = await seed("tax-id-exempt-3");
    const res = await app.inject({
      method: "GET",
      url: "/networth/tax?year=2025",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const [entry] = res.json() as { indonesianFinalTax: IdTax }[];
    expect(entry!.indonesianFinalTax.incomeByCategory).toEqual([
      expect.objectContaining({
        category: "deposit_interest",
        gross: "65000.00",
        exemptGross: "30000.00",
        tax: "7000.00",
      }),
    ]);
    expect(entry!.indonesianFinalTax.estimatedTax).toBe("7000.00");
  });

  it("taxes interest at 20% when a balance currency has no rate into IDR, and says so", async () => {
    const t = await token("tax-id-exempt-5");
    await setTaxRegime(t, "ID");
    const pf = await createPortfolio(t, { name: "No rate", baseCurrency: "IDR", country: "ID" });
    const cash = (type: string, price: string, currency: string, at: string) =>
      seedTransaction(app, pf, auth(t), {
        type,
        quantity: "0",
        price,
        currency,
        executedAt: `${at}T00:00:00.000Z`,
      });
    // Rp1M is small, but the CHF balance can't be converted: the total is unknown.
    await cash("deposit", "1000000", "IDR", "2025-01-02");
    await cash("deposit", "100", "CHF", "2025-01-03");
    await cash("interest", "5000", "IDR", "2025-01-31");
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${pf}/tax?year=2025`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { indonesianFinalTax: IdTax; fxMissingCurrencies?: string[] };
    expect(body.indonesianFinalTax.income).toEqual([
      expect.objectContaining({ exemption: null, gross: "5000.00", tax: "1000.00" }),
    ]);
    expect(body.fxMissingCurrencies).toContain("CHF");
  });

  it("applies the exemption for a read-scoped token from cached FX rates", async () => {
    const { t, small, fx } = await seed("tax-id-exempt-4");
    const minted = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(t),
      payload: { name: "ro", scope: "read" },
    });
    expect(minted.statusCode).toBe(201);
    const pat = { authorization: `Bearer ${minted.json().token as string}` };
    expect((await portfolioTax(pat, small)).estimatedTax).toBe("6000.00");
    expect((await portfolioTax(pat, fx)).estimatedTax).toBe("1000.00");
  });
});

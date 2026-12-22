import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { instruments } from "@portfolio/db";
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

describe("GET /portfolios/:id/tax — Indonesian taxRegime", () => {
  beforeAll(async () => {
    await setupTaxIdApp();
  });

  afterAll(async () => {
    await teardownTaxIdApp();
  });

  it("returns indonesianFinalTax fields when taxRegime='ID' (no FSA required on holder)", async () => {
    const t = await token("tax-id-1");
    // ID users typically have NO FSA allocation; the DE 422 must NOT fire under ID.
    const portfolioId = await createPortfolio(t, { baseCurrency: "EUR" });
    await setTaxRegime(t, "ID");

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.year).toBe(2025);
    expect(body.regime).toBe("ID");
    // German allowanceUsage must NOT be returned for ID users.
    expect(body.allowanceUsage).toBeUndefined();
    // Indonesian final-tax payload must be present with the expected shape.
    expect(body.indonesianFinalTax).toBeDefined();
    expect(body.indonesianFinalTax.totalProceeds).toBe("0.00");
    expect(body.indonesianFinalTax.totalSalesTax).toBe("0.00");
    expect(body.indonesianFinalTax.totalIncomeGross).toBe("0.00");
    expect(body.indonesianFinalTax.totalIncomeTax).toBe("0.00");
    expect(body.indonesianFinalTax.totalIncomeNet).toBe("0.00");
    expect(body.indonesianFinalTax.income).toEqual([]);
    expect(body.indonesianFinalTax.incomeByCategory).toEqual([]);
    expect(body.indonesianFinalTax.estimatedTax).toBe("0.00");
    expect(body.indonesianFinalTax.byYear).toEqual([]);
    expect(body.harvestSuggestions).toEqual([]);
  });

  it("computes the ID 0.1% sales tax + 10% dividend tax from a held position's buy/sell + dividend", async () => {
    const t = await token("tax-id-2");
    // Seed an instrument under this user's instrument table (unique symbol so test is hermetic).
    const [equity] = await app.db
      .insert(instruments)
      .values({
        symbol: "IDX-AUDIT",
        market: "IDX",
        assetClass: "equity",
        currency: "EUR",
        name: "IDX Audit Co",
      })
      .returning();

    const portfolioId = await createPortfolio(t, { baseCurrency: "EUR" });
    await setTaxRegime(t, "ID");

    await seedTransaction(app, portfolioId, auth(t), {
      type: "buy",
      instrumentId: equity.id,
      quantity: "10",
      price: "100",
      currency: "EUR",
      executedAt: "2025-01-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, auth(t), {
      type: "sell",
      instrumentId: equity.id,
      quantity: "10",
      price: "150",
      currency: "EUR",
      executedAt: "2025-06-15T00:00:00.000Z",
    });
    const dividend = await seedTransaction(app, portfolioId, auth(t), {
      type: "dividend",
      instrumentId: equity.id,
      quantity: "0",
      price: "200",
      currency: "EUR",
      executedAt: "2025-05-01T00:00:00.000Z",
    });

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.regime).toBe("ID");
    const id = body.indonesianFinalTax;
    expect(id).toBeDefined();
    // Proceeds = 10 × 150 = 1500; 0.1% sales tax = 1.50
    expect(id.totalProceeds).toBe("1500.00");
    expect(id.totalSalesTax).toBe("1.50");
    // Dividend recorded as a lump-sum (qty=0): price=200 is the gross dividend of an IDX
    // stock — a domestic dividend, 10% of gross, paid by the investor (not withheld).
    expect(id.totalIncomeGross).toBe("200.00");
    expect(id.totalIncomeTax).toBe("20.00");
    expect(id.totalIncomeNet).toBe("180.00");
    expect(id.income).toEqual([
      expect.objectContaining({
        symbol: "IDX-AUDIT",
        category: "domestic_dividend",
        rate: "0.10",
        tax: "20.00",
        withheldAtSource: false,
      }),
    ]);
    expect(id.taxToSelfPay).toBe("20.00");
    // One entry per self-paid payment, due on the 15th of the following month.
    expect(id.selfPay).toEqual([
      {
        transactionId: dividend.id,
        instrumentId: equity.id,
        symbol: "IDX-AUDIT",
        currency: "EUR",
        paidOn: "2025-05-01",
        gross: "200.00",
        tax: "20.00",
        dueDate: "2025-06-15",
      },
    ]);
    expect(id.taxWithheldAtSource).toBe("1.50");
    // Estimated = salesTax + dividendTax = 1.50 + 20.00 = 21.50
    expect(id.estimatedTax).toBe("21.50");
    // At least one byYear row for the 2025 tax year.
    expect(Array.isArray(id.byYear)).toBe(true);
    const yearRow = id.byYear.find((r: { year: number }) => r.year === 2025);
    expect(yearRow).toBeDefined();
    expect(yearRow.tax).toBe("21.50");
  });

  it("levies the 0.1% on quantity × price, and a recorded sell tax wins", async () => {
    const t = await token("tax-id-gross");
    const [equity] = await app.db
      .insert(instruments)
      .values({
        symbol: "IDX-GROSS",
        market: "IDX",
        assetClass: "equity",
        currency: "EUR",
        name: "IDX Gross Co",
      })
      .returning();
    const portfolioId = await createPortfolio(t, { baseCurrency: "EUR" });
    await setTaxRegime(t, "ID");

    await seedTransaction(app, portfolioId, auth(t), {
      type: "buy",
      instrumentId: equity.id,
      quantity: "10",
      price: "100",
      currency: "EUR",
      executedAt: "2025-01-15T00:00:00.000Z",
    });
    // Fees must not shrink the base: 10 × 150 = 1500, not 1485. No recorded tax.
    await seedTransaction(app, portfolioId, auth(t), {
      type: "sell",
      instrumentId: equity.id,
      quantity: "4",
      price: "150",
      fees: "15",
      currency: "EUR",
      executedAt: "2025-06-15T00:00:00.000Z",
    });
    // Same day, so the two sells are one row. This one carries the withholding.
    await seedTransaction(app, portfolioId, auth(t), {
      type: "sell",
      instrumentId: equity.id,
      quantity: "6",
      price: "150",
      tax: "9",
      currency: "EUR",
      executedAt: "2025-06-15T12:00:00.000Z",
    });

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const id = res.json().indonesianFinalTax;
    // 4 × 150 = 600 estimated at 0.1% → 0.60; 6 × 150 = 900 recorded as 9.
    expect(id.disposals).toEqual([
      expect.objectContaining({
        symbol: "IDX-GROSS",
        proceeds: "1500.00",
        tax: "9.60",
        taxBasis: "mixed",
      }),
    ]);
    expect(id.totalProceeds).toBe("1500.00");
    expect(id.totalSalesTax).toBe("9.60");
    expect(id.taxWithheldAtSource).toBe("9.60");
    const yearRow = id.byYear.find((r: { year: number }) => r.year === 2025);
    expect(yearRow.tax).toBe("9.60");
  });

  it("estimates 0.1% of the gross when the sell's recorded tax is zero", async () => {
    const t = await token("tax-id-zero-tax");
    const [equity] = await app.db
      .insert(instruments)
      .values({
        symbol: "IDX-ZERO",
        market: "IDX",
        assetClass: "equity",
        currency: "EUR",
        name: "IDX Zero Tax Co",
      })
      .returning();
    const portfolioId = await createPortfolio(t, { baseCurrency: "EUR" });
    await setTaxRegime(t, "ID");
    await seedTransaction(app, portfolioId, auth(t), {
      type: "buy",
      instrumentId: equity.id,
      quantity: "10",
      price: "100",
      currency: "EUR",
      executedAt: "2025-01-15T00:00:00.000Z",
    });
    // tax "0" is not an exemption. A blank tax is rejected by the input schema,
    // so the blank case is covered on the trade log instead.
    await seedTransaction(app, portfolioId, auth(t), {
      type: "sell",
      instrumentId: equity.id,
      quantity: "10",
      price: "200",
      fees: "20",
      tax: "0",
      currency: "EUR",
      executedAt: "2025-06-15T00:00:00.000Z",
    });
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const id = res.json().indonesianFinalTax;
    // 10 × 200 = 2000, not 1980. 0.1% of the gross is 2.00, and the basis is estimated.
    expect(id.disposals).toEqual([
      expect.objectContaining({
        symbol: "IDX-ZERO",
        proceeds: "2000.00",
        tax: "2.00",
        taxBasis: "estimated",
      }),
    ]);
    expect(id.totalSalesTax).toBe("2.00");
  });

  it("keeps the DE branch returning allowanceUsage when taxRegime='DE' (no behavior change)", async () => {
    const t = await token("tax-id-3");
    const holderId = await createHolder(t, {
      name: "DE Holder",
      taxAllowanceAnnual: "1000",
      capitalGainsTaxRate: "0.25",
      taxResidence: "DE",
    });
    const portfolioId = await createPortfolio(t, {
      accountHolderId: holderId,
      taxAllowanceAnnual: "1000",
    });
    // taxRegime defaults to "DE" — no PUT needed.
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.regime).toBe("DE");
    expect(body.allowanceUsage).toBeDefined();
    expect(body.allowanceUsage.allowanceAnnual).toBe("1000.00");
    expect(body.indonesianFinalTax).toBeUndefined();
  });
});

describe("GET /networth/tax — Indonesian taxRegime (W2: surfaces ID payload regardless of selection)", () => {
  beforeAll(async () => {
    await setupTaxIdApp();
  });

  afterAll(async () => {
    await teardownTaxIdApp();
  });

  it("carries the FIFO lots of a two-lot sale on each disposal, same as /portfolios/:id/tax", async () => {
    const t = await token("tax-id-nw-lots");
    await setTaxRegime(t, "ID");
    const [eq] = await app.db
      .insert(instruments)
      .values({
        symbol: "IDX-LOTS",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "IDX LOTS",
      })
      .returning();
    const portfolioId = await createPortfolio(t, { baseCurrency: "IDR" });
    for (const [executedAt, price] of [
      ["2025-01-15T00:00:00.000Z", "100"],
      ["2025-02-15T00:00:00.000Z", "120"],
    ] as const) {
      await seedTransaction(app, portfolioId, auth(t), {
        type: "buy",
        instrumentId: eq.id,
        quantity: "5",
        price,
        // Fees must stay out of the lot's buy price and of the row's average buy price.
        fees: "10",
        currency: "IDR",
        executedAt,
      });
    }
    await seedTransaction(app, portfolioId, auth(t), {
      type: "sell",
      instrumentId: eq.id,
      quantity: "10",
      price: "150",
      fees: "30",
      currency: "IDR",
      executedAt: "2025-06-15T00:00:00.000Z",
    });

    type Disposal = {
      instrumentId: string;
      quantity: string;
      avgBuyPrice: string;
      sellPrice: string;
      lots: {
        acqDate: string;
        quantity: string;
        buyPrice: string;
        sellPrice: string;
        proceeds: string;
        gain: string;
      }[];
    };
    const pick = (body: { indonesianFinalTax: { disposals: Disposal[] } }) =>
      body.indonesianFinalTax.disposals.find((d) => d.instrumentId === eq.id);

    const nw = await app.inject({
      method: "GET",
      url: "/networth/tax?year=2025",
      headers: auth(t),
    });
    expect(nw.statusCode).toBe(200);
    const nwRow = pick((nw.json() as never[])[0]);
    expect(nwRow?.quantity).toBe("10");
    expect(nwRow?.avgBuyPrice).toBe("110.00");
    expect(nwRow?.sellPrice).toBe("150.00");
    expect(
      nwRow?.lots.map((l) => [l.acqDate, l.quantity, l.buyPrice, l.sellPrice, l.proceeds, l.gain]),
    ).toEqual([
      ["2025-01-15", "5", "100.00", "150.00", "750.00", "250.00"],
      ["2025-02-15", "5", "120.00", "150.00", "750.00", "150.00"],
    ]);

    const pf = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers: auth(t),
    });
    expect(pf.statusCode).toBe(200);
    expect(pick(pf.json())).toEqual(nwRow);
  });

  it("lists each self-paid dividend with its due date on /networth/tax, a December one due in January", async () => {
    const t = await token("tax-id-nw-selfpay");
    await setTaxRegime(t, "ID");
    const [eq] = await app.db
      .insert(instruments)
      .values({
        symbol: "IDX-SELFPAY",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "IDX Self Pay",
      })
      .returning();
    const [bond] = await app.db
      .insert(instruments)
      .values({
        symbol: "ORI-SELFPAY",
        market: "IDX",
        assetClass: "bond",
        currency: "IDR",
        name: "ORI Self Pay",
      })
      .returning();
    const portfolioId = await createPortfolio(t, { baseCurrency: "IDR", country: "ID" });
    const pay = (instrumentId: string, type: "dividend" | "coupon", price: string, at: string) =>
      seedTransaction(app, portfolioId, auth(t), {
        type,
        instrumentId,
        quantity: "0",
        price,
        currency: "IDR",
        executedAt: at,
      });
    const dec = await pay(eq.id, "dividend", "300000", "2025-12-20T00:00:00.000Z");
    const oct = await pay(eq.id, "dividend", "100000", "2025-10-08T00:00:00.000Z");
    // Withheld at source (bond coupon) and a payment of another year are not self-paid.
    await pay(bond.id, "coupon", "500000", "2025-10-09T00:00:00.000Z");
    await pay(eq.id, "dividend", "50000", "2024-10-08T00:00:00.000Z");

    const res = await app.inject({
      method: "GET",
      url: "/networth/tax?year=2025",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const [entry] = res.json() as Array<{
      indonesianFinalTax: { selfPay: Array<Record<string, unknown>>; taxToSelfPay: string };
    }>;
    // Oldest first, one per payment (not one per instrument).
    expect(entry!.indonesianFinalTax.selfPay).toEqual([
      expect.objectContaining({
        transactionId: oct.id,
        symbol: "IDX-SELFPAY",
        paidOn: "2025-10-08",
        gross: "100000.00",
        tax: "10000.00",
        dueDate: "2025-11-15",
      }),
      expect.objectContaining({
        transactionId: dec.id,
        paidOn: "2025-12-20",
        gross: "300000.00",
        tax: "30000.00",
        dueDate: "2026-01-15",
      }),
    ]);
    expect(entry!.indonesianFinalTax.taxToSelfPay).toBe("40000.00");
  });

  it("returns indonesianFinalTax on the holder entry when taxRegime='ID' (no FSA allocation required)", async () => {
    const t = await token("tax-id-nw-1");
    await setTaxRegime(t, "ID");
    // Seed an instrument so the transactions resolve to a real instrumentId;
    // without this the trade-log entries have no legs to iterate.
    const [eq] = await app.db
      .insert(instruments)
      .values({
        symbol: "IDX-NW1",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "IDX NW1",
      })
      .returning();
    // ID users typically have NO FSA allocation — holder has no taxAllowanceAnnual.
    const portfolioId = await createPortfolio(t, { baseCurrency: "IDR" });
    await seedTransaction(app, portfolioId, auth(t), {
      type: "buy",
      instrumentId: eq.id,
      quantity: "5",
      price: "100",
      currency: "IDR",
      executedAt: "2025-01-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, auth(t), {
      type: "sell",
      instrumentId: eq.id,
      quantity: "5",
      price: "150",
      currency: "IDR",
      executedAt: "2025-06-15T00:00:00.000Z",
    });

    const res = await app.inject({
      method: "GET",
      url: "/networth/tax?year=2025",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Array<{
      holder: { id: string; name: string };
      year: number;
      currency: string;
      allowanceUsage?: unknown;
      indonesianFinalTax?: {
        totalProceeds: string;
        totalSalesTax: string;
        totalIncomeGross: string;
        totalIncomeTax: string;
        estimatedTax: string;
      };
    }>;
    // /networth/tax used to return [] for ID users with no FSA. Now it returns the
    // holder's ID payload directly (the holder exists; taxAllowanceAnnual is just null).
    expect(body.length).toBeGreaterThanOrEqual(1);
    const [entry] = body;
    expect(entry.year).toBe(2025);
    // /networth/tax echoes the user's displayCurrency (IDR-denominated book here, so no
    // FX rate is needed — a missing rate is no longer silently 1:1, audit B2) — see /portfolios/:id/tax for per-portfolio FX.
    expect(entry.currency).toBe("IDR");
    expect(entry.indonesianFinalTax).toBeDefined();
    expect(entry.indonesianFinalTax!.totalProceeds).toBe("750.00");
    expect(entry.indonesianFinalTax!.totalSalesTax).toBe("0.75"); // 0.1% of 750
    // No German-shape fields leaked into the ID response.
    expect(entry.allowanceUsage).toBeUndefined();
  });

  it("rolls proceeds across multiple portfolios of the same holder into one ID payload", async () => {
    const t = await token("tax-id-nw-2");
    await setTaxRegime(t, "ID");
    await app.inject({
      method: "PATCH",
      url: "/me",
      headers: auth(t),
      payload: { displayCurrency: "EUR" },
    }); // EUR books shown in EUR: no FX rate needed (missing rates are no longer 1:1, audit B2)
    const [eq] = await app.db
      .insert(instruments)
      .values({
        symbol: "IDX-NW2",
        market: "IDX",
        assetClass: "equity",
        currency: "EUR",
        name: "IDX NW2",
      })
      .returning();
    const pf1 = await createPortfolio(t, { name: "NW-ID-1", baseCurrency: "EUR" });
    const pf2 = await createPortfolio(t, { name: "NW-ID-2", baseCurrency: "EUR" });
    await seedTransaction(app, pf1, auth(t), {
      type: "buy",
      instrumentId: eq.id,
      quantity: "2",
      price: "100",
      currency: "EUR",
      executedAt: "2025-02-01T00:00:00.000Z",
    });
    await seedTransaction(app, pf1, auth(t), {
      type: "sell",
      instrumentId: eq.id,
      quantity: "2",
      price: "200",
      currency: "EUR",
      executedAt: "2025-07-01T00:00:00.000Z",
    });
    await seedTransaction(app, pf2, auth(t), {
      type: "buy",
      instrumentId: eq.id,
      quantity: "1",
      price: "300",
      currency: "EUR",
      executedAt: "2025-03-01T00:00:00.000Z",
    });
    await seedTransaction(app, pf2, auth(t), {
      type: "sell",
      instrumentId: eq.id,
      quantity: "1",
      price: "500",
      currency: "EUR",
      executedAt: "2025-08-01T00:00:00.000Z",
    });

    const res = await app.inject({
      method: "GET",
      url: "/networth/tax?year=2025",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Array<{
      indonesianFinalTax?: { totalProceeds: string; totalSalesTax: string };
    }>;
    // 2*200 + 1*500 = 900; 0.1% sales tax = 0.90.
    const totalProceeds = body.reduce(
      (s, e) => s + Number(e.indonesianFinalTax?.totalProceeds ?? 0),
      0,
    );
    const totalSalesTax = body.reduce(
      (s, e) => s + Number(e.indonesianFinalTax?.totalSalesTax ?? 0),
      0,
    );
    expect(totalProceeds).toBe(900);
    expect(totalSalesTax).toBeCloseTo(0.9, 2);
  });
  it("applies no 0.1% sales tax to gold or EU-ETF disposals (IDX equity only)", async () => {
    const t = await token("tax-id-c4");
    const mk = async (symbol: string, market: string, assetClass: "gold" | "etf" | "equity") => {
      const [row] = await app.db
        .insert(instruments)
        .values({ symbol, market, assetClass, currency: "EUR", name: symbol })
        .returning();
      return row;
    };
    const gold = await mk("C4-GOLD", "XAU", "gold");
    const etf = await mk("C4-ETF", "XETRA", "etf");
    const idx = await mk("C4-IDX", "IDX", "equity");
    const portfolioId = await createPortfolio(t, { baseCurrency: "EUR" });
    await setTaxRegime(t, "ID");
    for (const inst of [gold, etf, idx]) {
      await seedTransaction(app, portfolioId, auth(t), {
        type: "buy",
        instrumentId: inst.id,
        quantity: "10",
        price: "100",
        currency: "EUR",
        executedAt: "2025-01-15T00:00:00.000Z",
      });
      await seedTransaction(app, portfolioId, auth(t), {
        type: "sell",
        instrumentId: inst.id,
        quantity: "10",
        price: "200",
        currency: "EUR",
        executedAt: "2025-06-15T00:00:00.000Z",
      });
    }
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const id = res.json().indonesianFinalTax;
    // Only the IDX equity sale counts: 10 x 200 = 2000 proceeds, 0.1% = 2.00.
    expect(id.disposals).toHaveLength(1);
    expect(id.totalProceeds).toBe("2000.00");
    expect(id.totalSalesTax).toBe("2.00");
    const yearRow = id.byYear.find((r: { year: number }) => r.year === 2025);
    expect(yearRow.tax).toBe("2.00");
  });
});

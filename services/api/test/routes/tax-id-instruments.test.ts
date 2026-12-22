import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { instruments } from "@portfolio/db";
import {
  app,
  token,
  auth,
  setTaxRegime,
  seedTransaction,
  createPortfolio,
  setupTaxIdApp,
  teardownTaxIdApp,
} from "./tax-id-fixture.js";

describe("Indonesian bond and sukuk discount", () => {
  beforeAll(async () => {
    await setupTaxIdApp();
  });

  afterAll(async () => {
    await teardownTaxIdApp();
  });

  type Income = {
    category: string;
    rate: string | null;
    gross: string;
    tax: string | null;
    exemption: string | null;
    taxBasis: string | null;
    withheldAtSource: boolean;
  };
  type IdTax = {
    disposals: unknown[];
    income: Income[];
    totalSalesTax: string;
    totalIncomeTax: string;
    estimatedTax: string;
    taxWithheldAtSource: string;
    byYear: { year: number; tax: string }[];
  };

  async function book(sub: string) {
    const t = await token(sub);
    await setTaxRegime(t, "ID");
    const portfolioId = await createPortfolio(t, {
      baseCurrency: "IDR",
      country: "ID",
    });
    return { t, portfolioId, headers: auth(t) };
  }

  async function mkBond(symbol: string, market: string, maturityDate?: string) {
    const [row] = await app.db
      .insert(instruments)
      .values({
        symbol,
        market,
        assetClass: "bond" as "equity",
        currency: "IDR",
        name: symbol,
        ...(maturityDate ? { maturityDate } : {}),
      })
      .returning();
    return row!;
  }

  async function taxOf(headers: Record<string, string>, portfolioId: string, year: number) {
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=${year}`,
      headers,
    });
    expect(res.statusCode).toBe(200);
    return res.json().indonesianFinalTax as IdTax;
  }

  it("taxes coupons only when a bond is redeemed at par", async () => {
    const { portfolioId, headers } = await book("tax-id-bond-par");
    const bond = await mkBond("ORI020-PAR", "IDX");
    await seedTransaction(app, portfolioId, headers, {
      type: "buy",
      instrumentId: bond.id,
      quantity: "1",
      price: "1000000",
      currency: "IDR",
      executedAt: "2024-02-01T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "coupon",
      instrumentId: bond.id,
      quantity: "0",
      price: "50000",
      currency: "IDR",
      executedAt: "2025-03-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "sell",
      instrumentId: bond.id,
      quantity: "1",
      price: "1000000",
      currency: "IDR",
      executedAt: "2025-08-15T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.disposals).toEqual([]);
    expect(id.totalSalesTax).toBe("0.00");
    expect(id.income.map((r) => r.category)).toEqual(["bond_interest"]);
    expect(id.income[0]).toMatchObject({ gross: "50000.00", tax: "5000.00" });
    expect(id.estimatedTax).toBe("5000.00");
  });

  it("taxes a sale above clean cost at 10% of the discount, fees excluded, not at 0.1%", async () => {
    const { portfolioId, headers } = await book("tax-id-bond-up");
    const bond = await mkBond("ORI020-UP", "IDX");
    await seedTransaction(app, portfolioId, headers, {
      type: "buy",
      instrumentId: bond.id,
      quantity: "1",
      price: "1000000",
      fees: "5000",
      currency: "IDR",
      executedAt: "2025-01-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "sell",
      instrumentId: bond.id,
      quantity: "1",
      price: "1010000",
      fees: "2000",
      currency: "IDR",
      executedAt: "2025-06-15T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    // 10,000 discount × 10%. Not 0.1% of 1,010,000, and not reduced by the 5,000 buy fee.
    expect(id.disposals).toEqual([]);
    expect(id.totalSalesTax).toBe("0.00");
    expect(id.income).toEqual([
      expect.objectContaining({
        category: "bond_discount",
        gross: "10000.00",
        tax: "1000.00",
        rate: "0.10",
        exemption: null,
        taxBasis: "estimated",
        withheldAtSource: true,
      }),
    ]);
    expect(id.estimatedTax).toBe("1000.00");
    expect(id.taxWithheldAtSource).toBe("1000.00");
    expect(id.byYear.find((y) => y.year === 2025)?.tax).toBe("1000.00");
  });

  it("uses a withholding recorded on the sell instead of 10%", async () => {
    const { portfolioId, headers } = await book("tax-id-bond-recorded");
    const bond = await mkBond("ORI020-REC", "IDX");
    await seedTransaction(app, portfolioId, headers, {
      type: "buy",
      instrumentId: bond.id,
      quantity: "1",
      price: "1000000",
      currency: "IDR",
      executedAt: "2025-01-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "sell",
      instrumentId: bond.id,
      quantity: "1",
      price: "1010000",
      tax: "2500",
      currency: "IDR",
      executedAt: "2025-06-15T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.income[0]).toMatchObject({
      category: "bond_discount",
      tax: "2500.00",
      taxBasis: "recorded",
    });
    expect(id.totalSalesTax).toBe("0.00");
  });

  it("does not let a sale below cost produce a negative tax or reduce an earlier coupon", async () => {
    const { portfolioId, headers } = await book("tax-id-bond-down");
    const bond = await mkBond("ORI020-DOWN", "IDX");
    await seedTransaction(app, portfolioId, headers, {
      type: "buy",
      instrumentId: bond.id,
      quantity: "1",
      price: "1000000",
      currency: "IDR",
      executedAt: "2024-06-01T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "coupon",
      instrumentId: bond.id,
      quantity: "0",
      price: "100000",
      currency: "IDR",
      executedAt: "2025-02-01T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "sell",
      instrumentId: bond.id,
      quantity: "1",
      price: "990000",
      currency: "IDR",
      executedAt: "2025-09-01T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.income.find((r) => r.category === "bond_interest")).toMatchObject({
      tax: "10000.00",
    });
    expect(id.income.find((r) => r.category === "bond_discount")).toMatchObject({
      gross: "-10000.00",
      tax: "0.00",
      exemption: "negative_discount",
      rate: "0",
    });
    expect(id.estimatedTax).toBe("10000.00");
    expect(id.totalIncomeTax).toBe("10000.00");
    expect(id.totalSalesTax).toBe("0.00");
  });

  it("uses 15% when the sale is before 30 Aug 2021 and no tax was recorded", async () => {
    const { portfolioId, headers } = await book("tax-id-bond-15");
    const bond = await mkBond("ORI020-15", "IDX");
    await seedTransaction(app, portfolioId, headers, {
      type: "buy",
      instrumentId: bond.id,
      quantity: "1",
      price: "1000000",
      currency: "IDR",
      executedAt: "2020-01-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "sell",
      instrumentId: bond.id,
      quantity: "1",
      price: "1010000",
      currency: "IDR",
      executedAt: "2021-08-01T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2021);
    expect(id.income[0]).toMatchObject({
      category: "bond_discount",
      rate: "0.15",
      tax: "1500.00",
      taxBasis: "estimated",
    });
    expect(id.byYear.find((y) => y.year === 2021)?.tax).toBe("1500.00");
    expect(id.disposals).toEqual([]);
  });

  it("skips paper maturing within a year of purchase", async () => {
    const { portfolioId, headers } = await book("tax-id-bond-spn");
    const bond = await mkBond("SPN-1", "SBN", "2025-12-01");
    await seedTransaction(app, portfolioId, headers, {
      type: "buy",
      instrumentId: bond.id,
      quantity: "1",
      price: "1000000",
      currency: "IDR",
      executedAt: "2025-01-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "sell",
      instrumentId: bond.id,
      quantity: "1",
      price: "1010000",
      currency: "IDR",
      executedAt: "2025-06-15T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.income).toEqual([]);
    expect(id.disposals).toEqual([]);
    expect(id.estimatedTax).toBe("0.00");
    expect(id.totalSalesTax).toBe("0.00");
  });

  it("taxes an SBN bond's discount and coupon, and not as an IDX share sale", async () => {
    const { portfolioId, headers } = await book("tax-id-bond-sbn");
    const bond = await mkBond("SBN-ORI", "SBN");
    const foreign = await mkBond("BUND", "XETRA");
    await seedTransaction(app, portfolioId, headers, {
      type: "buy",
      instrumentId: bond.id,
      quantity: "1",
      price: "1000000",
      currency: "IDR",
      executedAt: "2024-01-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "coupon",
      instrumentId: bond.id,
      quantity: "0",
      price: "20000",
      currency: "IDR",
      executedAt: "2025-04-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "sell",
      instrumentId: bond.id,
      quantity: "1",
      price: "1010000",
      currency: "IDR",
      executedAt: "2025-07-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "buy",
      instrumentId: foreign.id,
      quantity: "1",
      price: "1000000",
      currency: "IDR",
      executedAt: "2024-01-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "sell",
      instrumentId: foreign.id,
      quantity: "1",
      price: "1010000",
      currency: "IDR",
      executedAt: "2025-07-15T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.disposals).toEqual([]);
    expect(id.totalSalesTax).toBe("0.00");
    expect(id.income.find((r) => r.category === "bond_interest")).toMatchObject({
      tax: "2000.00",
    });
    expect(id.income.filter((r) => r.category === "bond_discount")).toEqual([
      expect.objectContaining({ gross: "10000.00", tax: "1000.00", rate: "0.10" }),
    ]);
    expect(id.estimatedTax).toBe("3000.00");
  });
});

describe("Indonesian crypto sales tax by venue", () => {
  beforeAll(async () => {
    await setupTaxIdApp();
  });

  afterAll(async () => {
    await teardownTaxIdApp();
  });

  async function book(
    sub: string,
    opts: { country?: string | null; cryptoTaxVenue?: "domestic" | "foreign" | null } = {},
  ) {
    const t = await token(sub);
    await setTaxRegime(t, "ID");
    const portfolioId = await createPortfolio(t, {
      baseCurrency: "IDR",
      country: opts.country ?? null,
      cryptoTaxVenue: opts.cryptoTaxVenue ?? null,
    });
    const [coin] = await app.db
      .insert(instruments)
      .values({
        symbol: `${sub}-BTC`,
        market: "CCC",
        assetClass: "crypto" as "equity",
        currency: "IDR",
        name: "Bitcoin",
      })
      .returning();
    return { portfolioId, headers: auth(t), coin: coin! };
  }

  async function taxOf(headers: Record<string, string>, portfolioId: string, year: number) {
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=${year}`,
      headers,
    });
    expect(res.statusCode).toBe(200);
    return res.json().indonesianFinalTax as {
      disposals: unknown[];
      totalSalesTax: string;
      totalCryptoTax: string;
      totalCryptoProceeds: string;
      estimatedTax: string;
      taxWithheldAtSource: string;
      cryptoDisposals: {
        rate: string | null;
        tax: string;
        venue: string;
        taxBasis: string | null;
      }[];
    };
  }

  async function roundTrip(
    headers: Record<string, string>,
    portfolioId: string,
    instrumentId: string,
    sell: { price: string; at: string; fees?: string; tax?: string },
    buyPrice = "1000000",
  ) {
    await seedTransaction(app, portfolioId, headers, {
      type: "buy",
      instrumentId,
      quantity: "1",
      price: buyPrice,
      currency: "IDR",
      executedAt: "2024-01-15T00:00:00.000Z",
    });
    await seedTransaction(app, portfolioId, headers, {
      type: "sell",
      instrumentId,
      quantity: "1",
      price: sell.price,
      currency: "IDR",
      fees: sell.fees,
      tax: sell.tax,
      executedAt: sell.at,
    });
  }

  it("taxes a domestic sale on 2025-08-01 at 0.21% of gross, not as a share sale", async () => {
    const { portfolioId, headers, coin } = await book("tax-id-crypto-dom", {
      cryptoTaxVenue: "domestic",
    });
    await roundTrip(headers, portfolioId, coin.id, {
      price: "1000000",
      at: "2025-08-01T00:00:00.000Z",
      fees: "5000",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.disposals).toEqual([]);
    expect(id.totalSalesTax).toBe("0.00");
    expect(id.totalCryptoProceeds).toBe("1000000.00");
    expect(id.totalCryptoTax).toBe("2100.00");
    expect(id.cryptoDisposals[0]).toMatchObject({
      rate: "0.0021",
      venue: "domestic",
      taxBasis: "estimated",
    });
    expect(id.estimatedTax).toBe("2100.00");
    expect(id.taxWithheldAtSource).toBe("2100.00");
  });

  it("uses 0.10% on 2025-07-31", async () => {
    const { portfolioId, headers, coin } = await book("tax-id-crypto-jul", {
      cryptoTaxVenue: "domestic",
    });
    await roundTrip(headers, portfolioId, coin.id, {
      price: "1000000",
      at: "2025-07-31T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.totalCryptoTax).toBe("1000.00");
    expect(id.cryptoDisposals[0]!.rate).toBe("0.001");
  });

  it("uses 1% for a foreign venue on 2025-08-01", async () => {
    const { portfolioId, headers, coin } = await book("tax-id-crypto-for", {
      country: "ID",
      cryptoTaxVenue: "foreign",
    });
    await roundTrip(headers, portfolioId, coin.id, {
      price: "1000000",
      at: "2025-08-01T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.totalCryptoTax).toBe("10000.00");
    expect(id.cryptoDisposals[0]).toMatchObject({ venue: "foreign", rate: "0.01" });
    expect(id.totalSalesTax).toBe("0.00");
  });

  it("estimates nothing when the venue is unset and the country is not Indonesia", async () => {
    const { portfolioId, headers, coin } = await book("tax-id-crypto-de", { country: "DE" });
    await roundTrip(headers, portfolioId, coin.id, {
      price: "1000000",
      at: "2025-08-01T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.cryptoDisposals).toEqual([]);
    expect(id.totalCryptoTax).toBe("0.00");
    expect(id.estimatedTax).toBe("0.00");
    expect(id.totalSalesTax).toBe("0.00");
  });

  it("treats an Indonesian portfolio with no venue as domestic", async () => {
    const { portfolioId, headers, coin } = await book("tax-id-crypto-id", { country: "ID" });
    await roundTrip(headers, portfolioId, coin.id, {
      price: "1000000",
      at: "2025-08-01T00:00:00.000Z",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.totalCryptoTax).toBe("2100.00");
    expect(id.cryptoDisposals[0]!.venue).toBe("domestic");
  });

  it("taxes a losing sale on the gross proceeds", async () => {
    const { portfolioId, headers, coin } = await book("tax-id-crypto-loss", {
      cryptoTaxVenue: "domestic",
    });
    await roundTrip(
      headers,
      portfolioId,
      coin.id,
      { price: "1000000", at: "2025-08-01T00:00:00.000Z", fees: "5000" },
      "2000000",
    );
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.totalCryptoProceeds).toBe("1000000.00");
    expect(id.totalCryptoTax).toBe("2100.00");
  });

  it("lets a withholding recorded on the sell win", async () => {
    const { portfolioId, headers, coin } = await book("tax-id-crypto-rec", {
      cryptoTaxVenue: "domestic",
    });
    await roundTrip(headers, portfolioId, coin.id, {
      price: "1000000",
      at: "2025-08-01T00:00:00.000Z",
      tax: "50",
    });
    const id = await taxOf(headers, portfolioId, 2025);
    expect(id.cryptoDisposals[0]).toMatchObject({ tax: "50.00", taxBasis: "recorded" });
    expect(id.estimatedTax).toBe("50.00");
  });

  it("exempts an attested reinvested domestic dividend and ignores the flag elsewhere", async () => {
    const t = await token("tax-id-reinvested");
    const mk = async (
      symbol: string,
      market: string,
      assetClass: "equity" | "bond" | "mutual_fund",
    ) => {
      const [row] = await app.db
        .insert(instruments)
        .values({ symbol, market, assetClass, currency: "IDR", name: symbol })
        .returning();
      return row!;
    };
    const idx = await mk("IDX-REINV", "IDX", "equity");
    const bond = await mk("ORI-REINV", "IDX", "bond");
    const fund = await mk("RD-REINV", "IDX", "mutual_fund");
    const us = await mk("US-REINV", "US", "equity");
    const portfolioId = await createPortfolio(t, { baseCurrency: "IDR", country: "ID" });
    await setTaxRegime(t, "ID");
    const headers = auth(t);
    const income = (payload: Record<string, unknown>) =>
      seedTransaction(app, portfolioId, headers, {
        quantity: "0",
        currency: "IDR",
        executedAt: "2025-04-10T00:00:00.000Z",
        ...payload,
      });

    const flagged = await income({
      type: "dividend",
      instrumentId: idx.id,
      price: "1000000",
      idReinvested: true,
    });
    await income({ type: "coupon", instrumentId: bond.id, price: "500000", idReinvested: true });
    await income({ type: "dividend", instrumentId: fund.id, price: "300000", idReinvested: true });
    await income({
      type: "dividend",
      instrumentId: us.id,
      price: "100",
      tax: "15",
      idReinvested: true,
    });

    const before = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers,
    });
    expect(before.statusCode).toBe(200);
    const id = before.json().indonesianFinalTax;
    expect(id.income).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          symbol: "IDX-REINV",
          category: "domestic_dividend",
          exemption: "reinvested",
          rate: "0",
          gross: "1000000.00",
          tax: "0.00",
        }),
        expect.objectContaining({
          symbol: "ORI-REINV",
          category: "bond_interest",
          exemption: null,
          tax: "50000.00",
        }),
        expect.objectContaining({
          symbol: "RD-REINV",
          category: "fund_distribution",
          exemption: null,
          tax: "0.00",
        }),
      ]),
    );
    expect(id.totalIncomeGross).toBe("1800000.00");
    expect(id.totalIncomeTax).toBe("50000.00");
    expect(id.taxToSelfPay).toBe("0.00");
    // An attested reinvestment owes nothing, so it is not a payment to make.
    expect(id.selfPay).toEqual([]);
    expect(id.foreignIncomeGross).toBe("115.00");
    expect(id.foreignTaxWithheld).toBe("15.00");
    expect(id.income.find((r: { category: string }) => r.category === "foreign").exemption).toBe(
      null,
    );

    const cleared = await app.inject({
      method: "PATCH",
      url: `/portfolios/${portfolioId}/transactions/${flagged.id}`,
      headers,
      payload: {
        type: "dividend",
        instrumentId: idx.id,
        quantity: "0",
        price: "1000000",
        currency: "IDR",
        executedAt: "2025-04-10T00:00:00.000Z",
        idReinvested: false,
      },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().idReinvested).toBe(false);

    const after = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/tax?year=2025`,
      headers,
    });
    const restored = after.json().indonesianFinalTax;
    expect(restored.income).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          symbol: "IDX-REINV",
          exemption: null,
          rate: "0.10",
          tax: "100000.00",
        }),
      ]),
    );
    expect(restored.taxToSelfPay).toBe("100000.00");
    expect(restored.selfPay).toEqual([
      expect.objectContaining({
        transactionId: flagged.id,
        paidOn: "2025-04-10",
        tax: "100000.00",
        dueDate: "2025-05-15",
      }),
    ]);
    expect(restored.totalIncomeGross).toBe("1800000.00");
  });
});

import { describe, it, expect } from "vitest";
import {
  indonesianFinalTax,
  classifyIdIncome,
  idCryptoRate,
  idCryptoVenue,
  idCashBalancesBefore,
  idCashBalancesAtPayments,
  idDepositBalanceIdr,
  idDepositInterestExempt,
  type IdIncomeInput,
} from "../src/tax-id.js";
import type { CoreTransaction } from "../src/types.js";
import type { FxRateFn } from "../src/networth.js";
import { row, empty } from "./tax-id-helpers.js";

describe("the Rp7.5M small-balance exemption for bank interest", () => {
  /** A cash row of a portfolio: `price` carries the amount for deposits and interest. */
  const tx = (
    type: CoreTransaction["type"],
    price: string,
    currency: string,
    date: string,
  ): CoreTransaction => ({
    instrumentId: null,
    type,
    quantity: "0",
    price,
    fees: "0",
    currency,
    executedAt: new Date(`${date}T00:00:00.000Z`),
  });
  /** USD → IDR at 16,000, nothing else. */
  const fx: FxRateFn = (from, to) =>
    from === to ? "1" : from === "USD" && to === "IDR" ? "16000" : null;
  const interest = (o: Partial<IdIncomeInput>) =>
    row({ symbol: "Cash interest · IDR", category: "deposit_interest", gross: "10000", ...o });

  it("exempts a balance of exactly Rp7,500,000 and taxes Rp7,500,001", () => {
    expect(idDepositInterestExempt("7500000")).toBe(true);
    expect(idDepositInterestExempt("7500000.00")).toBe(true);
    expect(idDepositInterestExempt("7500001")).toBe(false);
    expect(idDepositInterestExempt("7500000.01")).toBe(false);
    expect(idDepositInterestExempt("0")).toBe(true);
  });

  it("taxes interest whose balance is unknown or negative (a data gap, not a small balance)", () => {
    expect(idDepositInterestExempt(null)).toBe(false);
    expect(idDepositInterestExempt(undefined)).toBe(false);
    expect(idDepositInterestExempt("-1")).toBe(false);
  });

  it("applies 0 tax to exempt interest, keeps it in the gross, and labels the row", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [
        interest({ gross: "10000", depositBalanceIdr: "7500000" }),
        interest({ gross: "40000", depositBalanceIdr: "7500001" }),
      ],
    });
    expect(result.income).toEqual([
      expect.objectContaining({
        category: "deposit_interest",
        exemption: "small_balance",
        rate: "0",
        gross: "10000.00",
        tax: "0.00",
        net: "10000.00",
        taxBasis: null,
      }),
      expect.objectContaining({
        category: "deposit_interest",
        exemption: null,
        rate: "0.20",
        gross: "40000.00",
        tax: "8000.00",
        taxBasis: "estimated",
      }),
    ]);
    expect(result.totalIncomeGross).toBe("50000.00");
    expect(result.totalIncomeTax).toBe("8000.00");
    expect(result.estimatedTax).toBe("8000.00");
    expect(result.incomeByCategory).toEqual([
      {
        category: "deposit_interest",
        rate: "0.20",
        gross: "50000.00",
        exemptGross: "10000.00",
        tax: "8000.00",
        withheldAtSource: true,
      },
    ]);
    expect(result.byYear).toEqual([
      { year: 2026, realized: "0.00", income: "50000.00", foreignIncome: "0.00", tax: "8000.00" },
    ]);
  });

  it("uses a withholding the bank recorded even when the balance looks small", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [interest({ gross: "10000", recordedTax: "2000", depositBalanceIdr: "100" })],
    });
    expect(result.income[0]).toMatchObject({ exemption: null, tax: "2000.00" });
  });

  it("never exempts securities income, whatever the balance", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [
        row({
          symbol: "BBCA",
          category: "domestic_dividend",
          gross: "100000",
          depositBalanceIdr: "0",
        }),
        row({
          symbol: "ORI023",
          category: "bond_interest",
          gross: "100000",
          depositBalanceIdr: "0",
        }),
        row({
          symbol: "RDPU",
          category: "fund_distribution",
          gross: "100000",
          depositBalanceIdr: "0",
        }),
      ],
    });
    expect(result.income.map((r) => [r.symbol, r.exemption, r.tax])).toEqual([
      ["BBCA", null, "10000.00"],
      ["ORI023", null, "10000.00"],
      ["RDPU", null, "0.00"],
    ]);
    expect(result.incomeByCategory.every((c) => c.exemptGross === "0.00")).toBe(true);
  });

  describe("the balance before a payment", () => {
    it("is the cash of every earlier row, the payment itself and later rows left out", () => {
      const txns = [
        tx("deposit", "5000000", "IDR", "2026-01-02"),
        tx("interest", "1000", "IDR", "2026-01-31"),
        tx("deposit", "9000000", "IDR", "2026-02-15"),
        tx("interest", "2000", "IDR", "2026-02-28"),
      ];
      expect(idCashBalancesBefore(txns, txns[1]!)).toEqual({ IDR: "5000000" });
      expect(idCashBalancesBefore(txns, txns[3]!)).toEqual({ IDR: "14001000" });
    });

    it("includes other rows at the payment's own instant, but not the payment", () => {
      // Date-only imports book a same-day deposit at the same midnight as the interest.
      const txns = [
        tx("deposit", "7000000", "IDR", "2026-01-02"),
        tx("deposit", "600000", "IDR", "2026-01-31"),
        tx("interest", "1000", "IDR", "2026-01-31"),
      ];
      const balances = idCashBalancesBefore(txns, txns[2]!);
      expect(balances).toEqual({ IDR: "7600000" });
      expect(idDepositInterestExempt(idDepositBalanceIdr(balances, fx))).toBe(false);
    });

    it("is unknown before the first explicit cash movement (imported trades only)", () => {
      const txns = [
        tx("interest", "1000", "IDR", "2026-01-31"),
        tx("interest", "1000", "IDR", "2026-02-28"),
      ];
      expect(idCashBalancesBefore(txns, txns[1]!)).toBeNull();
      expect(idDepositBalanceIdr(null, fx)).toBeNull();
    });

    it("counts IDR cash with no portfolio country the same way", () => {
      // classifyIdIncome treats IDR cash interest without a country as Indonesian bank
      // interest; the balance then decides the exemption like for an ID portfolio.
      expect(classifyIdIncome({ type: "interest", currency: "IDR", portfolioCountry: null })).toBe(
        "deposit_interest",
      );
      const txns = [
        tx("deposit", "2000000", "IDR", "2026-01-02"),
        tx("interest", "800", "IDR", "2026-01-31"),
      ];
      const balance = idDepositBalanceIdr(idCashBalancesBefore(txns, txns[1]!), fx);
      expect(balance).toBe("2000000");
      expect(idDepositInterestExempt(balance)).toBe(true);
    });

    it("converts a foreign-currency balance to IDR, which can cross the threshold", () => {
      // Rp7,000,000 on its own is exempt; USD 50 (Rp800,000) at the same bank takes the
      // total to Rp7,800,000.
      const txns = [
        tx("deposit", "7000000", "IDR", "2026-01-02"),
        tx("deposit", "50", "USD", "2026-01-03"),
        tx("interest", "1000", "IDR", "2026-01-31"),
      ];
      const balances = idCashBalancesBefore(txns, txns[2]!);
      expect(balances).toEqual({ IDR: "7000000", USD: "50" });
      const idr = idDepositBalanceIdr(balances, fx);
      expect(idr).toBe("7800000");
      expect(idDepositInterestExempt(idr)).toBe(false);
      expect(idDepositInterestExempt(idDepositBalanceIdr({ IDR: "7000000" }, fx))).toBe(true);
    });

    it("gives every payment the same balance in one walk as one by one", () => {
      const txns = [
        tx("interest", "50", "IDR", "2025-12-31"), // before any cash movement: unknown
        tx("deposit", "7000000", "IDR", "2026-01-02"),
        tx("deposit", "50", "USD", "2026-01-31"),
        tx("interest", "1000", "IDR", "2026-01-31"),
        tx("interest", "2", "USD", "2026-01-31"),
        tx("withdrawal", "300000", "IDR", "2026-02-10"),
        tx("interest", "900", "IDR", "2026-02-28"),
      ].reverse(); // unsorted input
      const payments = txns.filter((t) => t.type === "interest");
      const walked = idCashBalancesAtPayments(txns, payments);
      expect(walked.size).toBe(payments.length);
      for (const p of payments) {
        // Record for record, every currency (not just the IDR total).
        expect(walked.get(p)).toEqual(idCashBalancesBefore(txns, p));
      }
      expect(walked.get(txns.find((t) => t.price === "50" && t.type === "interest")!)).toBeNull();
      // A payment only in its own currency (EUR here) adds no "0" entry; one outside the
      // list has none at all.
      const eur = tx("interest", "3", "EUR", "2026-03-31");
      const withEur = [...txns, eur];
      expect(idCashBalancesAtPayments(withEur, [eur]).get(eur)).toEqual(
        idCashBalancesBefore(withEur, eur),
      );
      expect(idCashBalancesBefore(withEur, eur)).not.toHaveProperty("EUR");
      expect(idCashBalancesAtPayments(txns, [eur]).has(eur)).toBe(false);
    });

    it("is unknown when a currency has no rate into IDR, unless its balance is zero", () => {
      expect(idDepositBalanceIdr({ IDR: "100", EUR: "5" }, fx)).toBeNull();
      expect(idDepositBalanceIdr({ IDR: "100", EUR: "0" }, fx)).toBe("100");
    });
  });
});

describe("bond and sukuk discount", () => {
  const discount = (on: string, gross: string, extra: Partial<IdIncomeInput> = {}) =>
    row({ symbol: "ORI020", category: "bond_discount", gross, on, ...extra });

  it("taxes a sale before 30 Aug 2021 at 15% and one on that date at 10%", () => {
    const early = indonesianFinalTax({
      year: 2021,
      disposals: [],
      income: [discount("2021-08-01", "10000", { year: 2021 })],
      byYear: [{ year: 2021, proceeds: "0", realized: "0", salesTax: "0" }],
    });
    expect(early.income[0]).toMatchObject({
      category: "bond_discount",
      rate: "0.15",
      tax: "1500.00",
      withheldAtSource: true,
      taxBasis: "estimated",
      exemption: null,
    });
    expect(early.byYear[0]!.tax).toBe("1500.00");
    expect(early.estimatedTax).toBe("1500.00");
    expect(early.taxWithheldAtSource).toBe("1500.00");
    expect(early.taxToSelfPay).toBe("0.00");

    const cutover = indonesianFinalTax({
      ...empty,
      income: [discount("2021-08-30", "10000")],
    });
    expect(cutover.income[0]).toMatchObject({ rate: "0.10", tax: "1000.00" });
  });

  it("does not tax a discount below cost and does not reduce an earlier coupon", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [
        row({ symbol: "ORI020", category: "bond_interest", gross: "100000" }),
        discount("2026-06-01", "-10000"),
      ],
    });
    expect(result.income.find((r) => r.category === "bond_interest")).toMatchObject({
      tax: "10000.00",
    });
    expect(result.income.find((r) => r.category === "bond_discount")).toMatchObject({
      tax: "0.00",
      rate: "0",
      exemption: "negative_discount",
      gross: "-10000.00",
      withheldAtSource: true,
    });
    expect(result.estimatedTax).toBe("10000.00");
    expect(result.taxWithheldAtSource).toBe("10000.00");
  });

  it("lets a recorded withholding win, including when the discount is negative", () => {
    const recorded = indonesianFinalTax({
      ...empty,
      income: [discount("2026-06-01", "10000", { recordedTax: "2500" })],
    });
    expect(recorded.income[0]).toMatchObject({
      tax: "2500.00",
      taxBasis: "recorded",
      exemption: null,
      rate: "0.10",
    });
    const loss = indonesianFinalTax({
      ...empty,
      income: [discount("2026-06-01", "-10000", { recordedTax: "400" })],
    });
    expect(loss.income[0]).toMatchObject({
      tax: "400.00",
      exemption: null,
      taxBasis: "recorded",
    });
  });

  it("keeps a 15% discount and a 10% discount in the same year as two rows", () => {
    const result = indonesianFinalTax({
      year: 2021,
      disposals: [],
      income: [
        discount("2021-08-01", "10000", { year: 2021 }),
        discount("2021-09-01", "10000", { year: 2021 }),
      ],
      byYear: [],
    });
    expect(result.income).toHaveLength(2);
    expect(result.income.map((r) => r.rate).sort()).toEqual(["0.10", "0.15"]);
    expect(result.estimatedTax).toBe("2500.00");
    expect(result.incomeByCategory).toEqual([
      expect.objectContaining({
        category: "bond_discount",
        gross: "20000.00",
        tax: "2500.00",
        withheldAtSource: true,
      }),
    ]);
  });
});

describe("crypto sales tax by venue", () => {
  const sale = (
    when: string,
    venue: "domestic" | "foreign",
    proceeds = "1000000",
    tax?: string,
  ) => ({ symbol: "BTC", when, venue, proceeds, ...(tax !== undefined ? { tax } : {}) });

  it("picks the domestic and foreign rates off the sale date", () => {
    expect(idCryptoRate("domestic", "2022-04-30")).toBeNull();
    expect(idCryptoRate("foreign", "2022-04-30")).toBeNull();
    expect(idCryptoRate("domestic", "2022-05-01")).toBe("0.001");
    expect(idCryptoRate("foreign", "2025-07-31")).toBe("0.002");
    expect(idCryptoRate("domestic", "2025-08-01")).toBe("0.0021");
    expect(idCryptoRate("foreign", "2025-08-01")).toBe("0.01");
    expect(idCryptoVenue(null, "ID")).toBe("domestic");
    expect(idCryptoVenue(null, "DE")).toBeNull();
    expect(idCryptoVenue(null, null)).toBeNull();
    expect(idCryptoVenue("foreign", "ID")).toBe("foreign");
  });

  it("taxes a domestic sale at 0.21% from 1 Aug 2025 and 0.10% the day before", () => {
    const later = indonesianFinalTax({
      ...empty,
      year: 2025,
      cryptoDisposals: [sale("2025-08-01", "domestic")],
    });
    expect(later.cryptoDisposals[0]).toMatchObject({
      rate: "0.0021",
      tax: "2100.00",
      taxBasis: "estimated",
      venue: "domestic",
    });
    expect(later.totalCryptoTax).toBe("2100.00");
    expect(later.totalCryptoProceeds).toBe("1000000.00");
    expect(later.totalSalesTax).toBe("0.00");
    expect(later.estimatedTax).toBe("2100.00");
    expect(later.taxWithheldAtSource).toBe("2100.00");
    expect(later.taxToSelfPay).toBe("0.00");

    const earlier = indonesianFinalTax({
      ...empty,
      year: 2025,
      cryptoDisposals: [sale("2025-07-31", "domestic")],
    });
    expect(earlier.totalCryptoTax).toBe("1000.00");
    expect(earlier.cryptoDisposals[0]!.rate).toBe("0.001");
  });

  it("taxes a foreign-venue sale at 1% from 1 Aug 2025", () => {
    const result = indonesianFinalTax({
      ...empty,
      year: 2025,
      cryptoDisposals: [sale("2025-08-01", "foreign")],
    });
    expect(result.totalCryptoTax).toBe("10000.00");
    expect(result.cryptoDisposals[0]!.rate).toBe("0.01");
    expect(result.totalSalesTax).toBe("0.00");
  });

  it("makes no estimate before 1 May 2022", () => {
    const result = indonesianFinalTax({
      ...empty,
      year: 2022,
      cryptoDisposals: [sale("2022-04-30", "domestic")],
    });
    expect(result.cryptoDisposals).toEqual([]);
    expect(result.totalCryptoTax).toBe("0.00");
    expect(result.estimatedTax).toBe("0.00");
  });

  it("taxes the gross sale value of a loss, unless a recorded withholding wins", () => {
    const loss = indonesianFinalTax({
      ...empty,
      year: 2025,
      cryptoDisposals: [sale("2025-08-01", "domestic", "1000000")],
    });
    expect(loss.totalCryptoTax).toBe("2100.00");
    const recorded = indonesianFinalTax({
      ...empty,
      year: 2025,
      cryptoDisposals: [sale("2025-08-01", "domestic", "1000000", "50")],
    });
    expect(recorded.cryptoDisposals[0]).toMatchObject({ tax: "50.00", taxBasis: "recorded" });
    expect(recorded.estimatedTax).toBe("50.00");
    expect(recorded.totalSalesTax).toBe("0.00");
  });

  it("adds crypto tax to the year without touching the 0.1% share total", () => {
    const result = indonesianFinalTax({
      year: 2025,
      disposals: [{ symbol: "BBCA", when: "2025-06-01", proceeds: "1000000" }],
      income: [],
      byYear: [{ year: 2025, proceeds: "1000000", realized: "0", salesTax: "1000" }],
      cryptoDisposals: [sale("2025-08-01", "domestic")],
    });
    expect(result.totalSalesTax).toBe("1000.00");
    expect(result.totalProceeds).toBe("1000000.00");
    expect(result.totalCryptoTax).toBe("2100.00");
    expect(result.estimatedTax).toBe("3100.00");
    expect(result.byYear[0]).toMatchObject({ tax: "3100.00" });
  });
});

describe("reinvested domestic dividends", () => {
  it("zeroes the tax, keeps the gross, and leaves taxToSelfPay", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [
        row({
          symbol: "BBCA",
          category: "domestic_dividend",
          gross: "1000000",
          reinvested: true,
        }),
        row({ symbol: "BBCA", category: "domestic_dividend", gross: "200000" }),
      ],
    });
    expect(result.income).toEqual([
      expect.objectContaining({
        symbol: "BBCA",
        category: "domestic_dividend",
        exemption: "reinvested",
        rate: "0",
        gross: "1000000.00",
        tax: "0.00",
        net: "1000000.00",
        withheldAtSource: false,
        taxBasis: null,
      }),
      expect.objectContaining({
        exemption: null,
        rate: "0.10",
        gross: "200000.00",
        tax: "20000.00",
        taxBasis: "estimated",
      }),
    ]);
    expect(result.totalIncomeGross).toBe("1200000.00");
    expect(result.totalIncomeTax).toBe("20000.00");
    expect(result.taxToSelfPay).toBe("20000.00");
    expect(result.estimatedTax).toBe("20000.00");
    expect(result.incomeByCategory.find((c) => c.category === "domestic_dividend")).toMatchObject({
      rate: "0.10",
      gross: "1200000.00",
      exemptGross: "1000000.00",
      tax: "20000.00",
    });
    expect(result.byYear[0]).toMatchObject({ year: 2026, income: "1200000.00", tax: "20000.00" });
  });

  it("does nothing for a foreign dividend, a coupon, or a fund distribution", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [
        row({
          symbol: "AAPL",
          category: "foreign",
          gross: "100",
          recordedTax: "15",
          reinvested: true,
        }),
        row({ symbol: "ORI", category: "bond_interest", gross: "500000", reinvested: true }),
        row({ symbol: "RD", category: "fund_distribution", gross: "300000", reinvested: true }),
      ],
    });
    expect(result.income.find((r) => r.category === "foreign")).toMatchObject({
      exemption: null,
      tax: null,
    });
    expect(result.foreignIncomeGross).toBe("100.00");
    expect(result.foreignTaxWithheld).toBe("15.00");
    expect(result.income.find((r) => r.category === "bond_interest")).toMatchObject({
      exemption: null,
      rate: "0.10",
      tax: "50000.00",
    });
    expect(result.income.find((r) => r.category === "fund_distribution")).toMatchObject({
      exemption: null,
      rate: "0",
      tax: "0.00",
    });
    expect(result.estimatedTax).toBe("50000.00");
    expect(result.taxToSelfPay).toBe("0.00");
  });
});

describe("gold-bar PPh 22", () => {
  const sale = (when: string, proceedsIdr: string, tax?: string, proceeds = proceedsIdr) => ({
    symbol: "XAU",
    when,
    proceeds,
    proceedsIdr,
    ...(tax !== undefined ? { tax } : {}),
  });

  it("charges nothing at Rp10,000,000 and 0.25% one rupiah over", () => {
    const at = indonesianFinalTax({
      ...empty,
      year: 2025,
      goldDisposals: [sale("2025-08-01", "10000000")],
    });
    expect(at.goldDisposals).toEqual([]);
    expect(at.totalGoldTax).toBe("0.00");
    expect(at.estimatedTax).toBe("0.00");
    expect(at.taxToSelfPay).toBe("0.00");
    expect(at.totalSalesTax).toBe("0.00");

    const over = indonesianFinalTax({
      ...empty,
      year: 2025,
      goldDisposals: [sale("2025-08-01", "10000001")],
    });
    expect(over.goldDisposals[0]).toMatchObject({
      rate: "0.0025",
      tax: "25000.00",
      taxBasis: "estimated",
    });
    expect(over.totalGoldProceeds).toBe("10000001.00");
    expect(over.totalGoldTax).toBe("25000.00");
    expect(over.estimatedTax).toBe("0.00");
    expect(over.taxWithheldAtSource).toBe("0.00");
    expect(over.taxToSelfPay).toBe("0.00");
    expect(over.byYear.find((y) => y.year === 2025)?.tax ?? "0.00").toBe("0.00");
  });

  it("shows a recorded withholding instead of 0.25%, including before the date", () => {
    const recorded = indonesianFinalTax({
      ...empty,
      year: 2025,
      goldDisposals: [sale("2025-09-01", "20000000", "1000")],
    });
    expect(recorded.goldDisposals[0]).toMatchObject({
      tax: "1000.00",
      rate: null,
      taxBasis: "recorded",
    });
    expect(recorded.totalGoldTax).toBe("1000.00");
    expect(recorded.estimatedTax).toBe("0.00");

    const early = indonesianFinalTax({
      ...empty,
      year: 2025,
      goldDisposals: [sale("2025-07-31", "20000000", "80")],
    });
    expect(early.goldDisposals[0]).toMatchObject({ tax: "80.00", taxBasis: "recorded" });
  });

  it("does not estimate a sale on 31 Jul 2025", () => {
    const result = indonesianFinalTax({
      ...empty,
      year: 2025,
      goldDisposals: [sale("2025-07-31", "20000000")],
    });
    expect(result.goldDisposals).toEqual([]);
    expect(result.totalGoldTax).toBe("0.00");
    expect(result.estimatedTax).toBe("0.00");
  });

  it("does not add the withholding to the 0.1% share tax", () => {
    const result = indonesianFinalTax({
      year: 2025,
      disposals: [{ symbol: "BBCA", when: "2025-06-01", proceeds: "1000000" }],
      income: [],
      byYear: [{ year: 2025, proceeds: "1000000", realized: "0", salesTax: "1000" }],
      goldDisposals: [sale("2025-08-01", "20000000")],
    });
    expect(result.totalSalesTax).toBe("1000.00");
    expect(result.estimatedTax).toBe("1000.00");
    expect(result.totalGoldTax).toBe("50000.00");
    expect(result.byYear[0]).toMatchObject({ tax: "1000.00" });
  });
});

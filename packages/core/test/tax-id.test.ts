import { describe, it, expect } from "vitest";
import {
  idExpectedPayments,
  idSelfPayDueDate,
  indonesianFinalTax,
  mergeIndonesianFinalTax,
  classifyIdIncome,
  idIncomeTaxRate,
  idIncomeWithheldAtSource,
  ID_SALES_TAX_RATE,
  ID_DOMESTIC_DIVIDEND_TAX_RATE,
  ID_BOND_INTEREST_TAX_RATE,
  ID_DEPOSIT_INTEREST_TAX_RATE,
  ID_FUND_DISTRIBUTION_TAX_RATE,
  ID_DEPOSIT_EXEMPT_BALANCE_IDR,
  ID_BOND_RATE_TABLE,
  idRateOn,
  isIndonesianInstrument,
} from "../src/tax-id.js";
import { row, empty } from "./tax-id-helpers.js";

describe("Indonesian final-tax rates", () => {
  it("has one rate per income type", () => {
    expect(ID_SALES_TAX_RATE).toBe("0.001");
    expect(ID_DOMESTIC_DIVIDEND_TAX_RATE).toBe("0.10");
    expect(ID_BOND_INTEREST_TAX_RATE).toBe("0.10");
    expect(ID_DEPOSIT_INTEREST_TAX_RATE).toBe("0.20");
    expect(ID_FUND_DISTRIBUTION_TAX_RATE).toBe("0");
    expect(ID_DEPOSIT_EXEMPT_BALANCE_IDR).toBe("7500000");
    expect(idIncomeTaxRate("domestic_dividend")).toBe("0.10");
    expect(idIncomeTaxRate("bond_interest")).toBe("0.10");
    expect(idIncomeTaxRate("bond_discount")).toBe("0.10");
    expect(idIncomeTaxRate("deposit_interest")).toBe("0.20");
    expect(idIncomeTaxRate("fund_distribution")).toBe("0");
    expect(idIncomeTaxRate("foreign")).toBeNull();
  });

  it("picks the latest bond rate whose start is on or before the sale date", () => {
    expect(idRateOn(ID_BOND_RATE_TABLE, "2021-08-29")).toBe("0.15");
    expect(idRateOn(ID_BOND_RATE_TABLE, "2021-08-30")).toBe("0.10");
    expect(idRateOn(ID_BOND_RATE_TABLE, "2026-01-01")).toBe("0.10");
  });

  it("marks bond interest, bond discount and deposit interest as withheld at source", () => {
    expect(idIncomeWithheldAtSource("bond_interest")).toBe(true);
    expect(idIncomeWithheldAtSource("bond_discount")).toBe(true);
    expect(idIncomeWithheldAtSource("deposit_interest")).toBe(true);
    expect(idIncomeWithheldAtSource("domestic_dividend")).toBe(false);
    expect(idIncomeWithheldAtSource("fund_distribution")).toBe(false);
    expect(idIncomeWithheldAtSource("foreign")).toBe(false);
  });
});

describe("classifyIdIncome", () => {
  const idx = (assetClass: string, isin: string | null = null) => ({
    market: "IDX",
    assetClass,
    isin,
  });

  it("an IDX stock's dividend is a domestic dividend", () => {
    expect(classifyIdIncome({ type: "dividend", currency: "IDR", instrument: idx("equity") })).toBe(
      "domestic_dividend",
    );
  });

  it("a coupon or interest on an Indonesian bond is bond interest", () => {
    expect(classifyIdIncome({ type: "coupon", currency: "IDR", instrument: idx("bond") })).toBe(
      "bond_interest",
    );
    expect(classifyIdIncome({ type: "interest", currency: "IDR", instrument: idx("bond") })).toBe(
      "bond_interest",
    );
  });

  it("IDR cash interest (no instrument) is bank interest", () => {
    expect(classifyIdIncome({ type: "interest", currency: "IDR", instrument: null })).toBe(
      "deposit_interest",
    );
    expect(classifyIdIncome({ type: "interest", currency: "idr" })).toBe("deposit_interest");
  });

  it("cash interest in another currency is foreign", () => {
    expect(classifyIdIncome({ type: "interest", currency: "EUR", instrument: null })).toBe(
      "foreign",
    );
    expect(classifyIdIncome({ type: "interest", currency: "USD" })).toBe("foreign");
  });

  it("a reksa dana or IDX ETF distribution is a fund distribution", () => {
    expect(
      classifyIdIncome({ type: "dividend", currency: "IDR", instrument: idx("mutual_fund") }),
    ).toBe("fund_distribution");
    expect(classifyIdIncome({ type: "dividend", currency: "IDR", instrument: idx("etf") })).toBe(
      "fund_distribution",
    );
  });

  it("decides domestic by the instrument, not the transaction currency", () => {
    // A US stock paying in IDR is still foreign; an IDX stock paying in USD is domestic.
    expect(
      classifyIdIncome({
        type: "dividend",
        currency: "IDR",
        instrument: { market: "US", assetClass: "equity" },
      }),
    ).toBe("foreign");
    expect(classifyIdIncome({ type: "dividend", currency: "USD", instrument: idx("equity") })).toBe(
      "domestic_dividend",
    );
    // An IDR coupon on a bond that isn't Indonesian (neither IDX nor an ID ISIN).
    expect(
      classifyIdIncome({
        type: "coupon",
        currency: "IDR",
        instrument: { market: "XETRA", assetClass: "bond", isin: "XS0000000001" },
      }),
    ).toBe("foreign");
  });

  it("an Indonesian ISIN marks the instrument domestic outside the IDX market", () => {
    expect(
      classifyIdIncome({
        type: "coupon",
        currency: "IDR",
        instrument: { market: "OTC", assetClass: "bond", isin: "IDA000123456" },
      }),
    ).toBe("bond_interest");
    expect(
      classifyIdIncome({
        type: "dividend",
        currency: "IDR",
        instrument: { market: "US", assetClass: "equity", isin: "US0378331005" },
      }),
    ).toBe("foreign");
  });

  it("treats SBN, KSEI, IBPA and PHEI as Indonesian for income, not as a share venue", () => {
    for (const market of ["SBN", "KSEI", "IBPA", "PHEI", "sbn"]) {
      expect(isIndonesianInstrument({ market, isin: null })).toBe(true);
      expect(
        classifyIdIncome({
          type: "coupon",
          currency: "IDR",
          instrument: { market, assetClass: "bond", isin: null },
        }),
      ).toBe("bond_interest");
    }
    expect(isIndonesianInstrument({ market: "XETRA", isin: "DE000BASF111" })).toBe(false);
  });

  it("an instrument-less IDR dividend or coupon keeps its type's category", () => {
    expect(classifyIdIncome({ type: "dividend", currency: "IDR" })).toBe("domestic_dividend");
    expect(classifyIdIncome({ type: "coupon", currency: "IDR" })).toBe("bond_interest");
  });

  describe("cash interest by the portfolio's country", () => {
    it("is bank interest in any currency when the portfolio is in Indonesia", () => {
      // A USD deposit at an Indonesian bank: 20% final like an IDR one (PMK 212/2018).
      expect(
        classifyIdIncome({
          type: "interest",
          currency: "USD",
          instrument: null,
          portfolioCountry: "ID",
        }),
      ).toBe("deposit_interest");
      expect(classifyIdIncome({ type: "interest", currency: "IDR", portfolioCountry: "ID" })).toBe(
        "deposit_interest",
      );
      expect(classifyIdIncome({ type: "interest", currency: "EUR", portfolioCountry: "id" })).toBe(
        "deposit_interest",
      );
    });

    it("is foreign in any currency when the portfolio is in another country", () => {
      // IDR held at a German bank is still foreign-source interest.
      expect(
        classifyIdIncome({
          type: "interest",
          currency: "IDR",
          instrument: null,
          portfolioCountry: "DE",
        }),
      ).toBe("foreign");
      expect(classifyIdIncome({ type: "interest", currency: "USD", portfolioCountry: "SG" })).toBe(
        "foreign",
      );
    });

    it("falls back to the currency when the country is unset", () => {
      for (const portfolioCountry of [null, undefined, ""]) {
        expect(classifyIdIncome({ type: "interest", currency: "IDR", portfolioCountry })).toBe(
          "deposit_interest",
        );
        expect(classifyIdIncome({ type: "interest", currency: "USD", portfolioCountry })).toBe(
          "foreign",
        );
      }
    });

    it("does not change how an instrument's income is classified", () => {
      // An IDX stock held through a German depot is still an Indonesian dividend...
      expect(
        classifyIdIncome({
          type: "dividend",
          currency: "IDR",
          instrument: idx("equity"),
          portfolioCountry: "DE",
        }),
      ).toBe("domestic_dividend");
      // ...and a US stock held at an Indonesian broker is still foreign.
      expect(
        classifyIdIncome({
          type: "dividend",
          currency: "USD",
          instrument: { market: "US", assetClass: "equity", isin: "US0378331005" },
          portfolioCountry: "ID",
        }),
      ).toBe("foreign");
    });
  });
});

describe("indonesianFinalTax", () => {
  it("returns all zeros for an empty input", () => {
    const result = indonesianFinalTax(empty);
    expect(result.disposals).toEqual([]);
    expect(result.totalProceeds).toBe("0.00");
    expect(result.totalSalesTax).toBe("0.00");
    expect(result.income).toEqual([]);
    expect(result.incomeByCategory).toEqual([]);
    expect(result.totalIncomeGross).toBe("0.00");
    expect(result.totalIncomeTax).toBe("0.00");
    expect(result.totalIncomeNet).toBe("0.00");
    expect(result.foreignIncomeGross).toBe("0.00");
    expect(result.foreignTaxWithheld).toBe("0.00");
    expect(result.estimatedTax).toBe("0.00");
    expect(result.taxWithheldAtSource).toBe("0.00");
    expect(result.taxToSelfPay).toBe("0.00");
    expect(result.byYear).toEqual([]);
  });

  it("computes 0.1% sales tax per disposal and totals, withheld at source", () => {
    const result = indonesianFinalTax({
      ...empty,
      disposals: [
        { symbol: "BBNI", when: "2026-05-18", proceeds: "1640000" },
        { symbol: "ARTO", when: "2026-05-02", proceeds: "2490000" },
        { symbol: "TLKM", when: "2026-06-24", proceeds: "602000" },
      ],
    });

    expect(result.disposals).toEqual([
      { symbol: "BBNI", when: "2026-05-18", proceeds: "1640000", tax: "1640.00" },
      { symbol: "ARTO", when: "2026-05-02", proceeds: "2490000", tax: "2490.00" },
      { symbol: "TLKM", when: "2026-06-24", proceeds: "602000", tax: "602.00" },
    ]);
    expect(result.totalProceeds).toBe("4732000.00");
    expect(result.totalSalesTax).toBe("4732.00");
    expect(result.estimatedTax).toBe("4732.00");
    expect(result.taxWithheldAtSource).toBe("4732.00");
    expect(result.taxToSelfPay).toBe("0.00");
  });

  it("uses a decided sales tax instead of proceeds × 0.1%, including in byYear", () => {
    const result = indonesianFinalTax({
      ...empty,
      disposals: [
        { symbol: "BBNI", when: "2026-05-18", proceeds: "1500", tax: "5", taxBasis: "recorded" },
      ],
      byYear: [{ year: 2026, proceeds: "1500", salesTax: "5", realized: "100" }],
    });
    expect(result.disposals).toEqual([
      {
        symbol: "BBNI",
        when: "2026-05-18",
        proceeds: "1500",
        tax: "5.00",
        taxBasis: "recorded",
      },
    ]);
    expect(result.totalSalesTax).toBe("5.00");
    expect(result.estimatedTax).toBe("5.00");
    expect(result.taxWithheldAtSource).toBe("5.00");
    expect(result.byYear).toEqual([
      expect.objectContaining({ year: 2026, tax: "5.00", realized: "100.00" }),
    ]);
  });

  it("domestic dividend: 10% of gross, self-paid, a recorded tax ignored", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [
        row({ symbol: "BBCA", category: "domestic_dividend", gross: "420000" }),
        // Nothing is withheld for a resident individual: a recorded figure is not
        // Indonesian tax, so the 10% still applies to the gross.
        row({
          symbol: "TLKM",
          category: "domestic_dividend",
          gross: "168000",
          recordedTax: "5000",
        }),
      ],
    });
    expect(result.income).toEqual([
      expect.objectContaining({
        symbol: "BBCA",
        category: "domestic_dividend",
        rate: "0.10",
        gross: "420000.00",
        tax: "42000.00",
        net: "378000.00",
        withheldAtSource: false,
        taxBasis: "estimated",
        foreignTaxWithheld: null,
      }),
      expect.objectContaining({ symbol: "TLKM", tax: "16800.00" }),
    ]);
    expect(result.totalIncomeTax).toBe("58800.00");
    expect(result.taxToSelfPay).toBe("58800.00");
    expect(result.taxWithheldAtSource).toBe("0.00");
  });

  it("bond interest: 10% final withheld, a recorded withholding wins per transaction", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [
        row({ instrumentId: "ori", symbol: "ORI023", category: "bond_interest", gross: "312000" }),
        // A pre-September-2021 coupon withheld at the old 15%: the recorded figure is used.
        row({
          instrumentId: "ori",
          symbol: "ORI023",
          category: "bond_interest",
          gross: "100000",
          recordedTax: "15000",
        }),
      ],
    });
    expect(result.income).toEqual([
      expect.objectContaining({
        instrumentId: "ori",
        category: "bond_interest",
        rate: "0.10",
        gross: "412000.00",
        tax: "46200.00", // 31,200 (10%) + 15,000 recorded
        net: "365800.00",
        withheldAtSource: true,
        taxBasis: "mixed",
      }),
    ]);
    expect(result.taxWithheldAtSource).toBe("46200.00");
    expect(result.taxToSelfPay).toBe("0.00");
  });

  it("deposit interest: 20% final withheld, the recorded withholding preferred", () => {
    const estimated = indonesianFinalTax({
      ...empty,
      income: [row({ symbol: "interest", category: "deposit_interest", gross: "250000" })],
    });
    expect(estimated.income[0]).toMatchObject({
      rate: "0.20",
      tax: "50000.00",
      net: "200000.00",
      withheldAtSource: true,
      taxBasis: "estimated",
    });
    const recorded = indonesianFinalTax({
      ...empty,
      income: [
        row({
          symbol: "interest",
          category: "deposit_interest",
          gross: "250000",
          recordedTax: "40000",
        }),
      ],
    });
    expect(recorded.income[0]).toMatchObject({ tax: "40000.00", taxBasis: "recorded" });
    expect(recorded.taxWithheldAtSource).toBe("40000.00");
  });

  it("fund distribution: not a tax object, 0 tax and no tax basis", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [row({ symbol: "RDSAHAM", category: "fund_distribution", gross: "300000" })],
    });
    expect(result.income[0]).toMatchObject({
      rate: "0",
      gross: "300000.00",
      tax: "0.00",
      net: "300000.00",
      taxBasis: null,
    });
    expect(result.totalIncomeGross).toBe("300000.00");
    expect(result.estimatedTax).toBe("0.00");
  });

  it("foreign income: reported apart with its creditable withholding, never in the estimate", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [
        row({
          symbol: "AAPL",
          category: "foreign",
          gross: "1840000",
          recordedTax: "240000",
        }),
        row({ symbol: "interest", category: "foreign", gross: "170000" }),
        row({ symbol: "BBCA", category: "domestic_dividend", gross: "1000000" }),
      ],
    });
    expect(result.income.find((r) => r.symbol === "AAPL")).toEqual(
      expect.objectContaining({
        rate: null,
        tax: null,
        net: null,
        taxBasis: null,
        withheldAtSource: false,
        foreignTaxWithheld: "240000.00",
      }),
    );
    expect(result.foreignIncomeGross).toBe("2010000.00");
    expect(result.foreignTaxWithheld).toBe("240000.00");
    expect(result.totalIncomeGross).toBe("1000000.00");
    expect(result.estimatedTax).toBe("100000.00");
    expect(result.incomeByCategory).toEqual([
      {
        category: "domestic_dividend",
        rate: "0.10",
        gross: "1000000.00",
        exemptGross: "0.00",
        tax: "100000.00",
        withheldAtSource: false,
      },
      {
        category: "foreign",
        rate: null,
        gross: "2010000.00",
        exemptGross: "0.00",
        tax: null,
        withheldAtSource: false,
      },
    ]);
  });

  it("keeps cash income apart per currency and passes its source through", () => {
    // Both reported in IDR with the same label stem: only the cash source tells them apart.
    const result = indonesianFinalTax({
      ...empty,
      income: [
        row({
          symbol: "Cash interest",
          cashSource: { type: "interest", currency: "EUR" },
          category: "foreign",
          gross: "170000",
        }),
        row({
          symbol: "Cash interest",
          cashSource: { type: "interest", currency: "USD" },
          category: "foreign",
          gross: "16000",
        }),
        row({
          symbol: "Cash interest",
          cashSource: { type: "interest", currency: "EUR" },
          category: "foreign",
          gross: "30000",
        }),
      ],
    });
    expect(result.income).toHaveLength(2);
    expect(result.income.find((r) => r.cashSource?.currency === "EUR")).toMatchObject({
      cashSource: { type: "interest", currency: "EUR" },
      gross: "200000.00",
    });
    expect(result.income.find((r) => r.cashSource?.currency === "USD")?.gross).toBe("16000.00");
  });

  it("keeps cash income apart per paying portfolio, instrument rows merged, totals unchanged", () => {
    // Interest from two portfolios in one currency: two rows, one per portfolio. A dividend of
    // one instrument from both portfolios stays one row. Category and every total are the
    // same as with the portfolio left out (rows of whole cents, 20% and 10% exact here).
    const income = [
      row({
        symbol: "Cash interest · IDR",
        cashSource: { type: "interest", currency: "IDR", portfolioId: "p1" },
        category: "deposit_interest",
        gross: "100000",
      }),
      row({
        symbol: "Cash interest · IDR",
        cashSource: { type: "interest", currency: "IDR", portfolioId: "p2" },
        category: "deposit_interest",
        gross: "50000",
      }),
      row({
        symbol: "Cash interest · IDR",
        cashSource: { type: "interest", currency: "IDR", portfolioId: "p1" },
        category: "deposit_interest",
        gross: "20000",
      }),
      row({ instrumentId: "bbca", symbol: "BBCA", category: "domestic_dividend", gross: "300" }),
      row({ instrumentId: "bbca", symbol: "BBCA", category: "domestic_dividend", gross: "700" }),
    ];
    const split = indonesianFinalTax({ ...empty, income });
    const merged = indonesianFinalTax({
      ...empty,
      income: income.map((r) =>
        r.cashSource ? { ...r, cashSource: { type: r.cashSource.type, currency: "IDR" } } : r,
      ),
    });
    const cash = split.income.filter((r) => r.cashSource);
    expect(cash).toHaveLength(2);
    expect(cash.find((r) => r.cashSource?.portfolioId === "p1")).toMatchObject({
      category: "deposit_interest",
      gross: "120000.00",
      tax: "24000.00",
    });
    expect(cash.find((r) => r.cashSource?.portfolioId === "p2")).toMatchObject({
      category: "deposit_interest",
      gross: "50000.00",
      tax: "10000.00",
    });
    expect(split.income.filter((r) => r.instrumentId === "bbca")).toHaveLength(1);
    expect(merged.income.filter((r) => r.cashSource)).toHaveLength(1);
    for (const k of [
      "totalIncomeGross",
      "totalIncomeTax",
      "totalIncomeNet",
      "estimatedTax",
      "taxWithheldAtSource",
      "taxToSelfPay",
    ] as const) {
      expect(split[k], k).toBe(merged[k]);
    }
    expect(split.incomeByCategory).toEqual(merged.incomeByCategory);
  });

  it("leaves cashSource off instrument rows", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [row({ symbol: "BBCA", category: "domestic_dividend", gross: "100" })],
    });
    expect(result.income[0]).not.toHaveProperty("cashSource");
  });

  it("estimatedTax = sales tax + Indonesian income tax, split into withheld and self-paid", () => {
    const result = indonesianFinalTax({
      ...empty,
      disposals: [{ symbol: "BBNI", when: "2026-05-18", proceeds: "1000000" }],
      income: [
        row({ symbol: "BBCA", category: "domestic_dividend", gross: "500000" }),
        row({ symbol: "ORI", category: "bond_interest", gross: "200000" }),
        row({ symbol: "interest", category: "deposit_interest", gross: "100000" }),
        row({ symbol: "VOO", category: "foreign", gross: "999999" }),
      ],
    });
    // 1,000 sales + 50,000 dividend + 20,000 bond + 20,000 deposit.
    expect(result.estimatedTax).toBe("91000.00");
    expect(result.taxWithheldAtSource).toBe("41000.00");
    expect(result.taxToSelfPay).toBe("50000.00");
    expect(result.incomeByCategory.map((c) => c.category)).toEqual([
      "domestic_dividend",
      "bond_interest",
      "deposit_interest",
      "foreign",
    ]);
  });

  it("rounds fractional-rupiah tax to 2 decimal places without losing precision", () => {
    const result = indonesianFinalTax({
      ...empty,
      disposals: [{ symbol: "X", when: "2026-01-01", proceeds: "333.33" }],
      income: [row({ symbol: "Y", category: "domestic_dividend", gross: "10.005" })],
    });
    // 333.33 * 0.001 = 0.33333 -> 0.33
    expect(result.disposals[0]!.tax).toBe("0.33");
    // 10.005 * 0.10 = 1.0005 -> 1.00; net from the unrounded tax (9.0045) -> 9.00.
    expect(result.income[0]!.tax).toBe("1.00");
    expect(result.income[0]!.net).toBe("9.00");
  });

  it("builds a by-year rollup with each year's income at its category's rate, newest first", () => {
    const result = indonesianFinalTax({
      year: 2026,
      disposals: [],
      income: [
        row({ symbol: "BBCA", category: "domestic_dividend", gross: "1000000", year: 2024 }),
        row({ symbol: "interest", category: "deposit_interest", gross: "500000", year: 2025 }),
        row({ symbol: "AAPL", category: "foreign", gross: "700000", year: 2025 }),
        row({ symbol: "ORI", category: "bond_interest", gross: "300000", year: 2026 }),
      ],
      byYear: [
        { year: 2024, proceeds: "760000", realized: "760000" },
        { year: 2026, proceeds: "324000", realized: "324000" },
        { year: 2025, proceeds: "1940000", realized: "1940000" },
      ],
    });

    expect(result.byYear).toEqual([
      // 324 sales + 30,000 bond (10%).
      {
        year: 2026,
        realized: "324000.00",
        income: "300000.00",
        foreignIncome: "0.00",
        tax: "30324.00",
      },
      // 1,940 sales + 100,000 deposit (20%); foreign income not taxed here.
      {
        year: 2025,
        realized: "1940000.00",
        income: "500000.00",
        foreignIncome: "700000.00",
        tax: "101940.00",
      },
      // 760 sales + 100,000 dividend (10%).
      {
        year: 2024,
        realized: "760000.00",
        income: "1000000.00",
        foreignIncome: "0.00",
        tax: "100760.00",
      },
    ]);
    // The detail only carries the selected year.
    expect(result.income.map((r) => r.symbol)).toEqual(["ORI"]);
    expect(result.estimatedTax).toBe("30000.00");
  });

  it("adds a by-year row for a year that has income but no trades", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [row({ symbol: "interest", category: "deposit_interest", gross: "100", year: 2023 })],
    });
    expect(result.byYear).toEqual([
      { year: 2023, realized: "0.00", income: "100.00", foreignIncome: "0.00", tax: "20.00" },
    ]);
  });

  it("passes instrumentId through to disposal rows (for client-side row-key disambiguation)", () => {
    // indonesianFinalTax constructs IdDisposalTax by spreading the input row
    // (`{ ...r, tax }`), so instrumentId — used by the web tier to key rows that
    // share a displayed symbol (dual listings, the `instrumentId.slice(0, 8)`
    // fallback for unnamed instruments) — must survive. If a future refactor
    // replaces the spread with an explicit field list, this test catches the
    // silent break before it reaches production.
    const result = indonesianFinalTax({
      ...empty,
      disposals: [
        { instrumentId: "inst-A", symbol: "DUP", when: "2026-05-15", proceeds: "100" },
        { instrumentId: "inst-B", symbol: "DUP", when: "2026-05-15", proceeds: "200" },
      ],
    });
    expect(result.disposals[0]?.instrumentId).toBe("inst-A");
    expect(result.disposals[1]?.instrumentId).toBe("inst-B");
    expect(result.disposals[0]?.tax).toBe("0.10");
    expect(result.disposals[1]?.tax).toBe("0.20");
  });
});

describe("mergeIndonesianFinalTax", () => {
  it("concatenates rows and re-derives every total and by-year row", () => {
    const a = indonesianFinalTax({
      year: 2026,
      disposals: [{ symbol: "BBNI", when: "2026-05-18", proceeds: "1000000" }],
      income: [
        row({ symbol: "BBCA", category: "domestic_dividend", gross: "500000" }),
        row({ symbol: "AAPL", category: "foreign", gross: "160000", recordedTax: "24000" }),
      ],
      byYear: [{ year: 2026, proceeds: "1000000", realized: "100000" }],
    });
    const b = indonesianFinalTax({
      year: 2026,
      disposals: [],
      income: [
        row({ symbol: "interest", category: "deposit_interest", gross: "100000" }),
        row({ symbol: "ORI", category: "bond_interest", gross: "50000", year: 2025 }),
      ],
      byYear: [],
    });
    const m = mergeIndonesianFinalTax([a, b]);
    expect(m.disposals).toHaveLength(1);
    expect(m.income.map((r) => r.symbol)).toEqual(["BBCA", "AAPL", "interest"]);
    expect(m.totalProceeds).toBe("1000000.00");
    expect(m.totalSalesTax).toBe("1000.00");
    expect(m.totalIncomeGross).toBe("600000.00");
    expect(m.totalIncomeTax).toBe("70000.00");
    expect(m.foreignIncomeGross).toBe("160000.00");
    expect(m.foreignTaxWithheld).toBe("24000.00");
    expect(m.estimatedTax).toBe("71000.00");
    expect(m.taxWithheldAtSource).toBe("21000.00");
    expect(m.taxToSelfPay).toBe("50000.00");
    expect(m.incomeByCategory.map((c) => [c.category, c.tax])).toEqual([
      ["domestic_dividend", "50000.00"],
      ["deposit_interest", "20000.00"],
      ["foreign", null],
    ]);
    expect(m.byYear).toEqual([
      {
        year: 2026,
        realized: "100000.00",
        income: "600000.00",
        foreignIncome: "160000.00",
        tax: "71000.00",
      },
      { year: 2025, realized: "0.00", income: "50000.00", foreignIncome: "0.00", tax: "5000.00" },
    ]);
  });

  it("an empty list merges to zeros", () => {
    const m = mergeIndonesianFinalTax([]);
    expect(m.estimatedTax).toBe("0.00");
    expect(m.income).toEqual([]);
    expect(m.byYear).toEqual([]);
  });
});

describe("idExpectedPayments", () => {
  it("pools the same payment across depots into one row", () => {
    const row = {
      currency: "IDR",
      kind: "coupon" as const,
      instrumentId: "b",
      symbol: "SBR015T2",
      date: "2026-12-15",
      category: "bond_interest" as const,
    };
    const out = idExpectedPayments([
      { ...row, gross: "40000" },
      { ...row, gross: "20000" },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.gross).toBe("60000.00");
    expect(out[0]!.tax).toBe("6000.00");
  });

  it("applies each category's final rate, sorted by date; fund distributions are not taxed", () => {
    const base = { currency: "IDR", kind: "coupon" as const };
    const out = idExpectedPayments([
      {
        ...base,
        instrumentId: "f",
        symbol: "RDSN",
        date: "2026-12-20",
        category: "fund_distribution",
        gross: "100000",
      },
      {
        ...base,
        instrumentId: "b",
        symbol: "SBR015T2",
        date: "2026-12-15",
        category: "bond_interest",
        gross: "59167",
      },
      {
        ...base,
        instrumentId: "x",
        symbol: "FOR",
        date: "2026-12-16",
        category: "foreign",
        gross: "10",
      },
    ]);
    expect(out.map((r) => r.symbol)).toEqual(["SBR015T2", "FOR", "RDSN"]);
    expect(out[0]).toMatchObject({ tax: "5916.70", withheldAtSource: true, estimated: true });
    expect(out[1]).toMatchObject({ rate: null, tax: null });
    expect(out[2]).toMatchObject({ rate: "0", tax: "0.00", withheldAtSource: false });
  });
});

describe("self-paid tax per payment", () => {
  const pay = (id: string, symbol: string, paidOn: string, gross: string) =>
    row({
      instrumentId: symbol.toLowerCase(),
      symbol,
      category: "domestic_dividend",
      gross,
      transactionId: id,
      paidOn,
    });

  it("lists one row per payment, oldest first, due on the 15th of the next month", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [
        pay("t3", "BBRI", "2026-12-20", "300000"),
        pay("t1", "BBRI", "2026-10-08", "100000"),
        pay("t2", "TLKM", "2026-10-08", "200000"),
        // A payment of another year, a coupon (withheld) and a fund distribution (0%) are not listed.
        { ...pay("t0", "BBRI", "2025-10-08", "50000"), year: 2025 },
        row({
          symbol: "ORI",
          category: "bond_interest",
          gross: "500000",
          transactionId: "c1",
          paidOn: "2026-10-09",
        }),
        row({
          symbol: "RD",
          category: "fund_distribution",
          gross: "9000",
          transactionId: "f1",
          paidOn: "2026-10-09",
        }),
      ],
    });
    expect(result.selfPay.map((r) => [r.transactionId, r.paidOn, r.tax, r.dueDate])).toEqual([
      ["t1", "2026-10-08", "10000.00", "2026-11-15"],
      ["t2", "2026-10-08", "20000.00", "2026-11-15"],
      ["t3", "2026-12-20", "30000.00", "2027-01-15"],
    ]);
    expect(result.taxToSelfPay).toBe("60000.00");
  });

  it("leaves out a reinvested dividend and rows without an id or date", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [
        { ...pay("t1", "BBRI", "2026-10-08", "100000"), reinvested: true },
        row({ symbol: "TLKM", category: "domestic_dividend", gross: "200000" }),
      ],
    });
    expect(result.selfPay).toEqual([]);
    expect(result.taxToSelfPay).toBe("20000.00");
  });

  it("omits a payment whose tax rounds to 0.00 while the grouped total still counts it", () => {
    const result = indonesianFinalTax({
      ...empty,
      income: [pay("t1", "BBRI", "2026-10-08", "0.04"), pay("t2", "BBRI", "2026-10-09", "0.04")],
    });
    // 0.004 per payment rounds to 0.00 and is not listed; the grouped 0.008 rounds to 0.01.
    expect(result.selfPay).toEqual([]);
    expect(result.taxToSelfPay).toBe("0.01");
  });

  it("merges the parts' rows in date order", () => {
    const a = indonesianFinalTax({ ...empty, income: [pay("t2", "BBRI", "2026-11-02", "100000")] });
    const b = indonesianFinalTax({ ...empty, income: [pay("t1", "TLKM", "2026-10-02", "100000")] });
    expect(mergeIndonesianFinalTax([a, b]).selfPay.map((r) => r.transactionId)).toEqual([
      "t1",
      "t2",
    ]);
  });

  it("rolls December over to January of the next year", () => {
    expect(idSelfPayDueDate("2026-12-31")).toBe("2027-01-15");
    expect(idSelfPayDueDate("2026-01-31")).toBe("2026-02-15");
  });
});

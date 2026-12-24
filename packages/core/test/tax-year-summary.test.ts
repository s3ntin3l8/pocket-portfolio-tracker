import { describe, it, expect } from "vitest";
import {
  allowanceUsageYTD,
  deTaxYearSummary,
  incomeSourceCountry,
  walkDeYear,
} from "../src/tax.js";
import type { Trade, TradeLeg, TradeLog } from "../src/tax.js";

function log(overrides: Partial<TradeLog> = {}): TradeLog {
  return {
    displayCurrency: "EUR",
    method: "fifo",
    trades: [],
    totalRealized: "0",
    totalDividends: "0",
    totalReturn: "0",
    winRate: null,
    realizedByYear: [],
    dividendsByYear: [],
    bonusesByYear: [],
    ...overrides,
  };
}

function leg(sellDate: string, gain: string, extra: Partial<TradeLeg> = {}): TradeLeg {
  return {
    acqDate: "2025-01-01",
    sellDate,
    quantity: "1",
    cost: "0",
    proceeds: "0",
    gain,
    holdingDays: 10,
    longTerm: false,
    taxYear: Number(sellDate.slice(0, 4)),
    ...extra,
  };
}

function trade(instrumentId: string, legs: TradeLeg[], extra: Partial<Trade> = {}): Trade {
  return {
    instrumentId,
    currency: "EUR",
    status: "closed",
    entryDate: "2025-01-01",
    exitDate: "2025-12-01",
    holdingDays: 10,
    avgHoldingDays: 10,
    longTerm: false,
    quantity: "1",
    avgEntryPrice: "0",
    avgExitPrice: "0",
    invested: "0",
    realizedPnL: "0",
    unrealizedPnL: "0",
    dividends: "0",
    totalReturn: "0",
    totalReturnPct: null,
    annualizedPct: null,
    legs,
    ...extra,
  };
}

const base = {
  tfRates: { fund: "0.3" },
  assetClasses: { a: "equity", fund: "etf", gold: "gold" },
  allowanceAnnual: "100",
  year: 2025,
  income: [],
  withholding: [],
  foreign: [],
};

describe("walkDeYear", () => {
  it("nets a sale's FIFO legs into one result, and skips §23 assets and other years", () => {
    const w = walkDeYear(
      {
        tradeLog: log({
          trades: [
            // One sale, legs +250 / −150 → a gain of 100; a second sale on another day −40.
            trade("a", [
              leg("2025-03-10", "250"),
              leg("2025-03-10", "-150"),
              leg("2025-04-10", "-40"),
              leg("2024-04-10", "999"),
            ]),
            trade("gold", [leg("2025-03-10", "500")]),
          ],
        }),
        tfRates: {},
        assetClasses: base.assetClasses,
      },
      2025,
    );
    expect(w.stock.gross.gains.toString()).toBe("100");
    expect(w.stock.gross.losses.toString()).toBe("40");
    expect(w.general.gross.gains.toString()).toBe("0");
  });

  it("records the exempt part of a fund's loss and of its Vorabpauschale credit as negative", () => {
    const w = walkDeYear(
      {
        tradeLog: log({
          trades: [trade("fund", [leg("2025-05-01", "-100", { vorabCredit: "10" })])],
        }),
        tfRates: base.tfRates,
        assetClasses: base.assetClasses,
      },
      2025,
    );
    const e = w.exemptions.get("fund")!;
    expect(e.disposals.toString()).toBe("-30");
    expect(e.vorabpauschale.toString()).toBe("-3");
    expect(w.vorabCredited.toString()).toBe("7");
    expect(w.general.adjusted.losses.toString()).toBe("70");
  });
});

describe("allowanceUsageYTD with a walk", () => {
  it("refuses a walk of another year instead of netting the wrong pots", () => {
    const tradeLog = log();
    const input = { tradeLog, tfRates: {}, allowanceAnnual: "100", year: 2025 };
    expect(() => allowanceUsageYTD(input, walkDeYear(input, 2024))).toThrow(/a walk of 2024/);
    expect(allowanceUsageYTD(input, walkDeYear(input, 2025))).toEqual(allowanceUsageYTD(input));
  });
});

describe("deTaxYearSummary", () => {
  it("sums income by kind, Vorabpauschale booked vs estimated, and the exemptions", () => {
    const { summary, usage } = deTaxYearSummary({
      ...base,
      rateSettings: {},
      tradeLog: log({
        trades: [
          trade("fund", [], {
            status: "open",
            vorabByYear: [
              { year: 2025, amount: "20" },
              { year: 2025, amount: "10", estimated: true },
              { year: 2024, amount: "99" },
            ],
          }),
        ],
        dividendsByYear: [{ year: 2025, amount: "140", tax: "10" }],
        incomeByInstrumentYear: [{ instrumentId: "fund", year: 2025, amount: "50", tax: "0" }],
      }),
      income: [
        { kind: "distribution", gross: "50" },
        { kind: "interest", gross: "100" },
      ],
    });
    expect(summary.income).toEqual({
      dividends: "0.00",
      distributions: "50.00",
      interest: "100.00",
      coupons: "0.00",
      totalGross: "150.00",
      totalAfterPartialExemption: "135.00",
    });
    expect(summary.vorabpauschale).toEqual({
      booked: "20.00",
      estimated: "10.00",
      credited: "0.00",
      net: "30.00",
      netAfterPartialExemption: "21.00",
    });
    // 15 on the distribution + 9 on the Vorabpauschale.
    expect(summary.partialExemption.total).toBe("24.00");
    expect(summary.partialExemption.byInstrument).toEqual([
      {
        instrumentId: "fund",
        rate: "0.3",
        disposals: "0.00",
        income: "15.00",
        vorabpauschale: "9.00",
        total: "24.00",
      },
    ]);
    // 135 + 21 = 156, the same general pot allowanceUsageYTD nets.
    expect(summary.pots.general.net).toBe("156.00");
    expect(usage.generalPot.netGainLoss).toBe("156.00");
    expect(usage.vorabpauschaleEstimated).toBe(true);
  });

  it("buckets withheld tax per transaction, itemised or not, and compares German tax only", () => {
    const { summary } = deTaxYearSummary({
      ...base,
      rateSettings: {},
      tradeLog: log(),
      withholding: [
        {
          kapitalertragsteuer: "25",
          solidaritaetszuschlag: "1.37",
          kirchensteuer: "2",
          transactionId: "w1",
        },
        { quellensteuer: "15", transactionId: "w2" },
        { notItemised: "10", notItemisedForeign: true, transactionId: "w3" },
        { notItemised: "5", transactionId: "w4" },
        // A zero itemised amount lists the row under no kind.
        { kapitalertragsteuer: "0", transactionId: "w5" },
      ],
    });
    expect(summary.withheld).toEqual({
      kapitalertragsteuer: "25.00",
      solidaritaetszuschlag: "1.37",
      kirchensteuer: "2.00",
      quellensteuer: "15.00",
      notItemised: "15.00",
      total: "58.37",
      transactions: { itemised: 3, notItemised: 2 },
      // Each kind lists the rows with a non-zero amount of it; one itemised row under each of
      // its kinds.
      transactionIds: {
        kapitalertragsteuer: ["w1"],
        solidaritaetszuschlag: ["w1"],
        kirchensteuer: ["w1"],
        quellensteuer: ["w2"],
        notItemised: ["w3", "w4"],
      },
    });
    expect(summary.withheldVsEstimated).toEqual({
      germanTaxWithheld: "33.37",
      estimatedTax: "0.00",
      difference: "-33.37",
      includesNotItemised: true,
    });
  });

  it("caps the foreign credit for the year and shares it out by country, unknown last", () => {
    // Interest 140, allowance 100 → excess 40, KapESt 10: the cap on a 30 creditable total.
    const { summary, usage } = deTaxYearSummary({
      ...base,
      rateSettings: {},
      tradeLog: log({ dividendsByYear: [{ year: 2025, amount: "140", tax: "0" }] }),
      foreign: [
        { country: "US", withheld: "15", creditable: "15", transactionId: "f1" },
        { country: null, withheld: "5", creditable: "5", transactionId: "f2" },
        { country: "CH", withheld: "20", creditable: "10", transactionId: "f3" },
        { country: "US", withheld: "0", creditable: "0", transactionId: "f4" },
      ],
    });
    expect(usage.foreignTaxCredit).toBe("10.00");
    expect(summary.foreignTax).toMatchObject({
      withheld: "40.00",
      creditableBeforeCap: "30.00",
      credited: "10.00",
      notCreditable: "30.00",
    });
    expect(summary.foreignTax.byCountry.map((c) => [c.country, c.credited])).toEqual([
      ["CH", "3.33"],
      ["US", "5.00"],
      [null, "1.67"],
    ]);
    expect(summary.foreignTax.byCountry.map((c) => [c.country, c.transactionIds])).toEqual([
      ["CH", ["f3"]],
      // f4 withheld nothing: not listed.
      ["US", ["f1"]],
      [null, ["f2"]],
    ]);
    // Not derivable from the stored data, for any broker.
    expect(summary.foreignTax.bankCredited).toEqual({
      status: "unavailable",
      reason: "not_in_source_documents",
    });
    // KapESt 10 fully credited: no tax left, so nothing to split.
    expect(summary.estimatedTax).toMatchObject({
      total: "0.00",
      abgeltungsteuer: "0.00",
      solidaritaetszuschlag: "0.00",
      split: "statutory",
    });
  });

  it("gives every country nothing when nothing is creditable", () => {
    const { summary } = deTaxYearSummary({
      ...base,
      rateSettings: {},
      tradeLog: log(),
      foreign: [{ country: "US", withheld: "0", creditable: "0" }],
    });
    expect(summary.foreignTax.byCountry).toEqual([
      {
        country: "US",
        withheld: "0.00",
        creditableBeforeCap: "0.00",
        credited: "0.00",
        notCreditable: "0.00",
        transactionIds: [],
      },
    ]);
  });

  it("puts Soli on the KapESt the credit reduced: a partial credit", () => {
    // Excess 1,000: KapESt 250 − credit 100 = 150; Soli 5.5% × 150 = 8.25; total 158.25.
    const { summary, usage } = deTaxYearSummary({
      ...base,
      rateSettings: {},
      allowanceAnnual: "0",
      tradeLog: log({ dividendsByYear: [{ year: 2025, amount: "1000", tax: "0" }] }),
      foreign: [{ country: "US", withheld: "100", creditable: "100" }],
    });
    expect(usage.estimatedTax).toBe("158.25");
    expect(summary.estimatedTax).toMatchObject({
      total: "158.25",
      abgeltungsteuer: "150.00",
      solidaritaetszuschlag: "8.25",
      kirchensteuer: "0.00",
    });
  });

  it("rounds the credit to the cent before netting it, as /networth/tax does", () => {
    // A CH dividend capped at 25% of 49.38 = 12.345 creditable; excess 540.22.
    // /networth/tax nets "12.35": (135.055 − 12.35) × 1.055 = 129.453775 → 129.45.
    const { usage } = deTaxYearSummary({
      ...base,
      rateSettings: {},
      allowanceAnnual: "0",
      tradeLog: log({ dividendsByYear: [{ year: 2025, amount: "540.22", tax: "0" }] }),
      foreign: [{ country: "CH", withheld: "17.283", creditable: "12.345" }],
    });
    expect(usage.foreignTaxCredit).toBe("12.35");
    expect(usage.estimatedTax).toBe("129.45");
  });

  it("never gives a country a negative share of a tiny credit", () => {
    // Credited 0.03 of 1.00 creditable: CH 0.015, US 0.015, unknown 0 → 0.02 / 0.01 / 0.00
    // (largest remainder), never 0.02 / 0.02 / −0.01.
    const { summary } = deTaxYearSummary({
      ...base,
      rateSettings: {},
      allowanceAnnual: "0",
      // excess 0.12 → KapESt 0.03 caps the credit.
      tradeLog: log({ dividendsByYear: [{ year: 2025, amount: "0.12", tax: "0" }] }),
      foreign: [
        { country: "CH", withheld: "0.5", creditable: "0.5" },
        { country: "US", withheld: "0.5", creditable: "0.5" },
        { country: null, withheld: "1", creditable: "0" },
      ],
    });
    expect(summary.foreignTax.credited).toBe("0.03");
    const credited = summary.foreignTax.byCountry.map((c) => c.credited);
    expect(credited).toEqual(["0.02", "0.01", "0.00"]);
    expect(summary.foreignTax.byCountry[2]!.notCreditable).toBe("1.00");
  });

  it("never states a negative 'not credited' when the credit rounds up past the withheld amount", () => {
    // A converted withholding of 1.4766 is credited in full, rounded to the cent: 1.48. The
    // unrounded difference is −0.0034, which used to serialise as "-0.00" (shown as −€0.00).
    const { summary } = deTaxYearSummary({
      ...base,
      rateSettings: {},
      allowanceAnnual: "0",
      tradeLog: log({ dividendsByYear: [{ year: 2025, amount: "100", tax: "0" }] }),
      foreign: [{ country: "US", withheld: "1.4766", creditable: "1.4766" }],
    });
    expect(summary.foreignTax.credited).toBe("1.48");
    expect(summary.foreignTax.notCreditable).toBe("0.00");
    expect(summary.foreignTax.byCountry[0]).toMatchObject({
      withheld: "1.48",
      credited: "1.48",
      notCreditable: "0.00",
    });
  });

  it("splits church tax in proportion, and not a rate the holder entered", () => {
    const tradeLog = log({ dividendsByYear: [{ year: 2025, amount: "1100", tax: "0" }] });
    const church = deTaxYearSummary({
      ...base,
      tradeLog,
      taxRate: "0.279951",
      rateSettings: { churchTax: true },
    }).summary.estimatedTax;
    expect(church).toEqual({
      total: "279.95",
      abgeltungsteuer: "244.50",
      solidaritaetszuschlag: "13.44",
      kirchensteuer: "22.01",
      split: "church_tax",
      splitUnavailable: null,
    });
    const custom = deTaxYearSummary({
      ...base,
      tradeLog,
      taxRate: "0.3",
      rateSettings: { capitalGainsTaxRate: "0.3", churchTax: true },
    }).summary.estimatedTax;
    expect(custom).toMatchObject({ total: "300.00", split: null, splitUnavailable: "custom_rate" });
    expect(custom.abgeltungsteuer).toBeNull();
  });

  // excess 1,000, credit 100, e = 0.25 / 1.0225 = 0.2444988: KapESt 244.4988 - 100 = 144.4988;
  // total × 1.145 = 165.4511. Split: 144.50; church 144.50 × 0.09 = 13.005 → 13.01; Soli
  // 165.45 - 144.50 - 13.01 = 7.94.
  it("splits church tax on the KapESt left after the foreign credit", () => {
    const { estimatedTax, foreignTax } = deTaxYearSummary({
      ...base,
      tradeLog: log({ dividendsByYear: [{ year: 2025, amount: "1100", tax: "0" }] }),
      taxRate: "0.279951",
      rateSettings: { churchTax: true },
      foreign: [{ country: "US", withheld: "100", creditable: "100" }],
    }).summary;
    expect(foreignTax.credited).toBe("100.00");
    expect(estimatedTax).toEqual({
      total: "165.45",
      abgeltungsteuer: "144.50",
      solidaritaetszuschlag: "7.94",
      kirchensteuer: "13.01",
      split: "church_tax",
      splitUnavailable: null,
    });
  });

  // Taxable excess 100.23 − 100 = 0.23, total 0.23 × 0.279951 = 0.0644 → 0.06. Abgeltungsteuer
  // 0.23 × 0.244499 = 0.0562 → 0.06, which is the whole total; 9% of it would round to 0.01, so
  // church tax is capped at 0.00 and Soli is 0.00, not -0.01.
  it("never splits church tax into a negative Soli on a tiny total", () => {
    const { estimatedTax } = deTaxYearSummary({
      ...base,
      tradeLog: log({ dividendsByYear: [{ year: 2025, amount: "100.23", tax: "0" }] }),
      taxRate: "0.279951",
      rateSettings: { churchTax: true },
    }).summary;
    expect(estimatedTax).toEqual({
      total: "0.06",
      abgeltungsteuer: "0.06",
      solidaritaetszuschlag: "0.00",
      kirchensteuer: "0.00",
      split: "church_tax",
      splitUnavailable: null,
    });
  });
});

describe("incomeSourceCountry", () => {
  const inst = (isin: string | null, market = "NYSE") => ({ market, assetClass: "equity", isin });
  it("reads the ISIN's country, not a clearing-system prefix", () => {
    expect(
      incomeSourceCountry({ type: "dividend", currency: "EUR", instrument: inst("US0378331005") }),
    ).toBe("US");
    expect(
      incomeSourceCountry({ type: "coupon", currency: "EUR", instrument: inst("XS0000000001") }),
    ).toBeNull();
  });
  it("falls back to the Indonesian venues, else unknown", () => {
    expect(
      incomeSourceCountry({ type: "dividend", currency: "IDR", instrument: inst(null, "IDX") }),
    ).toBe("ID");
    expect(
      incomeSourceCountry({ type: "dividend", currency: "USD", instrument: inst(null) }),
    ).toBeNull();
  });
  it("decides cash interest by the portfolio's country, else as classifyIdIncome does", () => {
    expect(incomeSourceCountry({ type: "interest", currency: "EUR", portfolioCountry: "de" })).toBe(
      "DE",
    );
    expect(incomeSourceCountry({ type: "interest", currency: "IDR" })).toBe("ID");
    expect(incomeSourceCountry({ type: "interest", currency: "EUR" })).toBeNull();
  });
});

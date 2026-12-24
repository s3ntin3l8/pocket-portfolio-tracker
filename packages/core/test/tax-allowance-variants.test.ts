import { describe, it, expect } from "vitest";
import { allowanceUsageYTD } from "../src/tax.js";
import { makeTradeLog } from "./tax-helpers.js";

// ---------------------------------------------------------------------------
// allowanceUsageYTD — Vorabpauschale netting
// ---------------------------------------------------------------------------

/** A minimal closed trade with no gain/dividend activity, just Vorabpauschale fields —
 *  isolates the accrual/credit netting from the realized-gain path already covered above. */
function vorabTrade(overrides: {
  instrumentId: string;
  vorabByYear?: { year: number; amount: string }[];
  vorabCredit?: string;
  taxYear?: number;
}) {
  return {
    instrumentId: overrides.instrumentId,
    currency: "EUR",
    status: "closed" as const,
    entryDate: "2025-01-01",
    exitDate: "2026-06-01",
    holdingDays: 500,
    longTerm: true,
    quantity: "10",
    avgEntryPrice: "100",
    avgExitPrice: "100",
    invested: "1000",
    realizedPnL: "0",
    unrealizedPnL: "0",
    dividends: "0",
    totalReturn: "0",
    totalReturnPct: 0,
    annualizedPct: null,
    vorabByYear: overrides.vorabByYear,
    legs:
      overrides.vorabCredit !== undefined
        ? [
            {
              acqDate: "2025-01-01",
              sellDate: "2026-06-01",
              quantity: "10",
              cost: "1000",
              proceeds: "1000",
              gain: "0",
              holdingDays: 500,
              longTerm: true,
              taxYear: overrides.taxYear ?? 2026,
              vorabCredit: overrides.vorabCredit,
            },
          ]
        : [],
  };
}

describe("allowanceUsageYTD — Vorabpauschale netting", () => {
  it("adds the tf-adjusted accrual for the requested year to usedYtd", () => {
    const log = makeTradeLog({
      trades: [
        vorabTrade({ instrumentId: "etf-1", vorabByYear: [{ year: 2026, amount: "4.18" }] }),
      ],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: { "etf-1": "0.30" },
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
    });
    // 4.18 × (1 − 0.30) = 2.926 → 2.93
    expect(result.vorabpauschaleAccrued).toBe("2.93");
    expect(result.vorabpauschaleCredited).toBe("0.00");
    expect(result.usedYtd).toBe("2.93");
  });

  it("ignores accrual from a year other than the requested one", () => {
    const log = makeTradeLog({
      trades: [
        vorabTrade({ instrumentId: "etf-1", vorabByYear: [{ year: 2025, amount: "4.18" }] }),
      ],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: { "etf-1": "0.30" },
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
    });
    expect(result.vorabpauschaleAccrued).toBe("0.00");
    expect(result.usedYtd).toBe("0.00");
  });

  it("subtracts the tf-adjusted disposal credit from usedYtd", () => {
    const log = makeTradeLog({
      trades: [vorabTrade({ instrumentId: "etf-1", vorabCredit: "4.12", taxYear: 2026 })],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: { "etf-1": "0.30" },
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
    });
    // 4.12 × (1 − 0.30) = 2.884 → 2.88, subtracted.
    expect(result.vorabpauschaleCredited).toBe("2.88");
    expect(result.usedYtd).toBe("0.00"); // clamped — can't go negative
  });

  it("nets a same-year accrual against a same-year credit close to zero (near-cancellation, not exact)", () => {
    // Mirrors the real 2025-accrual/2026-disposal-credit scenario investigated live —
    // the plan explicitly flags this as coincidental, not a mechanism guarantee, so this
    // test asserts the mechanics (both sides applied, net near zero) rather than exactly 0.
    const log = makeTradeLog({
      trades: [
        {
          ...vorabTrade({
            instrumentId: "etf-1",
            vorabByYear: [{ year: 2026, amount: "4.18" }],
            vorabCredit: "4.12",
            taxYear: 2026,
          }),
        },
      ],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: { "etf-1": "0.30" },
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
    });
    expect(result.vorabpauschaleAccrued).toBe("2.93"); // 4.18 × 0.70
    expect(result.vorabpauschaleCredited).toBe("2.88"); // 4.12 × 0.70
    // usedYtd is derived from the unrounded raw values (4.18×0.7 − 4.12×0.7 = 0.042),
    // not the display-rounded accrued/credited strings above — small but non-zero.
    expect(result.usedYtd).toBe("0.04");
  });

  it("a credit larger than this year's accrual reduces usedYtd below what gains/income alone would give", () => {
    // Disposing a position whose Vorabpauschale accrued in a PRIOR year: this year has a
    // credit but no matching accrual, and it should still reduce usedYtd (not clamp at 0
    // before combining with other income).
    const log = makeTradeLog({
      dividendsByYear: [{ year: 2026, amount: "100", tax: "0" }],
      trades: [vorabTrade({ instrumentId: "etf-1", vorabCredit: "50", taxYear: 2026 })],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: { "etf-1": "0.30" }, // credit tf-adjusted: 50 × 0.70 = 35
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
    });
    // income 100 − credit 35 = 65.
    expect(result.usedYtd).toBe("65.00");
  });

  it("applies each instrument's own Teilfreistellung rate — no single blended rate", () => {
    const log = makeTradeLog({
      trades: [
        vorabTrade({ instrumentId: "etf-30", vorabByYear: [{ year: 2026, amount: "10" }] }),
        vorabTrade({ instrumentId: "bond-fund-0", vorabByYear: [{ year: 2026, amount: "10" }] }),
      ],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: { "etf-30": "0.30", "bond-fund-0": "0" },
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
    });
    // etf-30: 10 × 0.70 = 7.00; bond-fund-0: 10 × 1.00 = 10.00 → 17.00 total.
    expect(result.vorabpauschaleAccrued).toBe("17.00");
  });

  it("defaults vorabpauschaleAccrued/Credited to zero when the trade log carries no Vorabpauschale data", () => {
    const log = makeTradeLog();
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
    });
    expect(result.vorabpauschaleAccrued).toBe("0.00");
    expect(result.vorabpauschaleCredited).toBe("0.00");
  });
});

// ---------------------------------------------------------------------------
// allowanceUsageYTD — two-pot Verlustverrechnung (Workstream 3)
// ---------------------------------------------------------------------------

/** A single-leg closed trade with a given gain/loss, for one instrument/year. */
function gainTrade(instrumentId: string, gain: string, taxYear = 2026) {
  return {
    instrumentId,
    currency: "EUR",
    status: "closed" as const,
    entryDate: "2025-01-01",
    exitDate: `${taxYear}-06-01`,
    holdingDays: 500,
    longTerm: true,
    quantity: "10",
    avgEntryPrice: "100",
    avgExitPrice: "100",
    invested: "1000",
    realizedPnL: gain,
    unrealizedPnL: "0",
    dividends: "0",
    totalReturn: gain,
    totalReturnPct: 0,
    annualizedPct: null,
    legs: [
      {
        acqDate: "2025-01-01",
        sellDate: `${taxYear}-06-01`,
        quantity: "10",
        cost: "1000",
        proceeds: String(1000 + Number(gain)),
        gain,
        holdingDays: 500,
        longTerm: true,
        taxYear,
      },
    ],
  };
}

describe("allowanceUsageYTD — two-pot Verlustverrechnung", () => {
  it("a stock loss does NOT offset a general-pot (fund) gain — no cross-pot spill", () => {
    const log = makeTradeLog({
      trades: [gainTrade("stock-a", "-500"), gainTrade("fund-a", "300")],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "stock-a": "equity", "fund-a": "etf" },
    });
    expect(result.stockPot.netGainLoss).toBe("-500.00");
    expect(result.stockPot.used).toBe("0.00");
    expect(result.generalPot.netGainLoss).toBe("300.00");
    expect(result.generalPot.used).toBe("300.00");
    // Pre-two-pot this would have netted to 200 (loss offsetting the gain) — now it can't.
    expect(result.usedYtd).toBe("300.00");
  });

  it("a general-pot (fund) loss DOES offset a stock gain (one-way, §20 Abs. 6 EStG)", () => {
    const log = makeTradeLog({
      trades: [gainTrade("stock-a", "300"), gainTrade("fund-a", "-500")],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "stock-a": "equity", "fund-a": "etf" },
    });
    // 300 stock gain - 500 general loss -> fully absorbed; 200 general loss carries on.
    expect(result.stockPot.used).toBe("0.00");
    expect(result.generalPot.used).toBe("0.00");
    expect(result.usedYtd).toBe("0.00");
  });

  it("a stock loss DOES offset another stock gain — same-pot netting still works", () => {
    const log = makeTradeLog({
      trades: [gainTrade("stock-a", "300"), gainTrade("stock-b", "-100")],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "stock-a": "equity", "stock-b": "equity" },
    });
    expect(result.stockPot.netGainLoss).toBe("200.00");
    expect(result.stockPot.used).toBe("200.00");
    expect(result.usedYtd).toBe("200.00");
  });

  it("excludes gold and crypto trades from both pots entirely (§23 EStG regime)", () => {
    const log = makeTradeLog({
      trades: [
        gainTrade("gold-a", "5000"),
        gainTrade("crypto-a", "5000"),
        gainTrade("stock-a", "100"),
      ],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "gold-a": "gold", "crypto-a": "crypto", "stock-a": "equity" },
    });
    // Only the stock gain counts — gold/crypto's 10,000 combined gain is invisible here.
    expect(result.stockPot.netGainLoss).toBe("100.00");
    expect(result.usedYtd).toBe("100.00");
  });

  it("applies Teilfreistellung symmetrically to a general-pot loss, same as a gain", () => {
    const log = makeTradeLog({
      trades: [gainTrade("fund-a", "-1000")],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: { "fund-a": "0.30" },
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "fund-a": "etf" },
    });
    // -1000 × (1 − 0.30) = -700, not -1000 (TF reduces the loss's magnitude too).
    expect(result.generalPot.netGainLoss).toBe("-700.00");
  });

  it("an instrument absent from assetClasses defaults to the general pot", () => {
    const log = makeTradeLog({ trades: [gainTrade("unknown-a", "150")] });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      // assetClasses omitted entirely — matches today's pre-two-pot behavior.
    });
    expect(result.generalPot.used).toBe("150.00");
    expect(result.stockPot.used).toBe("0.00");
  });

  it("subtracts loss carry-forward RAW, without re-applying Teilfreistellung", () => {
    const log = makeTradeLog({
      trades: [gainTrade("fund-a", "1000")],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: { "fund-a": "0.30" },
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "fund-a": "etf" },
      lossCarryForward: { general: "400" },
    });
    // Gain tf-adjusted: 1000 × 0.70 = 700. Carry-forward subtracted RAW (not × 0.70 again):
    // 700 − 400 = 300.
    expect(result.generalPot.netGainLoss).toBe("700.00");
    expect(result.generalPot.carryForwardApplied).toBe("400.00");
    expect(result.generalPot.used).toBe("300.00");
    expect(result.usedYtd).toBe("300.00");
  });

  it("carry-forward is applied per-pot independently — a stock carry-forward doesn't touch the general pot", () => {
    const log = makeTradeLog({
      trades: [gainTrade("stock-a", "500"), gainTrade("fund-a", "500")],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "stock-a": "equity", "fund-a": "etf" },
      lossCarryForward: { stock: "500" },
    });
    expect(result.stockPot.used).toBe("0.00"); // 500 − 500 = 0
    expect(result.generalPot.used).toBe("500.00"); // untouched
    expect(result.usedYtd).toBe("500.00");
  });

  it("a carry-forward larger than the pot's gain floors at 0, never goes negative", () => {
    const log = makeTradeLog({ trades: [gainTrade("stock-a", "100")] });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "stock-a": "equity" },
      lossCarryForward: { stock: "5000" },
    });
    expect(result.stockPot.used).toBe("0.00");
  });

  it("folds forecast into the general pot's subtotal before ITS floor, not after the total clamp", () => {
    // A general pot that's net-negative before forecast (a Vorabpauschale credit exceeding
    // this year's accrual) would floor to 0 on its own — but forecast income should be
    // netted in BEFORE that floor, so a big enough forecast can still produce projected
    // usage, not just "0 + forecast" (which would double-count relative to the floor).
    const log = makeTradeLog({
      trades: [
        {
          ...vorabTrade({ instrumentId: "fund-a", vorabCredit: "50", taxYear: 2026 }),
        },
      ],
    });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "fund-a": "etf" },
      forecastIncomeRestOfYear: "30",
    });
    // generalSubtotalNoForecast = -50 (credit only, no accrual) → floors to 0 → usedYtd 0.
    expect(result.usedYtd).toBe("0.00");
    // generalSubtotalWithForecast = -50 + 30 = -20 → STILL floors to 0 (not -20 + 0).
    expect(result.projectedUsedFullYear).toBe("0.00");
  });

  it("reports taxableExcess as the amount by which pot usage exceeds the allowance", () => {
    const log = makeTradeLog({ trades: [gainTrade("stock-a", "1500")] });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "stock-a": "equity" },
    });
    expect(result.usedYtd).toBe("1000.00"); // clamped
    expect(result.taxableExcess).toBe("500.00"); // 1500 − 1000
  });

  it("taxableExcess is zero when total usage is within the allowance", () => {
    const log = makeTradeLog({ trades: [gainTrade("stock-a", "100")] });
    const result = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2026,
      assetClasses: { "stock-a": "equity" },
    });
    expect(result.taxableExcess).toBe("0.00");
  });
});

describe("allowanceUsageYTD — foreign tax credit", () => {
  function usage(credit: string, rate = "0.25", allowance = "0", income = "100") {
    return allowanceUsageYTD({
      tradeLog: makeTradeLog({
        dividendsByYear: [{ year: 2025, amount: income, tax: "0" }],
      }),
      tfRates: {},
      taxRate: rate,
      allowanceAnnual: allowance,
      year: 2025,
      foreignTaxCredit: credit,
    });
  }

  it("subtracts the credit from a holder-specific rate and floors at zero", () => {
    const u = usage("10");
    expect(u.taxableExcess).toBe("100.00");
    expect(u.foreignTaxCredit).toBe("10.00");
    expect(u.estimatedTax).toBe("15.00");
    const wiped = usage("40");
    expect(wiped.foreignTaxCredit).toBe("25.00");
    expect(wiped.estimatedTax).toBe("0.00");
  });

  it("applies a statutory credit to the 25% and recomputes the 5.5% Soli", () => {
    const u = usage("10", "0.26375");
    expect(u.foreignTaxCredit).toBe("10.00");
    expect(u.estimatedTax).toBe("15.83");
    expect(usage("0", "0.26375").estimatedTax).toBe("26.38");
  });

  it("caps the credit at the German tax for the year", () => {
    const u = usage("10", "0.25", "80", "100");
    expect(u.taxableExcess).toBe("20.00");
    expect(u.foreignTaxCredit).toBe("5.00");
    expect(u.estimatedTax).toBe("0.00");
  });

  // Church tax, k = 9%: e = 0.25 / 1.0225 = 0.2444988, rate e × 1.145 = 0.279951.
  // Excess 1,000: KapESt 244.4988.
  function church(
    credit: string,
    rateSettings: { churchTax: boolean; capitalGainsTaxRate?: string } = { churchTax: true },
    rate = "0.279951",
  ) {
    return allowanceUsageYTD({
      tradeLog: makeTradeLog({ dividendsByYear: [{ year: 2025, amount: "1000", tax: "0" }] }),
      tfRates: {},
      taxRate: rate,
      rateSettings,
      allowanceAnnual: "0",
      year: 2025,
      foreignTaxCredit: credit,
    });
  }

  it("reduces the KapESt before Soli and church tax for a church-tax holder", () => {
    // (244.4988 - 100) × 1.145 = 165.4511
    const u = church("100");
    expect(u.taxableExcess).toBe("1000.00");
    expect(u.foreignTaxCredit).toBe("100.00");
    expect(u.estimatedTax).toBe("165.45");
  });

  it("credits at most the church-tax holder's KapESt", () => {
    const u = church("500");
    expect(u.foreignTaxCredit).toBe("244.50");
    expect(u.estimatedTax).toBe("0.00");
  });

  it("leaves an explicit rate and the statutory rate as they were", () => {
    const explicit = church("100", { churchTax: true, capitalGainsTaxRate: "0.3" }, "0.3");
    expect(explicit.estimatedTax).toBe("200.00"); // 300 - 100
    const statutory = church("100", { churchTax: false }, "0.26375");
    expect(statutory.estimatedTax).toBe("158.25"); // (250 - 100) × 1.055
  });
});

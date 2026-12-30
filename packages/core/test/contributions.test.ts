import { describe, it, expect, vi } from "vitest";
import {
  boundaryFlowPoints,
  contributionStats,
  mergeContributionStats,
  transferFlowPoints,
  type CoreTransaction,
  type CorporateAction,
} from "../src/index.js";

function tx(p: Partial<CoreTransaction>): CoreTransaction {
  return {
    instrumentId: "inst-etf",
    type: "savings_plan",
    quantity: "0",
    price: "0",
    fees: "0",
    currency: "EUR",
    executedAt: new Date("2026-01-15"),
    ...p,
  };
}

describe("contributionStats — cash INSIDE the boundary", () => {
  it("counts net external cash (deposits − withdrawals), ignoring buys", () => {
    const txns: CoreTransaction[] = [
      // Jan: a deposit funds the account; the buy that month is an internal reallocation.
      tx({ type: "deposit", price: "500", executedAt: new Date("2026-01-05") }),
      tx({ type: "buy", quantity: "4", price: "100", executedAt: new Date("2026-01-15") }),
      // Feb: another deposit.
      tx({ type: "deposit", price: "300", executedAt: new Date("2026-02-05") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "inside" });
    expect(s.totalContributed).toBe("800");
    expect(s.netContributed).toBe("800");
    expect(s.monthsActive).toBe(2);
    expect(s.series[0]).toEqual({ month: "2026-01", contributed: "500" });
    expect(s.series[1]).toEqual({ month: "2026-02", contributed: "300" });
  });

  it("nets a withdrawal within its month", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "deposit", price: "500", executedAt: new Date("2026-01-05") }),
      tx({ type: "withdrawal", price: "200", executedAt: new Date("2026-01-20") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "inside" });
    expect(s.totalContributed).toBe("500");
    expect(s.totalWithdrawn).toBe("200");
    expect(s.netContributed).toBe("300");
    expect(s.series[0].contributed).toBe("300");
  });

  it("lump-then-DCA counts the lump once, not the savings-plan buys it funds", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "deposit", price: "1200", executedAt: new Date("2026-01-05") }),
      tx({ type: "savings_plan", quantity: "1", price: "100", executedAt: new Date("2026-02-15") }),
      tx({ type: "savings_plan", quantity: "1", price: "100", executedAt: new Date("2026-03-15") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "inside" });
    // Only the €1200 entered the boundary; the Feb/Mar buys are internal — no double-count.
    expect(s.netContributed).toBe("1200");
    expect(s.monthsActive).toBe(1);
  });

  it("inside is the default boundary", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "deposit", price: "100", executedAt: new Date("2026-01-05") }),
      tx({ type: "buy", quantity: "1", price: "100", executedAt: new Date("2026-01-15") }),
    ];
    expect(contributionStats({ txns, displayCurrency: "EUR" }).netContributed).toBe("100");
  });
});

describe("contributionStats — cash OUTSIDE the boundary", () => {
  it("counts net invested capital (buys + savings_plan), ignoring deposits", () => {
    const txns: CoreTransaction[] = [
      // A deposit that "inside" would count — ignored here.
      tx({ type: "deposit", price: "9999", executedAt: new Date("2026-01-05") }),
      tx({
        type: "buy",
        quantity: "5",
        price: "100",
        fees: "1",
        executedAt: new Date("2026-01-15"),
      }),
      tx({ type: "savings_plan", quantity: "2", price: "100", executedAt: new Date("2026-02-15") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    expect(s.totalContributed).toBe("701"); // 501 + 200; deposit ignored
    expect(s.series[0]).toEqual({ month: "2026-01", contributed: "501" });
    expect(s.series[1]).toEqual({ month: "2026-02", contributed: "200" });
  });

  it("invest-only snapshot (buys, no deposits) counts the buys", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "buy", quantity: "5", price: "100", executedAt: new Date("2026-01-15") }),
      tx({ type: "buy", quantity: "2", price: "100", executedAt: new Date("2026-02-15") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    expect(s.netContributed).toBe("700");
    expect(s.monthsActive).toBe(2);
  });

  it("excludes saveback reinvestment but keeps round-ups", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "buy", quantity: "5", price: "100", executedAt: new Date("2026-01-10") }),
      // Broker-credited reinvestment — not the user's money, excluded.
      tx({
        type: "savings_plan",
        quantity: "1",
        price: "50",
        kind: "saveback",
        executedAt: new Date("2026-01-12"),
      }),
      // Round-up is the user's own spare change — kept.
      tx({
        type: "buy",
        quantity: "1",
        price: "30",
        kind: "roundup",
        executedAt: new Date("2026-01-14"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    expect(s.netContributed).toBe("530"); // 500 + 30; the 50 saveback excluded
  });

  it("excludes a dividend-reinvestment buy (funded by the dividend, not external capital)", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "buy", quantity: "5", price: "100", executedAt: new Date("2026-01-10") }),
      // Dividend reinvestment booked as a buy — return reinvested, not a contribution.
      tx({
        type: "buy",
        quantity: "1.01327",
        price: "53.79",
        kind: "reinvestment",
        executedAt: new Date("2026-05-02"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    expect(s.netContributed).toBe("500"); // only the real buy; the reinvestment excluded
  });

  it("excludes a crypto 1%-bonus buy (reward-funded, not external capital)", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "buy", quantity: "5", price: "100", executedAt: new Date("2026-01-10") }),
      tx({
        type: "buy",
        quantity: "0.0002",
        price: "100550",
        kind: "crypto_bonus",
        executedAt: new Date("2026-01-11"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    expect(s.netContributed).toBe("500"); // crypto bonus excluded
  });

  it("subtracts sells at running average cost", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2026-01-15") }),
      tx({ type: "sell", quantity: "4", price: "150", executedAt: new Date("2026-02-15") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    // avg cost 100 → cost-of-sold 400 (NOT the 600 proceeds, which would leak the gain).
    expect(s.totalContributed).toBe("1000");
    expect(s.totalWithdrawn).toBe("400");
    expect(s.netContributed).toBe("600");
  });

  it("counts a tagged transfer-in at its carried cost, not a bonus share", () => {
    const txns: CoreTransaction[] = [
      // Inbound securities transfer with a carried basis → contributed capital.
      tx({
        type: "bonus",
        quantity: "5",
        price: "100",
        kind: "transfer_in",
        executedAt: new Date("2026-01-15"),
      }),
      // Free bonus / corporate-action shares (no cost) → not a contribution.
      tx({ type: "bonus", quantity: "5", price: "0", executedAt: new Date("2026-02-15") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    expect(s.netContributed).toBe("500");
    expect(s.monthsActive).toBe(1);
  });

  it("never counts received income as a contribution", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "dividend", quantity: "0", price: "40", executedAt: new Date("2026-01-15") }),
      tx({
        type: "interest",
        instrumentId: null,
        quantity: "0",
        price: "10",
        executedAt: new Date("2026-01-20"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    expect(s.netContributed).toBe("0");
    expect(s.monthsActive).toBe(0);
  });

  it("excludes bonus_cash from contributions (broker cash bonus is return, not capital)", () => {
    const txns: CoreTransaction[] = [
      // A normal BUY that is the user's own money.
      tx({ type: "buy", quantity: "2", price: "100", executedAt: new Date("2026-01-15") }),
      // TR Kindergeld / promo bonus — income, never contributed capital.
      tx({
        type: "bonus_cash",
        instrumentId: null,
        quantity: "0",
        price: "22.86",
        kind: "bonus",
        executedAt: new Date("2026-01-20"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    // Only the buy counts; the bonus_cash is excluded regardless of boundary.
    expect(s.netContributed).toBe("200");
  });
});

describe("contributionStats — fund merger (sell+buy, kind:merger)", () => {
  const OLD = "inst-old";
  const NEW = "inst-new";

  it("is contribution-neutral in the outside boundary (no phantom inflow/outflow)", () => {
    const txns: CoreTransaction[] = [
      // External capital into the old fund: 10 @ 100 = 1000.
      tx({
        instrumentId: OLD,
        type: "buy",
        quantity: "10",
        price: "100",
        executedAt: new Date("2026-01-10"),
      }),
      // Taxable merger on 2026-02-01: sell old @ market 1200, buy new @ 1200 — both kind:"merger".
      tx({
        instrumentId: OLD,
        type: "sell",
        quantity: "10",
        price: "120",
        kind: "merger",
        executedAt: new Date("2026-02-01"),
      }),
      tx({
        instrumentId: NEW,
        type: "buy",
        quantity: "5",
        price: "240",
        kind: "merger",
        executedAt: new Date("2026-02-01"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    // Only the original 1000 counts; the merger legs cancel out.
    expect(s.netContributed).toBe("1000");
    expect(s.totalContributed).toBe("1000");
    expect(s.totalWithdrawn).toBe("0");
    expect(s.series).toEqual([{ month: "2026-01", contributed: "1000" }]);
  });

  const buyOld = tx({
    instrumentId: OLD,
    type: "buy",
    quantity: "10",
    price: "100",
    executedAt: new Date("2026-01-10"),
  });
  const leg = (instrumentId: string, type: "buy" | "sell", quantity: string, price: string) =>
    tx({
      instrumentId,
      type,
      quantity,
      price,
      kind: "merger",
      executedAt: new Date("2026-02-01"),
    });
  const sellNew = (quantity: string, instrumentId = NEW) =>
    tx({
      instrumentId,
      type: "sell",
      quantity,
      price: "300",
      executedAt: new Date("2026-03-01"),
    });
  const stats = (txns: CoreTransaction[], corporateActions?: CorporateAction[]) =>
    contributionStats({ txns, displayCurrency: "EUR", boundary: "outside", corporateActions });
  // Taxable: the old fund leaves at market 1200, the new one arrives at a stepped-up 1200.
  const taxable = [buyOld, leg(OLD, "sell", "10", "120"), leg(NEW, "buy", "5", "240")];
  const ca = (instrumentId: string, targetInstrumentId: string): CorporateAction => ({
    instrumentId,
    targetInstrumentId,
    type: "merger",
    ratio: "2",
    exDate: new Date("2026-02-01"),
  });

  it("withdraws the invested money, not the stepped-up basis, on a full exit", () => {
    const s = stats([...taxable, sellNew("5")]);
    expect(s.totalWithdrawn).toBe("1000");
    expect(s.netContributed).toBe("0");
  });

  it("withdraws the pro-rata share on a half sale", () => {
    const s = stats([...taxable, sellNew("2.5")]);
    expect(s.totalWithdrawn).toBe("500");
    expect(s.netContributed).toBe("500");
  });

  it("gives the same numbers for a neutral merger", () => {
    const s = stats([
      buyOld,
      leg(OLD, "sell", "10", "100"),
      leg(NEW, "buy", "5", "200"),
      sellNew("5"),
    ]);
    expect(s.totalWithdrawn).toBe("1000");
    expect(s.netContributed).toBe("0");
  });

  it("returns the same amounts from boundaryFlowPoints", () => {
    const points = boundaryFlowPoints([...taxable, sellNew("5")], "outside", "EUR", () => "1");
    expect(points.map((p) => p.amount)).toEqual([-1000, 1000]);
  });

  it("pairs the legs whatever their order at the shared instant", () => {
    const s = stats([buyOld, taxable[2]!, taxable[1]!, sellNew("5")]);
    expect(s.netContributed).toBe("0");
  });

  it("blends normal buys of the new fund before and after the merger into one average", () => {
    const buyNew = (date: string) =>
      tx({
        instrumentId: NEW,
        type: "buy",
        quantity: "5",
        price: "250",
        executedAt: new Date(date),
      });
    // Contributed: 1000 (merged) + 1250 + 1250 over 15 shares; selling all takes all of it.
    const s = stats([...taxable, buyNew("2026-01-15"), buyNew("2026-02-15"), sellNew("15")]);
    expect(s.totalContributed).toBe("3500");
    expect(s.netContributed).toBe("0");
  });

  it("carries only what the sell leg of a partial merger drew", () => {
    const s = stats([
      buyOld,
      leg(OLD, "sell", "4", "120"),
      leg(NEW, "buy", "2", "240"),
      sellNew("2"),
    ]);
    expect(s.totalWithdrawn).toBe("400");
    expect(s.netContributed).toBe("600");
  });

  it("does not cross-pair two mergers on the same instant", () => {
    const txns = [
      buyOld,
      tx({
        instrumentId: "old-2",
        type: "buy",
        quantity: "10",
        price: "50",
        executedAt: new Date("2026-01-10"),
      }),
      leg(NEW, "buy", "5", "240"),
      leg("new-2", "buy", "5", "200"),
      leg("old-2", "sell", "10", "100"),
      leg(OLD, "sell", "10", "120"),
      sellNew("5"),
    ];
    const cas = [ca(OLD, NEW), ca("old-2", "new-2")];
    expect(stats(txns, cas).totalWithdrawn).toBe("1000");
    expect(stats([...txns, sellNew("5", "new-2")], cas).totalWithdrawn).toBe("1500");
  });

  it("splits one old position over two new funds by the value each leg bought", () => {
    const s = stats(
      [
        buyOld,
        leg(OLD, "sell", "6", "120"),
        leg(OLD, "sell", "4", "120"),
        leg(NEW, "buy", "3", "240"),
        leg("new-2", "buy", "2", "240"),
        sellNew("3"),
      ],
      [ca(OLD, NEW), ca(OLD, "new-2")],
    );
    expect(s.totalWithdrawn).toBe("600");
  });

  it("keeps the leg's own cost when no sell leg matches", () => {
    const s = stats([leg(NEW, "buy", "5", "240"), sellNew("5")]);
    expect(s.totalWithdrawn).toBe("1200");
  });

  it("keeps the carried cost across a split of the new fund", () => {
    const split: CorporateAction = {
      instrumentId: NEW,
      type: "split",
      ratio: "2",
      exDate: new Date("2026-02-15"),
    };
    const s = stats([...taxable, sellNew("10")], [split]);
    expect(s.netContributed).toBe("0");
  });

  it("still transfers the merged-in fund out at its tax basis", () => {
    const s = stats([
      ...taxable,
      tx({
        instrumentId: NEW,
        type: "transfer_out",
        quantity: "5",
        price: "0",
        executedAt: new Date("2026-03-01"),
      }),
    ]);
    expect(s.totalWithdrawn).toBe("1200");
  });
});

describe("contributionStats — shared", () => {
  it("FX-converts amounts to the display currency before summing", () => {
    const txns: CoreTransaction[] = [
      tx({
        type: "buy",
        quantity: "2",
        price: "100",
        currency: "USD",
        executedAt: new Date("2026-01-15"),
      }),
    ];
    const fx = (from: string, to: string) => (from === "USD" && to === "EUR" ? "0.9" : "1");
    const s = contributionStats({ txns, displayCurrency: "EUR", fx, boundary: "outside" });
    expect(s.totalContributed).toBe("180"); // 200 USD * 0.9
  });

  it("returns zeroes when there are no contributions", () => {
    const s = contributionStats({ txns: [], displayCurrency: "EUR", boundary: "outside" });
    expect(s.totalContributed).toBe("0");
    expect(s.monthsActive).toBe(0);
    expect(s.monthlyAverage).toBe("0");
    expect(s.series).toEqual([]);
  });

  it("monthlyAverage uses elapsed months (first tx → now), diluting idle months", () => {
    // Two contributions in Jan and Feb; now is frozen at April → 4 elapsed months.
    const txns: CoreTransaction[] = [
      tx({ type: "deposit", price: "400", executedAt: new Date("2026-01-05") }),
      tx({ type: "deposit", price: "400", executedAt: new Date("2026-02-05") }),
    ];
    const s = contributionStats({
      txns,
      displayCurrency: "EUR",
      boundary: "inside",
      now: new Date("2026-04-30"),
    });
    // monthsElapsed: Jan(1)→Apr(4) = 4; monthlyAverage = 800 / 4 = 200
    expect(s.monthsElapsed).toBe(4);
    expect(s.monthsActive).toBe(2);
    expect(s.monthlyAverage).toBe("200");
  });
});

describe("contributionStats — day-resolution series (dailySeries)", () => {
  it("dates a mid-month deposit on its actual day while keeping the month rollup (inside)", () => {
    // The Leona/Kinderdepot case: a €100 deposit in August, a €509.59 deposit on Apr 14.
    const txns: CoreTransaction[] = [
      tx({ type: "deposit", price: "100", executedAt: new Date("2025-08-18T08:00:00Z") }),
      tx({ type: "deposit", price: "509.59", executedAt: new Date("2026-04-14T08:45:33Z") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "inside" });
    // Day series carries the exact transaction day — the fix that aligns the chart step.
    expect(s.dailySeries).toEqual([
      { date: "2025-08-18", contributed: "100" },
      { date: "2026-04-14", contributed: "509.59" },
    ]);
    // Monthly rollup is byte-identical to bucketing by month directly.
    expect(s.series).toEqual([
      { month: "2025-08", contributed: "100" },
      { month: "2026-04", contributed: "509.59" },
    ]);
  });

  it("dates an outside-boundary buy on its actual day", () => {
    const txns: CoreTransaction[] = [
      tx({
        type: "buy",
        quantity: "5",
        price: "100",
        fees: "1",
        executedAt: new Date("2026-04-14"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
    expect(s.dailySeries).toEqual([{ date: "2026-04-14", contributed: "501" }]);
    expect(s.series).toEqual([{ month: "2026-04", contributed: "501" }]);
  });

  it("aggregates multiple contributions on the same day into one entry", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "deposit", price: "100", executedAt: new Date("2026-04-14T09:00:00Z") }),
      tx({ type: "deposit", price: "200", executedAt: new Date("2026-04-14T15:00:00Z") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "inside" });
    expect(s.dailySeries).toEqual([{ date: "2026-04-14", contributed: "300" }]);
  });

  it("renders a mid-month withdrawal as a separate down-step day", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "deposit", price: "500", executedAt: new Date("2026-04-05") }),
      tx({ type: "withdrawal", price: "200", executedAt: new Date("2026-04-20") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "inside" });
    expect(s.dailySeries).toEqual([
      { date: "2026-04-05", contributed: "500" },
      { date: "2026-04-20", contributed: "-200" },
    ]);
    // Month nets to 300 — unchanged from coarse bucketing.
    expect(s.series).toEqual([{ month: "2026-04", contributed: "300" }]);
  });

  it("keeps monthsElapsed/firstKey anchored even when the first activity nets to zero", () => {
    // A dividend in January (income, never a contribution) is the earliest row; the first
    // real contribution is in March. monthsElapsed must still anchor on January.
    const txns: CoreTransaction[] = [
      tx({ type: "dividend", quantity: "0", price: "5", executedAt: new Date("2026-01-10") }),
      tx({ type: "buy", quantity: "1", price: "100", executedAt: new Date("2026-03-15") }),
    ];
    const s = contributionStats({
      txns,
      displayCurrency: "EUR",
      boundary: "outside",
      now: new Date("2026-04-30"),
    });
    expect(s.dailySeries).toEqual([{ date: "2026-03-15", contributed: "100" }]);
    // Jan(1)→Apr(4) = 4 — proves the empty-bucket anchor survived the day→month rollup.
    expect(s.monthsElapsed).toBe(4);
  });

  it("mergeContributionStats sums daily series across portfolios by date", () => {
    const a = contributionStats({
      txns: [tx({ type: "deposit", price: "100", executedAt: new Date("2026-04-14") })],
      displayCurrency: "EUR",
      boundary: "inside",
    });
    const b = contributionStats({
      txns: [tx({ type: "deposit", price: "50", executedAt: new Date("2026-04-14") })],
      displayCurrency: "EUR",
      boundary: "inside",
    });
    const merged = mergeContributionStats([a, b], "EUR");
    expect(merged.dailySeries).toEqual([{ date: "2026-04-14", contributed: "150" }]);
  });
});

// ---------------------------------------------------------------------------
// B4 — cross-currency transfer_out uses cost-currency, not tx.currency
// ---------------------------------------------------------------------------
// EUR depot, USD-denominated instrument: the avg-cost pool must accumulate in USD
// (the trade currency of buys), and a transfer_out (tx.currency = depot's base =
// EUR) must convert the cost from USD to display — NOT from EUR (which would be a
// double-conversion / silent zero-conversion in some configurations).
describe("contributionStats — cross-currency transfer_out (B4)", () => {
  it("EUR depot + USD-denominated buys: transfer_out converts from USD, not EUR (tx.currency)", () => {
    // Spec scenario: depot base = EUR, transfer_out currency = EUR, display = EUR,
    // buys priced in USD. The pool is in costCurrency (USD), so the outflow must
    // be converted from USD → EUR using the FX rate, not from EUR → EUR.
    const fx = (from: string, to: string) => (from === "USD" && to === "EUR" ? "0.9" : "1");
    const txns: CoreTransaction[] = [
      // Buy USD-denominated: pool cost = 10 × 100 = 1000 USD.
      tx({
        type: "buy",
        quantity: "10",
        price: "100",
        currency: "USD",
        executedAt: new Date("2024-01-15"),
      }),
      // Transfer half out at depot's base currency (EUR), no fee.
      tx({
        type: "transfer_out",
        quantity: "5",
        price: "0",
        currency: "EUR",
        executedAt: new Date("2024-02-15"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", fx, boundary: "outside" });
    // Inflow: 1000 USD × 0.9 = 900 EUR (display). Outflow: 5 × 100 = 500 USD × 0.9 = 450 EUR.
    expect(s.totalContributed).toBe("900");
    expect(s.totalWithdrawn).toBe("450");
    expect(s.netContributed).toBe("450");
  });

  it("regression: when displayCurrency differs from depot base, the bug surfaces (display=USD, depot=EUR, buys=USD)", () => {
    // The current code converts costOfTransferred via `tx.currency → display`, which
    // double-converts when the pool is in display currency. Once the pool is in
    // costCurrency and we convert from costCurrency → display, the outflow lands at
    // the actual USD cost basis (no spurious EUR→USD conversion).
    const fx = (from: string, to: string) => {
      if (from === "USD" && to === "EUR") return "0.9";
      if (from === "EUR" && to === "USD") return "1.1111"; // deliberately skewed
      return "1";
    };
    const txns: CoreTransaction[] = [
      // Buy USD-denominated: pool cost = 1000 USD (costCurrency = USD).
      tx({
        type: "buy",
        quantity: "10",
        price: "100",
        currency: "USD",
        executedAt: new Date("2024-01-15"),
      }),
      // Transfer_out: tx.currency = EUR (depot base), display = USD.
      tx({
        type: "transfer_out",
        quantity: "5",
        price: "0",
        currency: "EUR",
        executedAt: new Date("2024-02-15"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "USD", fx, boundary: "outside" });
    // Outflow: 5 × 100 USD = 500 USD (in costCurrency), convert USD → USD display = 500.
    // Buggy code would do convert(500, EUR, USD) = 500 × 1.1111 ≈ 555.55 — over-counted.
    expect(s.totalWithdrawn).toBe("500");
  });
});

// ---------------------------------------------------------------------------
// Hermes review follow-up: mixed-currency acquisitions no longer throw on the
// outside-boundary stats summary — the offending instrument is skipped (with a
// structured stderr warning) and the rest of the summary still computes.
// ---------------------------------------------------------------------------
describe("contributionStats — mixed-currency acquisitions (Hermes #1)", () => {
  it("skips the offending instrument and lets the rest of the summary compute", () => {
    // Two instruments:
    //   - inst-good: a clean buy (should count toward totalContributed)
    //   - inst-mixed: two acquisitions in different currencies (current code throws)
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      const txns: CoreTransaction[] = [
        tx({ type: "buy", quantity: "5", price: "100", executedAt: new Date("2026-01-15") }),
        tx({
          instrumentId: "inst-mixed",
          type: "buy",
          quantity: "10",
          price: "100",
          currency: "USD",
          executedAt: new Date("2026-02-15"),
        }),
        tx({
          instrumentId: "inst-mixed",
          type: "buy",
          quantity: "10",
          price: "950",
          currency: "EUR",
          executedAt: new Date("2026-03-15"),
        }),
      ];
      let s: ReturnType<typeof contributionStats> | undefined;
      expect(() => {
        s = contributionStats({ txns, displayCurrency: "EUR", boundary: "outside" });
      }).not.toThrow();
      // inst-good counts toward totalContributed; inst-mixed is dropped entirely
      // (both the EUR and the USD leg, so its sells would not match an incomplete
      // pool either). 5 * 100 = 500.
      expect(s!.totalContributed).toBe("500");

      const warnings = stderrSpy.mock.calls
        .map((call) => String(call[0] ?? ""))
        .filter((line) => line.includes("contributions_mixed_currency_instrument"));
      expect(warnings).toHaveLength(1);
      const payload = JSON.parse(warnings[0]!.trim());
      expect(payload.level).toBe("warn");
      expect(payload.event).toBe("contributions_mixed_currency_instrument");
      expect(payload.instrumentId).toBe("inst-mixed");
      expect(payload.currencies).toEqual(["EUR", "USD"]);
    } finally {
      stderrSpy.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// Audit B4 — inside-boundary transfer_out leaves at running average cost, never the
// row price (broker feeds carry transfer_out at price 0)
// ---------------------------------------------------------------------------
describe("contributionStats / boundaryFlowPoints — inside transfer_out at average cost (audit B4)", () => {
  it("buy 10@100 then transfer_out 10 with price 0 → outflow 1,000", () => {
    const txns: CoreTransaction[] = [
      tx({
        type: "deposit",
        instrumentId: null,
        price: "1000",
        executedAt: new Date("2026-01-02"),
      }),
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2026-01-05") }),
      tx({ type: "transfer_out", quantity: "10", price: "0", executedAt: new Date("2026-02-05") }),
    ];
    const s = contributionStats({ txns, displayCurrency: "EUR", boundary: "inside" });
    expect(s.totalContributed).toBe("1000");
    expect(s.totalWithdrawn).toBe("1000");
    expect(s.netContributed).toBe("0");

    const fx = (from: string, to: string) => (from === to ? "1" : null);
    const pts = boundaryFlowPoints(txns, "inside", "EUR", fx);
    expect(pts.map((p) => p.amount)).toEqual([-1000, 1000]);
    expect(transferFlowPoints(txns, "inside", "EUR", fx).map((p) => p.amount)).toEqual([1000]);
  });

  it("values a partial transfer_out at the running average cost across several buys", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2026-01-05") }),
      tx({ type: "buy", quantity: "10", price: "200", executedAt: new Date("2026-01-20") }),
      // Out of order on purpose: the replay must be chronological.
      tx({ type: "transfer_out", quantity: "5", price: "999", executedAt: new Date("2026-03-01") }),
      tx({ type: "sell", quantity: "10", price: "300", executedAt: new Date("2026-02-01") }),
    ];
    const fx = (from: string, to: string) => (from === to ? "1" : null);
    // avg 150 after both buys; the sell keeps avg 150; 5 × 150 = 750.
    expect(transferFlowPoints(txns, "inside", "EUR", fx).map((p) => p.amount)).toEqual([750]);
  });

  it("a transfer_out with nothing held moves no capital", () => {
    const txns: CoreTransaction[] = [
      tx({ type: "transfer_out", quantity: "5", price: "100", executedAt: new Date("2026-03-01") }),
    ];
    const fx = (from: string, to: string) => (from === to ? "1" : null);
    expect(boundaryFlowPoints(txns, "inside", "EUR", fx)).toEqual([]);
  });
});

describe("split-aware average-cost pool (audit B9)", () => {
  const split = {
    instrumentId: "inst-etf",
    type: "split" as const,
    ratio: "10",
    exDate: new Date("2026-03-01T00:00:00Z"),
  };
  const fx = (from: string, to: string) => (from === to ? "1" : null);
  // 10 @ 100 = 1,000 cost; 10:1 split → 100 shares @ 10; sell 5 (5% of the position).
  const buyThenSell: CoreTransaction[] = [
    tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2026-02-01") }),
    tx({ type: "sell", quantity: "5", price: "12", executedAt: new Date("2026-04-01") }),
  ];

  it("outside walk: a sale after a 10:1 split removes 5% of the cost, not 50%", () => {
    const stats = contributionStats({
      txns: buyThenSell,
      displayCurrency: "EUR",
      boundary: "outside",
      corporateActions: [split],
    });
    expect(stats.totalContributed).toBe("1000");
    expect(stats.totalWithdrawn).toBe("50");
    expect(stats.netContributed).toBe("950");
    // Same walk, per-transaction view — kept in lockstep.
    expect(boundaryFlowPoints(buyThenSell, "outside", "EUR", fx, [split])).toEqual([
      { amount: -1000, date: new Date("2026-02-01") },
      { amount: 50, date: new Date("2026-04-01") },
    ]);
  });

  it("without the action the pre-B9 (split-blind) result is unchanged", () => {
    const stats = contributionStats({
      txns: buyThenSell,
      displayCurrency: "EUR",
      boundary: "outside",
    });
    expect(stats.totalWithdrawn).toBe("500");
  });

  it("a bonus issue scales the pool the same way (1 extra share per share)", () => {
    const stats = contributionStats({
      txns: buyThenSell,
      displayCurrency: "EUR",
      boundary: "outside",
      corporateActions: [{ ...split, type: "bonus", ratio: "1" }],
    });
    // 20 shares @ 50 → selling 5 removes 250.
    expect(stats.totalWithdrawn).toBe("250");
  });

  it("a trade on the ex-date instant is processed before the split (holdings' order)", () => {
    const sameInstant: CoreTransaction[] = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2026-02-01") }),
      tx({ type: "sell", quantity: "5", price: "120", executedAt: split.exDate }),
    ];
    const stats = contributionStats({
      txns: sameInstant,
      displayCurrency: "EUR",
      boundary: "outside",
      corporateActions: [split],
    });
    expect(stats.totalWithdrawn).toBe("500");
  });

  it("inside walk: a transfer_out after the split carries the split-adjusted average cost", () => {
    const txns: CoreTransaction[] = [
      tx({
        type: "deposit",
        instrumentId: null,
        price: "1000",
        executedAt: new Date("2026-01-15"),
      }),
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2026-02-01") }),
      tx({ type: "transfer_out", quantity: "50", price: "0", executedAt: new Date("2026-04-01") }),
    ];
    const stats = contributionStats({
      txns,
      displayCurrency: "EUR",
      boundary: "inside",
      corporateActions: [split],
    });
    // 50 of 100 post-split shares → half the 1,000 basis.
    expect(stats.totalWithdrawn).toBe("500");
    expect(transferFlowPoints(txns, "inside", "EUR", fx, [split])).toEqual([
      { amount: 500, date: new Date("2026-04-01") },
    ]);
  });
});

// #1020: a per-year XIRR pairs these flows with year-end values converted at their own
// dates, so each flow must convert at ITS date's rate, not one rate for the whole list.
describe("boundaryFlowPoints / transferFlowPoints — per-date FX (fxAt)", () => {
  const rateOn: Record<string, string> = { "2024-01-10": "16000", "2025-01-10": "18000" };
  const fxAt = (d: Date) => (from: string, to: string) =>
    from === to
      ? "1"
      : from === "EUR" && to === "IDR"
        ? (rateOn[d.toISOString().slice(0, 10)] ?? null)
        : null;
  const unused = () => {
    throw new Error("the constant fx must not be used when fxAt is given");
  };

  it("converts each inside row at its own date's rate", () => {
    const txns = [
      tx({ type: "deposit", price: "100", executedAt: new Date("2024-01-10") }),
      tx({ type: "withdrawal", price: "50", executedAt: new Date("2025-01-10") }),
    ];
    expect(boundaryFlowPoints(txns, "inside", "IDR", unused, [], fxAt)).toEqual([
      { amount: -1_600_000, date: new Date("2024-01-10") },
      { amount: 900_000, date: new Date("2025-01-10") },
    ]);
  });

  it("converts outside acquisitions, sells-at-cost and transfers at their own dates", () => {
    const txns = [
      tx({ type: "buy", quantity: "2", price: "50", executedAt: new Date("2024-01-10") }),
      tx({ type: "transfer_out", quantity: "1", price: "0", executedAt: new Date("2025-01-10") }),
    ];
    // Buy: 100 EUR × 16000. Transfer out: 1 share at the 50 EUR average × 18000.
    expect(boundaryFlowPoints(txns, "outside", "IDR", unused, [], fxAt)).toEqual([
      { amount: -1_600_000, date: new Date("2024-01-10") },
      { amount: 900_000, date: new Date("2025-01-10") },
    ]);
    expect(transferFlowPoints(txns, "outside", "IDR", unused, [], fxAt)).toEqual([
      { amount: 900_000, date: new Date("2025-01-10") },
    ]);
  });
});

import { describe, it, expect } from "vitest";
import { computeTrades, type CoreTransaction, type CorporateAction } from "../src/index.js";
import { INST, tx, run } from "./trade-log-helpers.js";

describe("computeTrades — gross sale value (ID sales tax)", () => {
  it("keeps fee-net proceeds for gain and records quantity × price beside them", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({
        type: "sell",
        quantity: "10",
        price: "150",
        fees: "15",
        tax: "5",
        executedAt: new Date("2021-06-01"),
      }),
    ];
    const { trades } = run(txns);
    const leg = trades[0].legs[0];
    expect(leg.proceeds).toBe("1485");
    expect(leg.grossProceeds).toBe("1500");
    expect(leg.recordedSalesTax).toBe("5");
    expect(leg.nativeGrossProceeds).toBe("1500");
    expect(leg.nativeRecordedSalesTax).toBe("5");
    expect(leg.nativeCurrency).toBe("EUR");
    expect(leg.gain).toBe("485");
    expect(trades[0].realizedPnL).toBe("485");
  });

  it("scales a recorded withholding to the quantity actually sold", () => {
    const txns = [
      tx({ type: "buy", quantity: "4", price: "100", executedAt: new Date("2021-01-01") }),
      tx({
        type: "sell",
        quantity: "10",
        price: "100",
        tax: "10",
        executedAt: new Date("2021-06-01"),
      }),
    ];
    const { trades } = run(txns);
    const leg = trades[0].legs[0];
    expect(leg.quantity).toBe("4");
    expect(leg.proceeds).toBe("400");
    expect(leg.grossProceeds).toBe("400");
    expect(leg.recordedSalesTax).toBe("4");
    expect(leg.nativeGrossProceeds).toBe("400");
    expect(leg.nativeRecordedSalesTax).toBe("4");
  });

  it("omits recordedSalesTax when the sell carries no withholding", () => {
    const txns = [
      tx({ type: "buy", quantity: "1", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "1", price: "110", executedAt: new Date("2021-06-01") }),
    ];
    const { trades } = run(txns);
    expect(trades[0].legs[0].recordedSalesTax).toBeUndefined();
    expect(trades[0].legs[0].grossProceeds).toBe("110");
  });

  it("treats a zero or blank withholding as not recorded, not as an exemption", () => {
    for (const tax of ["0", ""]) {
      const txns = [
        tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
        tx({
          type: "sell",
          quantity: "10",
          price: "150",
          fees: "15",
          tax,
          executedAt: new Date("2021-06-01"),
        }),
      ];
      const leg = run(txns).trades[0].legs[0];
      // The 0.1% base stays the gross. A zero must not be stored as a recorded tax.
      expect(leg.grossProceeds).toBe("1500");
      expect(leg.proceeds).toBe("1485");
      expect(leg.recordedSalesTax).toBeUndefined();
      expect(leg.nativeGrossProceeds).toBe("1500");
      expect(leg.nativeRecordedSalesTax).toBeUndefined();
    }
  });

  it("splits the gross sale value across FIFO slices and converts it with proceeds", () => {
    const txns = [
      tx({ type: "buy", quantity: "6", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "buy", quantity: "4", price: "100", executedAt: new Date("2021-02-01") }),
      tx({
        type: "sell",
        quantity: "10",
        price: "150",
        fees: "10",
        executedAt: new Date("2021-06-01"),
      }),
    ];
    const fx = (from: string, to: string) => (from === "EUR" && to === "USD" ? "2" : "1");
    const { trades } = run(txns, { method: "fifo", displayCurrency: "USD", fx });
    const legs = trades[0].legs;
    expect(legs.map((l) => l.quantity)).toEqual(["6", "4"]);
    // Fee-net 1490 split 6:4, then ×2. Gross is 900 and 600, then ×2.
    expect(legs.map((l) => l.proceeds)).toEqual(["1788", "1192"]);
    expect(legs.map((l) => l.grossProceeds)).toEqual(["1800", "1200"]);
    // Native stays in the sell currency. The Indonesian report converts it later.
    expect(legs.map((l) => l.nativeGrossProceeds)).toEqual(["900", "600"]);
    expect(legs.every((l) => l.nativeCurrency === "EUR")).toBe(true);
    expect(legs.every((l) => l.recordedSalesTax === undefined)).toBe(true);
  });

  it("splits a recorded withholding across FIFO slices in proportion to quantity", () => {
    const txns = [
      tx({ type: "buy", quantity: "6", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "buy", quantity: "4", price: "100", executedAt: new Date("2021-02-01") }),
      tx({
        type: "sell",
        quantity: "10",
        price: "150",
        tax: "10",
        executedAt: new Date("2021-06-01"),
      }),
    ];
    const { trades } = run(txns, { method: "fifo" });
    expect(trades[0].legs.map((l) => l.recordedSalesTax)).toEqual(["6", "4"]);
    expect(trades[0].legs.map((l) => l.grossProceeds)).toEqual(["900", "600"]);
  });
});

describe("computeTrades — clean cost (ID bond discount)", () => {
  it("excludes buy and sell fees from cleanCost and grossProceeds", () => {
    const txns = [
      tx({
        type: "buy",
        quantity: "10",
        price: "100",
        fees: "15",
        executedAt: new Date("2021-01-01"),
      }),
      tx({
        type: "sell",
        quantity: "10",
        price: "150",
        fees: "10",
        executedAt: new Date("2021-06-01"),
      }),
    ];
    const leg = run(txns).trades[0].legs[0];
    expect(leg.cleanCost).toBe("1000");
    expect(leg.cost).toBe("1015");
    expect(leg.grossProceeds).toBe("1500");
    expect(leg.proceeds).toBe("1490");
    expect(leg.gain).toBe("475");
  });

  it("keeps each FIFO lot's own clean price", () => {
    const txns = [
      tx({
        type: "buy",
        quantity: "6",
        price: "100",
        fees: "6",
        executedAt: new Date("2021-01-01"),
      }),
      tx({
        type: "buy",
        quantity: "4",
        price: "110",
        fees: "4",
        executedAt: new Date("2021-02-01"),
      }),
      tx({
        type: "sell",
        quantity: "10",
        price: "150",
        fees: "10",
        executedAt: new Date("2021-06-01"),
      }),
    ];
    const legs = run(txns, { method: "fifo" }).trades[0].legs;
    expect(legs.map((l) => l.cleanCost)).toEqual(["600", "440"]);
    expect(legs.map((l) => l.cost)).toEqual(["606", "444"]);
    expect(legs.map((l) => l.grossProceeds)).toEqual(["900", "600"]);
  });

  it("drops transferred quantity from the clean cost of a later sale", () => {
    const txns = [
      tx({
        type: "buy",
        quantity: "10",
        price: "100",
        fees: "10",
        executedAt: new Date("2021-01-01"),
      }),
      tx({ type: "transfer_out", quantity: "4", executedAt: new Date("2021-03-01") }),
      tx({ type: "sell", quantity: "6", price: "120", executedAt: new Date("2021-06-01") }),
    ];
    const leg = run(txns).trades[0].legs[0];
    expect(leg.quantity).toBe("6");
    expect(leg.cleanCost).toBe("600");
    expect(leg.cost).toBe("606");
    expect(leg.grossProceeds).toBe("720");
  });
});

describe("computeTrades — episode segmentation", () => {
  it("forms one closed episode for a simple buy→sell round-trip", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "10", price: "130", executedAt: new Date("2021-06-01") }),
    ];
    const { trades } = run(txns);
    expect(trades).toHaveLength(1);
    const t = trades[0];
    expect(t.status).toBe("closed");
    expect(t.entryDate).toBe("2021-01-01");
    expect(t.exitDate).toBe("2021-06-01");
    expect(t.realizedPnL).toBe("300"); // 1300 − 1000
    expect(t.avgEntryPrice).toBe("100");
    expect(t.avgExitPrice).toBe("130");
    expect(t.quantity).toBe("10");
  });

  it("re-buying after a full close starts a new episode (FIFO never crosses the boundary)", () => {
    const txns = [
      tx({ type: "buy", quantity: "5", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "5", price: "110", executedAt: new Date("2021-06-01") }),
      tx({ type: "buy", quantity: "5", price: "200", executedAt: new Date("2022-01-01") }),
    ];
    const { trades } = run(txns, { method: "fifo" });
    expect(trades).toHaveLength(2);
    const open = trades.find((t) => t.status === "open")!;
    const closed = trades.find((t) => t.status === "closed")!;
    expect(closed.realizedPnL).toBe("50"); // 550 − 500
    expect(open.invested).toBe("1000"); // only the 2022 lot
    expect(open.entryDate).toBe("2022-01-01");
  });

  it("leaves a partially-sold position open with the remaining quantity", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "4", price: "150", executedAt: new Date("2021-06-01") }),
    ];
    const { trades } = run(txns);
    expect(trades).toHaveLength(1);
    expect(trades[0].status).toBe("open");
    expect(trades[0].quantity).toBe("6");
  });
});

describe("computeTrades — average vs FIFO", () => {
  // Two lots, one full exit: total realized is method-INDEPENDENT.
  const closedTxns = [
    tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
    tx({ type: "buy", quantity: "10", price: "120", executedAt: new Date("2022-01-01") }),
    tx({ type: "sell", quantity: "20", price: "130", executedAt: new Date("2023-01-01") }),
  ];

  it("agrees on total realized over a fully-closed episode (the invariant)", () => {
    const avg = run(closedTxns, { method: "average" }).trades[0];
    const fifo = run(closedTxns, { method: "fifo" }).trades[0];
    expect(avg.realizedPnL).toBe("400"); // 2600 − 2200
    expect(fifo.realizedPnL).toBe("400");
  });

  it("diverges on tax-year attribution of partial interim sells", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-06-01") }),
      tx({ type: "buy", quantity: "10", price: "120", executedAt: new Date("2022-06-01") }),
      tx({ type: "sell", quantity: "10", price: "130", executedAt: new Date("2022-12-01") }),
      tx({ type: "sell", quantity: "10", price: "140", executedAt: new Date("2023-12-01") }),
    ];
    const avg = run(txns, { method: "average" });
    const fifo = run(txns, { method: "fifo" });

    // Average: 2022 = 1300 − 1100 = 200; 2023 = 1400 − 1100 = 300.
    expect(avg.realizedByYear).toEqual([
      { year: 2022, amount: "200" },
      { year: 2023, amount: "300" },
    ]);
    // FIFO: 2022 sells lot1 (1000) → 300; 2023 sells lot2 (1200) → 200.
    expect(fifo.realizedByYear).toEqual([
      { year: 2022, amount: "300" },
      { year: 2023, amount: "200" },
    ]);
    // Same lifetime total either way.
    expect(avg.totalRealized).toBe("500");
    expect(fifo.totalRealized).toBe("500");
  });

  it("exposes per-lot legs in FIFO mode with each lot's acquisition date", () => {
    const { trades } = run(closedTxns, { method: "fifo" });
    const legs = trades[0].legs;
    expect(legs).toHaveLength(2);
    expect(legs[0]).toMatchObject({ acqDate: "2021-01-01", quantity: "10", gain: "300" });
    expect(legs[1]).toMatchObject({ acqDate: "2022-01-01", quantity: "10", gain: "100" });
  });

  it("does not emit zero-quantity legs after multi-tranche sells (regression: lotIdx fork)", () => {
    // Three buys accumulating 20 shares, then two sells — the second sell must not
    // re-scan zeroed lots and emit {quantity:0} slices.
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "buy", quantity: "5", price: "110", executedAt: new Date("2021-06-01") }),
      tx({ type: "buy", quantity: "5", price: "120", executedAt: new Date("2021-12-01") }),
      tx({ type: "sell", quantity: "12", price: "130", executedAt: new Date("2022-06-01") }),
      tx({ type: "sell", quantity: "8", price: "140", executedAt: new Date("2022-12-01") }),
    ];
    const { trades } = run(txns, { method: "fifo" });
    expect(trades).toHaveLength(1); // single episode, closed
    const legs = trades[0].legs;
    // All legs must have positive quantity — zero-qty ghosts are the regression.
    for (const leg of legs) {
      expect(Number(leg.quantity)).toBeGreaterThan(0);
    }
    // Total disposed quantity equals sum of all sell quantities (12 + 8 = 20).
    const totalLegQty = legs.reduce((s, l) => s + Number(l.quantity), 0);
    expect(totalLegQty).toBe(20);
  });

  it("prices the second episode's FIFO cost correctly after a full close and re-buy (regression: stale lotIdx)", () => {
    // A persisted lotIdx that survives an episode close (lots reset to []) without
    // being reset itself would point past the end of the fresh lots array on the next
    // sell, so no lot would ever be consumed — costFifo would silently come out as 0
    // and realizedPnL would equal the full proceeds instead of proceeds − cost.
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "10", price: "130", executedAt: new Date("2021-06-01") }),
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2022-01-01") }),
      tx({ type: "sell", quantity: "10", price: "150", executedAt: new Date("2022-06-01") }),
    ];
    const { trades } = run(txns, { method: "fifo" });
    expect(trades).toHaveLength(2);
    // sortTrades puts the most-recent entryDate first among closed trades.
    const [second, first] = trades;
    expect(first.realizedPnL).toBe("300"); // 1300 − 1000
    expect(second.realizedPnL).toBe("500"); // 1500 − 1000 (NOT 1500 − 0)
    expect(second.legs[0]).toMatchObject({ quantity: "10", cost: "1000" });
  });

  it("keeps FIFO cost correct across a transfer_out that shrinks the lot ledger (regression: stale lotIdx)", () => {
    // transfer_out drains lots via the same shared lotIdx as sell. If that index isn't
    // kept in lockstep with the lots array, a subsequent sell either double-counts
    // already-transferred lots or skips past real ones.
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "buy", quantity: "10", price: "200", executedAt: new Date("2021-06-01") }),
      tx({
        type: "transfer_out",
        quantity: "10",
        price: "0",
        fees: "0",
        executedAt: new Date("2021-09-01"),
      }),
      tx({ type: "sell", quantity: "10", price: "250", executedAt: new Date("2022-01-01") }),
    ];
    const { trades } = run(txns, { method: "fifo" });
    expect(trades).toHaveLength(1);
    // transfer_out drains the first (cheaper) lot; the sell must consume the second
    // (100@200) lot, not re-consume the transferred one or fall through to zero cost.
    expect(trades[0].legs).toHaveLength(1);
    expect(trades[0].legs[0]).toMatchObject({
      acqDate: "2021-06-01",
      quantity: "10",
      cost: "2000",
    });
    expect(trades[0].realizedPnL).toBe("500"); // 2500 − 2000
  });
});

describe("computeTrades — dividends folded into the holding window", () => {
  it("adds in-window dividends to total return, excludes them from invested", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "dividend", quantity: "0", price: "50", executedAt: new Date("2021-06-01") }),
    ];
    const { trades } = run(txns, { prices: { [INST]: { price: "110", currency: "EUR" } } });
    const t = trades[0];
    expect(t.status).toBe("open");
    expect(t.dividends).toBe("50");
    expect(t.unrealizedPnL).toBe("100"); // 1100 − 1000
    expect(t.totalReturn).toBe("150"); // 0 realized + 100 unrealized + 50 dividend
    expect(t.invested).toBe("1000"); // dividend not counted as capital
  });

  it("does not fold a dividend received after the episode closed, but still taxes it by year", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "10", price: "120", executedAt: new Date("2021-03-01") }),
      // Paid after the position was fully closed → outside every episode window.
      tx({ type: "dividend", quantity: "0", price: "30", executedAt: new Date("2021-09-01") }),
    ];
    const log = run(txns);
    expect(log.trades[0].dividends).toBe("0");
    expect(log.dividendsByYear).toEqual([{ year: 2021, amount: "30", tax: "0" }]);
  });

  it("sums withholding tax into dividendsByYear", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({
        type: "dividend",
        quantity: "0",
        price: "40",
        tax: "10",
        executedAt: new Date("2021-06-01"),
      }),
      tx({
        type: "interest",
        instrumentId: null,
        quantity: "0",
        price: "5",
        executedAt: new Date("2021-07-01"),
      }),
    ];
    const { dividendsByYear } = run(txns);
    expect(dividendsByYear).toEqual([{ year: 2021, amount: "45", tax: "10" }]);
  });
});

describe("computeTrades — Vorabpauschale accrual + disposal credit", () => {
  it("accrues a Vorabpauschale row into the open episode's vorabByYear, bucketed by its own year", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2025-01-01") }),
      tx({
        type: "tax",
        kind: "vorabpauschale",
        vorabBase: "4.18",
        quantity: "0",
        price: "0",
        executedAt: new Date("2026-01-27"),
      }),
    ];
    const { trades } = run(txns);
    expect(trades[0].vorabByYear).toEqual([{ year: 2026, amount: "4.18" }]);
  });

  it("flags a year's vorabByYear entry as estimated when the accrual row is derived", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2025-01-01") }),
      tx({
        type: "tax",
        kind: "vorabpauschale",
        vorabBase: "4.18",
        estimated: true,
        quantity: "0",
        price: "0",
        executedAt: new Date("2026-01-02"),
      }),
    ];
    const { trades } = run(txns);
    expect(trades[0].vorabByYear).toEqual([{ year: 2026, amount: "4.18", estimated: true }]);
  });

  it("credits the full accrued amount to a full-close sell (ratio = 1)", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2025-01-01") }),
      tx({
        type: "tax",
        kind: "vorabpauschale",
        vorabBase: "4.18",
        quantity: "0",
        price: "0",
        executedAt: new Date("2026-01-27"),
      }),
      tx({ type: "sell", quantity: "10", price: "120", executedAt: new Date("2026-06-01") }),
    ];
    const { trades } = run(txns);
    const t = trades[0];
    expect(t.status).toBe("closed");
    expect(t.legs).toHaveLength(1);
    expect(t.legs[0].vorabCredit).toBe("4.18");
  });

  it("credits a partial sell proportionally, distributed across FIFO slices from multiple lots", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2025-01-01") }),
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2025-02-01") }),
      tx({
        type: "tax",
        kind: "vorabpauschale",
        vorabBase: "10",
        quantity: "0",
        price: "0",
        executedAt: new Date("2026-01-27"),
      }),
      // Sells 5 of 20 held (25%) — spans only the first lot (FIFO).
      tx({ type: "sell", quantity: "5", price: "120", executedAt: new Date("2026-06-01") }),
    ];
    const { trades } = run(txns, { method: "fifo" });
    const t = trades[0];
    expect(t.status).toBe("open");
    expect(t.legs).toHaveLength(1);
    // 5/20 of the 10 pool = 2.5
    expect(t.legs[0].vorabCredit).toBe("2.5");
  });

  it("distributes a partial sell's credit across multiple FIFO slices proportional to each slice's quantity", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2025-01-01") }),
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2025-02-01") }),
      tx({
        type: "tax",
        kind: "vorabpauschale",
        vorabBase: "10",
        quantity: "0",
        price: "0",
        executedAt: new Date("2026-01-27"),
      }),
      // Sells 15 of 20 held (75%) — consumes all of lot 1 (10) + 5 of lot 2.
      tx({ type: "sell", quantity: "15", price: "120", executedAt: new Date("2026-06-01") }),
    ];
    const { trades } = run(txns, { method: "fifo" });
    const t = trades[0];
    expect(t.legs).toHaveLength(2);
    // Total credit = 15/20 × 10 = 7.5, split 10:5 across the two slices → 5 and 2.5.
    const totalCredit = t.legs.reduce((s, l) => s + Number(l.vorabCredit), 0);
    expect(totalCredit).toBeCloseTo(7.5, 6);
    expect(t.legs[0].vorabCredit).toBe("5"); // slice qty 10/15 × 7.5
    expect(t.legs[1].vorabCredit).toBe("2.5"); // slice qty 5/15 × 7.5
  });

  it("credits the average method's single leg with the full sell's proportional credit", () => {
    const txns = [
      tx({ type: "buy", quantity: "20", price: "100", executedAt: new Date("2025-01-01") }),
      tx({
        type: "tax",
        kind: "vorabpauschale",
        vorabBase: "10",
        quantity: "0",
        price: "0",
        executedAt: new Date("2026-01-27"),
      }),
      tx({ type: "sell", quantity: "5", price: "120", executedAt: new Date("2026-06-01") }),
    ];
    const { trades } = run(txns, { method: "average" });
    expect(trades[0].legs).toHaveLength(1);
    expect(trades[0].legs[0].vorabCredit).toBe("2.5");
  });

  it("carries no residual pool into the next episode after a full close (drains to ~0)", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2025-01-01") }),
      tx({
        type: "tax",
        kind: "vorabpauschale",
        vorabBase: "4.18",
        quantity: "0",
        price: "0",
        executedAt: new Date("2026-01-27"),
      }),
      tx({ type: "sell", quantity: "10", price: "120", executedAt: new Date("2026-06-01") }),
      // New episode, same instrument — must start with an empty pool.
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2026-07-01") }),
      tx({ type: "sell", quantity: "10", price: "120", executedAt: new Date("2026-12-01") }),
    ];
    const { trades } = run(txns);
    expect(trades).toHaveLength(2);
    const secondEpisode = trades.find((t) => t.entryDate === "2026-07-01")!;
    expect(secondEpisode.legs[0].vorabCredit).toBe("0");
    expect(secondEpisode.vorabByYear).toEqual([]);
  });

  it("degrades a Vorabpauschale row with a null/zero base to a no-op (no accrual, no crash)", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2025-01-01") }),
      tx({
        type: "tax",
        kind: "vorabpauschale",
        vorabBase: null,
        quantity: "0",
        price: "0",
        executedAt: new Date("2026-01-27"),
      }),
      tx({ type: "sell", quantity: "10", price: "120", executedAt: new Date("2026-06-01") }),
    ];
    const { trades } = run(txns);
    expect(trades[0].vorabByYear).toEqual([]);
    expect(trades[0].legs[0].vorabCredit).toBe("0");
  });

  it("degrades a Vorabpauschale row with no shares held (no open episode) to a no-op", () => {
    // No prior buy — the accrual event precedes any holding, an edge case that should
    // never legitimately occur but must not crash.
    const txns = [
      tx({
        type: "tax",
        kind: "vorabpauschale",
        vorabBase: "4.18",
        quantity: "0",
        price: "0",
        executedAt: new Date("2026-01-27"),
      }),
    ];
    const { trades } = run(txns);
    expect(trades).toHaveLength(0);
  });

  it("converts a foreign-currency Vorabpauschale base to the display currency", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2025-01-01") }),
      tx({
        type: "tax",
        kind: "vorabpauschale",
        vorabBase: "10",
        currency: "USD",
        quantity: "0",
        price: "0",
        executedAt: new Date("2026-01-27"),
      }),
    ];
    const { trades } = run(txns, { fx: () => "0.9" });
    expect(trades[0].vorabByYear).toEqual([{ year: 2026, amount: "9" }]);
  });
});

describe("computeTrades — corporate actions (lot level)", () => {
  it("applies a 2:1 split: money invariant, per-share prices in current terms", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "20", price: "60", executedAt: new Date("2021-12-01") }),
    ];
    const cas: CorporateAction[] = [
      { instrumentId: INST, type: "split", ratio: "2", exDate: new Date("2021-06-01") },
    ];
    for (const method of ["average", "fifo"] as const) {
      const { trades } = run(txns, { corporateActions: cas, method });
      const t = trades[0];
      expect(t.realizedPnL).toBe("200"); // 1200 − 1000
      expect(t.quantity).toBe("20"); // current-share terms
      expect(t.avgEntryPrice).toBe("50"); // 1000 / 20 post-split
      expect(t.avgExitPrice).toBe("60");
    }
  });

  it("applies a bonus issue as zero-cost shares (cost basis unchanged)", () => {
    const txns = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "11", price: "100", executedAt: new Date("2021-12-01") }),
    ];
    const cas: CorporateAction[] = [
      // 1:10 bonus → ratio 0.1 → 10 shares become 11.
      { instrumentId: INST, type: "bonus", ratio: "0.1", exDate: new Date("2021-06-01") },
    ];
    const { trades } = run(txns, { corporateActions: cas });
    expect(trades[0].realizedPnL).toBe("100"); // 1100 − 1000
    expect(trades[0].quantity).toBe("11");
  });

  it("opens an episode for a `bonus` share receipt (free shares → full gain on exit)", () => {
    const txns = [
      // Zero-cost free shares (TR perk): the whole exit value is realized gain.
      tx({ type: "bonus", quantity: "5", price: "0", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "5", price: "100", executedAt: new Date("2021-06-01") }),
    ];
    const { trades } = run(txns);
    expect(trades).toHaveLength(1);
    expect(trades[0].quantity).toBe("5");
    expect(trades[0].realizedPnL).toBe("500"); // 5*100 − 0
  });
});

describe("computeTrades — holding period & tax flags", () => {
  it("flags a position held ≥ 1 year as long-term", () => {
    const txns = [
      tx({ type: "buy", quantity: "1", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "1", price: "120", executedAt: new Date("2022-06-01") }),
    ];
    expect(run(txns).trades[0].longTerm).toBe(true);
  });

  it("flags a short hold as not long-term", () => {
    const txns = [
      tx({ type: "buy", quantity: "1", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "1", price: "120", executedAt: new Date("2021-03-01") }),
    ];
    const t = run(txns).trades[0];
    expect(t.longTerm).toBe(false);
    expect(t.holdingDays).toBe(59);
  });

  it("does not flag an equity held ≥ 1 year as long-term", () => {
    const txns = [
      tx({ type: "buy", quantity: "1", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "1", price: "120", executedAt: new Date("2022-06-01") }),
    ];
    const res = run(txns, {
      instruments: { [INST]: { assetClass: "equity" } },
    });
    expect(res.trades[0].longTerm).toBe(false);
  });
});

describe("computeTrades — costBasisMode (financed gold cicilan)", () => {
  const gold = "inst-gold";
  const txns: CoreTransaction[] = [
    {
      instrumentId: gold,
      type: "buy",
      quantity: "1",
      price: "1000",
      fees: "0",
      currency: "EUR",
      executedAt: new Date("2023-01-01"),
      loanId: "L1",
    },
    {
      instrumentId: gold,
      type: "fee",
      quantity: "0",
      price: "50",
      fees: "0",
      currency: "EUR",
      executedAt: new Date("2023-01-01"),
      loanId: "L1",
    },
    {
      instrumentId: gold,
      type: "loan_repayment",
      quantity: "0",
      price: "0",
      fees: "30",
      currency: "EUR",
      executedAt: new Date("2023-06-01"),
      loanId: "L1",
    },
  ];
  const prices = { [gold]: { price: "1000", currency: "EUR" } };

  it("capitalizes financing into the open invested under total_paid", () => {
    const tp = computeTrades({
      transactions: txns,
      prices,
      displayCurrency: "EUR",
      costBasisMode: "total_paid",
      now: new Date("2024-01-01"),
    });
    const t = tp.trades[0];
    expect(t.invested).toBe("1080"); // 1000 + 50 fee + 30 margin
    expect(t.unrealizedPnL).toBe("-80"); // mv 1000 − cost 1080
  });

  it("leaves invested at the purchase price under purchase_price (default)", () => {
    const pp = computeTrades({
      transactions: txns,
      prices,
      displayCurrency: "EUR",
      now: new Date("2024-01-01"),
    });
    expect(pp.trades[0].invested).toBe("1000");
    expect(pp.trades[0].unrealizedPnL).toBe("0");
  });

  describe.each(["average", "fifo"] as const)("%s allocation", (method) => {
    const contract = [
      { ...txns[0], quantity: "10" },
      { ...txns[1], instrumentId: null, price: "100" },
      { ...txns[2], instrumentId: null, fees: "400" },
    ];
    const sale = (quantity: string): CoreTransaction =>
      tx({
        type: "sell",
        instrumentId: gold,
        quantity,
        price: "1200",
        executedAt: new Date("2023-08-01"),
      });
    const log = (
      transactions: CoreTransaction[],
      corporateActions?: CorporateAction[],
      costBasisMode: "purchase_price" | "total_paid" = "total_paid",
    ) =>
      computeTrades({
        transactions,
        corporateActions,
        prices: { [gold]: { price: "1200", currency: "EUR" } },
        displayCurrency: "EUR",
        costBasisMode,
        now: new Date("2024-01-01"),
        method,
      });

    it.each([
      ["0", "open", "1500", "0", "0"],
      ["5", "open", "750", "750", "1000"],
      ["10", "closed", "0", "1500", "2000"],
    ])(
      "allocates financing after selling %s units",
      (quantity, status, unrealized, realized, purchaseRealized) => {
        const transactions = quantity === "0" ? contract : [...contract, sale(quantity)];
        const result = log(transactions);
        expect(result.totalRealized).toBe(realized);
        expect(result.trades[0]).toMatchObject({
          status,
          invested: "10500",
          realizedPnL: realized,
          unrealizedPnL: unrealized,
          totalReturn: "1500",
        });
        const purchase = log(transactions, undefined, "purchase_price");
        expect(purchase.totalRealized).toBe(purchaseRealized);
        expect(result.trades[0].legs).toEqual(purchase.trades[0].legs);
      },
    );

    it("allocates against the post-split share count", () => {
      const split: CorporateAction = {
        instrumentId: gold,
        type: "split",
        ratio: "2",
        exDate: new Date("2023-07-01"),
      };
      expect(log([...contract, { ...sale("10"), price: "600" }], [split]).trades[0]).toMatchObject({
        quantity: "10",
        invested: "10500",
        realizedPnL: "750",
      });
    });

    it.each(["10", "9.9999995"])(
      "assigns a repayment after selling %s units to the closed episode even after a new buy",
      (quantity) => {
        const late = { ...contract[2], fees: "20", executedAt: new Date("2023-09-01") };
        const next = {
          ...contract[0],
          loanId: null,
          quantity: "1",
          executedAt: new Date("2023-10-01"),
        };
        const { trades, totalRealized } = log([...contract, sale(quantity), late, next]);
        const realized = quantity === "10" ? "1480" : "1479.9999";
        expect(totalRealized).toBe(realized);
        expect(trades).toMatchObject([
          { status: "open", invested: "1000", realizedPnL: "0", unrealizedPnL: "200" },
          { status: "closed", invested: "10520", realizedPnL: realized, unrealizedPnL: "0" },
        ]);
      },
    );
  });
});

describe("computeTrades — multi-currency & dust", () => {
  it("converts realized P&L to the display currency", () => {
    const usd = "inst-usd";
    const txns: CoreTransaction[] = [
      {
        instrumentId: usd,
        type: "buy",
        quantity: "10",
        price: "100",
        fees: "0",
        currency: "USD",
        executedAt: new Date("2021-01-01"),
      },
      {
        instrumentId: usd,
        type: "sell",
        quantity: "10",
        price: "130",
        fees: "0",
        currency: "USD",
        executedAt: new Date("2021-06-01"),
      },
    ];
    const fx = (from: string, to: string) => (from === "USD" && to === "EUR" ? "0.9" : "1");
    const { trades } = computeTrades({
      transactions: txns,
      prices: { [usd]: { price: "130", currency: "USD" } },
      displayCurrency: "EUR",
      fx,
      now: new Date("2022-01-01"),
    });
    expect(trades[0].realizedPnL).toBe("270"); // 300 USD × 0.9
  });

  it("snaps an episode closed when the residual is below the dust tolerance", () => {
    const txns = [
      tx({ type: "buy", quantity: "1", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "0.9999999", price: "110", executedAt: new Date("2021-06-01") }),
    ];
    const { trades } = run(txns);
    expect(trades).toHaveLength(1);
    expect(trades[0].status).toBe("closed");
  });
});

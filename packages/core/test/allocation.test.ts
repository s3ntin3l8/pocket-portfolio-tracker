import { describe, it, expect } from "vitest";
import {
  allocationBreakdown,
  concentration,
  normalizeSector,
  marketToRegion,
  countryToRegion,
  summarizePortfolio,
  aggregatePortfolios,
  type CoreTransaction,
  type AllocationInstrumentMeta,
  type PortfolioSummary,
  type TopHolding,
} from "../src/index.js";
import { currencyToRegion } from "../src/allocation/maps.js";

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const BBCA = "inst-bbca"; // IDX equity, IDR-quoted
const XETR = "inst-xetr"; // XETRA equity, EUR-quoted
const GOLD = "inst-gold"; // XAU gold, IDR-quoted
const BOND = "inst-bond"; // BEI bond, IDR-quoted
const ETF = "inst-etf"; // US ETF (e.g. S&P 500), USD-quoted

function tx(p: Partial<CoreTransaction> & { instrumentId?: string | null }): CoreTransaction {
  return {
    instrumentId: BBCA,
    type: "buy",
    quantity: "1",
    price: "0",
    fees: "0",
    currency: "IDR",
    executedAt: new Date("2026-01-01"),
    ...p,
  };
}

/** FX: 1 EUR = 16 000 IDR (round number for easy arithmetic). */
const fx = (from: string, to: string): string => {
  if (from === to) return "1";
  if (from === "EUR" && to === "IDR") return "16000";
  if (from === "IDR" && to === "EUR") return "0.0000625";
  return "1";
};

const instruments: Record<string, AllocationInstrumentMeta> = {
  [BBCA]: { assetClass: "equity", market: "IDX", sector: "Financials", name: "Bank Central Asia" },
  [XETR]: { assetClass: "equity", market: "XETRA", sector: "Technology", name: "SAP SE" },
  [GOLD]: { assetClass: "gold", market: "XAU", sector: null, name: "Gold" },
  [BOND]: { assetClass: "bond", market: "BEI", sector: null, name: "ORI023" },
};

/**
 * Build a valued PortfolioSummary. Market values (IDR display currency):
 *   BBCA  : 100 × 9 500             =   950 000 IDR
 *   XETR  : 10 × 110 EUR × 16 000   = 17 600 000 IDR
 *   GOLD  : 5 × 1 100 000           =  5 500 000 IDR
 *   BOND  : 50 × 100 000            =  5 000 000 IDR
 *   Cash  : 500 000 IDR             =    500 000 IDR
 *   Total :                           29 550 000 IDR
 *
 * Transactions are constructed so cash balances work out:
 *   IDR buys : BBCA 900 000 + GOLD 5 000 000 + BOND 5 000 000 = 10 900 000
 *   IDR deposit: 11 400 000  → 500 000 IDR net cash ✓
 *   EUR buy  : XETR 1 000 EUR → EUR deposit 1 000 → 0 EUR net cash
 */
function makeSummary(): PortfolioSummary {
  return summarizePortfolio({
    transactions: [
      // IDR deposit covering all IDR buys plus leaving 500 000 IDR cash
      tx({
        instrumentId: null,
        type: "deposit",
        price: "11400000",
        quantity: "1",
        fees: "0",
        currency: "IDR",
      }),
      // EUR deposit covering the XETR buy exactly (no EUR cash left)
      tx({
        instrumentId: null,
        type: "deposit",
        price: "1000",
        quantity: "1",
        fees: "0",
        currency: "EUR",
      }),

      tx({
        instrumentId: BBCA,
        type: "buy",
        quantity: "100",
        price: "9000",
        fees: "0",
        currency: "IDR",
      }),
      tx({
        instrumentId: XETR,
        type: "buy",
        quantity: "10",
        price: "100",
        fees: "0",
        currency: "EUR",
      }),
      tx({
        instrumentId: GOLD,
        type: "buy",
        quantity: "5",
        price: "1000000",
        fees: "0",
        currency: "IDR",
      }),
      tx({
        instrumentId: BOND,
        type: "buy",
        quantity: "50",
        price: "100000",
        fees: "0",
        currency: "IDR",
      }),
    ],
    prices: {
      [BBCA]: { price: "9500", currency: "IDR" },
      [XETR]: { price: "110", currency: "EUR" },
      [GOLD]: { price: "1100000", currency: "IDR" },
      [BOND]: { price: "100000", currency: "IDR" },
    },
    displayCurrency: "IDR",
    fx,
    cashCounted: true,
  });
}

// Total display-currency exposure: 950 000 + 17 600 000 + 5 500 000 + 5 000 000 + 500 000
const TOTAL = 29_550_000;
const TOLERANCE_IDR = 10; // ±10 IDR acceptable for decimal arithmetic

// ---------------------------------------------------------------------------
// allocationBreakdown — basic structure
// ---------------------------------------------------------------------------

describe("allocationBreakdown — structure", () => {
  it("returns all eight top-level keys", () => {
    const result = allocationBreakdown(makeSummary(), instruments);

    expect(result.byAssetClass).toBeInstanceOf(Array);
    expect(result.byCurrency).toBeInstanceOf(Array);
    expect(result.byRegion).toBeInstanceOf(Array);
    expect(result.byCountry).toBeInstanceOf(Array);
    expect(result.bySector).toBeInstanceOf(Array);
    expect(result.byIndustry).toBeInstanceOf(Array);
    expect(result.topHoldings).toBeInstanceOf(Array);
    expect(result.concentration).toBeDefined();
  });

  it("byAssetClass includes a 'cash' slice when cashTracked", () => {
    const keys = allocationBreakdown(makeSummary(), instruments).byAssetClass.map((s) => s.key);
    expect(keys).toContain("cash");
  });

  it("bySector does NOT include a 'cash' slice (cash has no sector)", () => {
    const keys = allocationBreakdown(makeSummary(), instruments).bySector.map((s) => s.key);
    expect(keys).not.toContain("cash");
  });

  it("all dimensions are sorted descending by pct", () => {
    const { byAssetClass, byCurrency, byRegion, byCountry, bySector, byIndustry } =
      allocationBreakdown(makeSummary(), instruments);
    const isDesc = (arr: { pct: number }[]) =>
      arr.every((s, i) => i === 0 || arr[i - 1].pct >= s.pct);
    expect(isDesc(byAssetClass)).toBe(true);
    expect(isDesc(byCurrency)).toBe(true);
    expect(isDesc(byRegion)).toBe(true);
    expect(isDesc(byCountry)).toBe(true);
    expect(isDesc(bySector)).toBe(true);
    expect(isDesc(byIndustry)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — consistency guards
// ---------------------------------------------------------------------------

describe("allocationBreakdown — value consistency", () => {
  it("byAssetClass slice values sum to total exposure", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    const sliceTotal = result.byAssetClass.reduce((s, sl) => s + Number(sl.value), 0);
    expect(Math.abs(sliceTotal - TOTAL)).toBeLessThan(TOLERANCE_IDR);
  });

  it("byRegion slice values sum to total exposure", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    const sliceTotal = result.byRegion.reduce((s, sl) => s + Number(sl.value), 0);
    expect(Math.abs(sliceTotal - TOTAL)).toBeLessThan(TOLERANCE_IDR);
  });

  it("byCurrency slice values sum to total exposure", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    const sliceTotal = result.byCurrency.reduce((s, sl) => s + Number(sl.value), 0);
    expect(Math.abs(sliceTotal - TOTAL)).toBeLessThan(TOLERANCE_IDR);
  });

  it("byAssetClass pcts sum to ~100", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    const pctTotal = result.byAssetClass.reduce((s, sl) => s + sl.pct, 0);
    expect(pctTotal).toBeCloseTo(100, 1);
  });

  it("byCurrency pcts sum to ~100", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    const pctTotal = result.byCurrency.reduce((s, sl) => s + sl.pct, 0);
    expect(pctTotal).toBeCloseTo(100, 1);
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — asset class dimension
// ---------------------------------------------------------------------------

describe("allocationBreakdown — byAssetClass", () => {
  it("contains equity, gold, bond, and cash keys", () => {
    const keys = allocationBreakdown(makeSummary(), instruments).byAssetClass.map((s) => s.key);
    expect(keys).toContain("equity");
    expect(keys).toContain("gold");
    expect(keys).toContain("bond");
    expect(keys).toContain("cash");
  });

  it("equity total = BBCA (950 000) + XETR (17 600 000) = 18 550 000 IDR", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    const equity = result.byAssetClass.find((s) => s.key === "equity");
    expect(equity).toBeDefined();
    expect(Math.abs(Number(equity!.value) - 18_550_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("gold total = 5 × 1 100 000 = 5 500 000 IDR", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    const gold = result.byAssetClass.find((s) => s.key === "gold");
    expect(gold).toBeDefined();
    expect(Math.abs(Number(gold!.value) - 5_500_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("cash total = 500 000 IDR", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    const cash = result.byAssetClass.find((s) => s.key === "cash");
    expect(cash).toBeDefined();
    expect(Math.abs(Number(cash!.value) - 500_000)).toBeLessThan(TOLERANCE_IDR);
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — region dimension
// ---------------------------------------------------------------------------

describe("allocationBreakdown — byRegion", () => {
  it("IDX and BEI (+ IDR cash) → Asia ≈ 6 450 000 IDR", () => {
    // BBCA 950000 + BOND 5000000 + IDR cash 500000 = 6 450 000
    const id = allocationBreakdown(makeSummary(), instruments).byRegion.find(
      (s) => s.key === "Asia",
    );
    expect(id).toBeDefined();
    expect(Math.abs(Number(id!.value) - 6_450_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("XETRA → Europe ≈ 17 600 000 IDR", () => {
    const eu = allocationBreakdown(makeSummary(), instruments).byRegion.find(
      (s) => s.key === "Europe",
    );
    expect(eu).toBeDefined();
    expect(Math.abs(Number(eu!.value) - 17_600_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("XAU → Other ≈ 5 500 000 IDR", () => {
    const commodity = allocationBreakdown(makeSummary(), instruments).byRegion.find(
      (s) => s.key === "Other",
    );
    expect(commodity).toBeDefined();
    expect(Math.abs(Number(commodity!.value) - 5_500_000)).toBeLessThan(TOLERANCE_IDR);
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — one region vocabulary (#1025)
// ---------------------------------------------------------------------------

describe("allocationBreakdown — one region vocabulary", () => {
  const NYSE = "inst-nyse"; // US listing, USD
  const TSX = "inst-tsx"; // Canadian listing, CAD
  const CW = "inst-cw"; // ETF with partial countryWeights

  /** USD display currency with every rate 1:1 so values are easy to read. */
  function usdSummary(
    txns: CoreTransaction[],
    prices: Record<string, { price: string; currency: string }>,
  ) {
    return summarizePortfolio({
      transactions: txns,
      prices,
      displayCurrency: "USD",
      cashCounted: true,
      fx: () => "1",
    });
  }

  const naSlices = (r: ReturnType<typeof allocationBreakdown>) =>
    r.byRegion.filter((s) => s.key === "North America");

  it("a US and a Canadian listing produce one North America slice", () => {
    const summary = usdSummary(
      [
        tx({ instrumentId: null, type: "deposit", price: "100", currency: "USD" }),
        tx({ instrumentId: null, type: "deposit", price: "50", currency: "CAD" }),
        tx({ instrumentId: NYSE, price: "100", currency: "USD" }),
        tx({ instrumentId: TSX, price: "50", currency: "CAD" }),
      ],
      { [NYSE]: { price: "100", currency: "USD" }, [TSX]: { price: "50", currency: "CAD" } },
    );
    const result = allocationBreakdown(summary, {
      [NYSE]: { assetClass: "equity", market: "NYSE" },
      [TSX]: { assetClass: "equity", market: "TSX" },
    });
    expect(result.byRegion.map((s) => s.key)).toEqual(["North America"]);
    expect(naSlices(result)).toHaveLength(1);
    expect(Number(naSlices(result)[0]!.value)).toBe(150);
  });

  it("countryWeights and the listing-venue remainder merge into one bucket", () => {
    const summary = usdSummary(
      [
        tx({ instrumentId: null, type: "deposit", price: "100", currency: "USD" }),
        tx({ instrumentId: CW, price: "100", currency: "USD" }),
      ],
      { [CW]: { price: "100", currency: "USD" } },
    );
    const result = allocationBreakdown(summary, {
      // 70% via countryWeights ("North America"), 30% via the NYSE listing venue.
      [CW]: { assetClass: "etf", market: "NYSE", countryWeights: { "United States": 0.7 } },
    });
    expect(result.byRegion.map((s) => s.key)).toEqual(["North America"]);
    expect(Math.abs(Number(naSlices(result)[0]!.value) - 100)).toBeLessThan(1e-9);
  });

  it("cash by currency merges with holdings by market", () => {
    const summary = usdSummary(
      [
        tx({ instrumentId: null, type: "deposit", price: "150", currency: "USD" }),
        tx({ instrumentId: NYSE, price: "100", currency: "USD" }),
        tx({ instrumentId: null, type: "deposit", price: "20", currency: "CAD" }),
        tx({ instrumentId: null, type: "deposit", price: "30", currency: "GBP" }),
        tx({ instrumentId: XETR, price: "10", currency: "EUR" }),
        tx({ instrumentId: null, type: "deposit", price: "10", currency: "EUR" }),
      ],
      { [NYSE]: { price: "100", currency: "USD" }, [XETR]: { price: "10", currency: "EUR" } },
    );
    const result = allocationBreakdown(summary, {
      [NYSE]: { assetClass: "equity", market: "NYSE" },
      [XETR]: { assetClass: "equity", market: "XETRA" },
    });
    // NYSE 100 + USD cash 50 + CAD cash 20; XETRA 10 + GBP cash 30.
    expect(result.byRegion.map((s) => [s.key, Number(s.value)])).toEqual([
      ["North America", 170],
      ["Europe", 40],
    ]);
  });

  it("maps every market and currency to a region name, never a code", () => {
    const names = new Set(["North America", "Latin America", "Europe", "Africa & ME", "Asia"]);
    for (const m of [
      "IDX",
      "BEI",
      "XETRA",
      "AMS",
      "NYSE",
      "NASDAQ",
      "TSX",
      "ASX",
      "SGX",
      "HKG",
      "TYO",
    ]) {
      expect(names.has(marketToRegion(m))).toBe(true);
    }
    for (const c of ["IDR", "EUR", "USD", "GBP", "CHF", "CAD", "AUD", "SGD", "HKD", "JPY", "CNY"]) {
      expect(names.has(currencyToRegion(c))).toBe(true);
    }
    expect(marketToRegion("XAU")).toBe("Other");
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — sector dimension
// ---------------------------------------------------------------------------

describe("allocationBreakdown — bySector", () => {
  it("GOLD and BOND (sector: null) → 'uncategorized' bucket ≈ 10 500 000 IDR", () => {
    const unc = allocationBreakdown(makeSummary(), instruments).bySector.find(
      (s) => s.key === "uncategorized",
    );
    expect(unc).toBeDefined();
    // 5 500 000 (GOLD) + 5 000 000 (BOND) = 10 500 000
    expect(Math.abs(Number(unc!.value) - 10_500_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("Financials sector ≈ 950 000 IDR (BBCA)", () => {
    const fin = allocationBreakdown(makeSummary(), instruments).bySector.find(
      (s) => s.key === "Financials",
    );
    expect(fin).toBeDefined();
    expect(Math.abs(Number(fin!.value) - 950_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("Technology sector ≈ 17 600 000 IDR (XETR)", () => {
    const tech = allocationBreakdown(makeSummary(), instruments).bySector.find(
      (s) => s.key === "Technology",
    );
    expect(tech).toBeDefined();
    expect(Math.abs(Number(tech!.value) - 17_600_000)).toBeLessThan(TOLERANCE_IDR);
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — ETF proportional look-through
// ---------------------------------------------------------------------------

describe("allocationBreakdown — ETF sectorWeights look-through", () => {
  /**
   * ETF with value = 10 000 IDR, weights: Technology 60%, Financials 30%,
   * remainder 10% → "Other".
   * fx: 1 USD = 16 000 IDR (same as EUR for simplicity in this isolated test).
   */
  const ETF_WEIGHT_INSTRUMENTS: Record<string, AllocationInstrumentMeta> = {
    [ETF]: {
      assetClass: "etf",
      market: "US",
      sector: null,
      sectorWeights: { Technology: 0.6, Financials: 0.3 }, // sum = 0.9 → 0.1 remainder
      name: "SP500 ETF",
    },
  };

  function makeEtfSummary(): PortfolioSummary {
    return summarizePortfolio({
      transactions: [
        // Deposit then buy ETF so cash = 0
        {
          instrumentId: null,
          type: "deposit",
          price: "1",
          quantity: "1",
          fees: "0",
          currency: "IDR",
          executedAt: new Date("2026-01-01"),
        },
        {
          instrumentId: ETF,
          type: "buy",
          price: "1",
          quantity: "1",
          fees: "0",
          currency: "IDR",
          executedAt: new Date("2026-01-01"),
        },
      ],
      prices: { [ETF]: { price: "10000", currency: "IDR" } },
      displayCurrency: "IDR",
      cashCounted: true,
      fxRate: (_f, _t) => "1",
    });
  }

  it("Technology slice ≈ 6 000 IDR (60% of 10 000)", () => {
    const result = allocationBreakdown(makeEtfSummary(), ETF_WEIGHT_INSTRUMENTS);
    const tech = result.bySector.find((s) => s.key === "Technology");
    expect(tech).toBeDefined();
    expect(Math.abs(Number(tech!.value) - 6_000)).toBeLessThan(1);
  });

  it("Financials slice ≈ 3 000 IDR (30% of 10 000)", () => {
    const result = allocationBreakdown(makeEtfSummary(), ETF_WEIGHT_INSTRUMENTS);
    const fin = result.bySector.find((s) => s.key === "Financials");
    expect(fin).toBeDefined();
    expect(Math.abs(Number(fin!.value) - 3_000)).toBeLessThan(1);
  });

  it("'Other' remainder slice ≈ 1 000 IDR (10% gap)", () => {
    const result = allocationBreakdown(makeEtfSummary(), ETF_WEIGHT_INSTRUMENTS);
    const other = result.bySector.find((s) => s.key === "Other");
    expect(other).toBeDefined();
    expect(Math.abs(Number(other!.value) - 1_000)).toBeLessThan(1);
  });

  it("sector slices reconcile: Technology + Financials + Other = total holding value", () => {
    const result = allocationBreakdown(makeEtfSummary(), ETF_WEIGHT_INSTRUMENTS);
    const total = result.bySector.reduce((acc, s) => acc + Number(s.value), 0);
    // ETF market value is 10 000; allow tiny floating-point rounding
    expect(Math.abs(total - 10_000)).toBeLessThan(0.01);
  });

  it("ETF with weights summing to exactly 1 produces no 'Other' bucket", () => {
    const exactInst: Record<string, AllocationInstrumentMeta> = {
      [ETF]: {
        assetClass: "etf",
        market: "US",
        sectorWeights: { Technology: 0.5, Financials: 0.5 },
      },
    };
    const result = allocationBreakdown(makeEtfSummary(), exactInst);
    expect(result.bySector.find((s) => s.key === "Other")).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// normalizeSector
// ---------------------------------------------------------------------------

describe("normalizeSector", () => {
  it("normalizes known ETF alias 'Financial Services' → 'Financials'", () => {
    expect(normalizeSector("Financial Services")).toBe("Financials");
  });

  it("normalizes 'Consumer Defensive' → 'Consumer Staples'", () => {
    expect(normalizeSector("Consumer Defensive")).toBe("Consumer Staples");
  });

  it("normalizes 'Consumer Cyclical' → 'Consumer Discretionary'", () => {
    expect(normalizeSector("Consumer Cyclical")).toBe("Consumer Discretionary");
  });

  it("normalizes 'Healthcare' → 'Health Care'", () => {
    expect(normalizeSector("Healthcare")).toBe("Health Care");
  });

  it("passes through unknown sector names unchanged", () => {
    expect(normalizeSector("Technology")).toBe("Technology");
    expect(normalizeSector("Energy")).toBe("Energy");
  });

  it("ETF 'Financial Services' and stock 'Financials' land in the same bucket", () => {
    // If an ETF has 'Financial Services' and a stock has 'Financials', they should
    // aggregate together after normalization.
    expect(normalizeSector("Financial Services")).toBe(normalizeSector("Financials"));
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — currency dimension
// ---------------------------------------------------------------------------

describe("allocationBreakdown — byCurrency", () => {
  it("IDR exposure = holdings priced in IDR + IDR cash ≈ 11 950 000", () => {
    // BBCA 950000 + GOLD 5500000 + BOND 5000000 + 500000 cash = 11 950 000
    const idr = allocationBreakdown(makeSummary(), instruments).byCurrency.find(
      (s) => s.key === "IDR",
    );
    expect(idr).toBeDefined();
    expect(Math.abs(Number(idr!.value) - 11_950_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("EUR exposure ≈ 17 600 000 IDR (XETR only, EUR cash = 0)", () => {
    const eur = allocationBreakdown(makeSummary(), instruments).byCurrency.find(
      (s) => s.key === "EUR",
    );
    expect(eur).toBeDefined();
    expect(Math.abs(Number(eur!.value) - 17_600_000)).toBeLessThan(TOLERANCE_IDR);
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — Map<id, meta> input
// ---------------------------------------------------------------------------

describe("allocationBreakdown — Map input", () => {
  it("accepts a Map<string, meta> and produces identical results to a Record", () => {
    const summary = makeSummary();
    const mapInst = new Map(Object.entries(instruments));
    const recordResult = allocationBreakdown(summary, instruments);
    const mapResult = allocationBreakdown(summary, mapInst);

    expect(mapResult.byAssetClass.map((s) => s.key)).toEqual(
      recordResult.byAssetClass.map((s) => s.key),
    );
    expect(mapResult.byAssetClass.map((s) => s.pct)).toEqual(
      recordResult.byAssetClass.map((s) => s.pct),
    );
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — missing instrument metadata
// ---------------------------------------------------------------------------

describe("allocationBreakdown — missing metadata graceful fallback", () => {
  it("unknown instrument → 'unknown' asset class, 'uncategorized' sector, 'Other' region", () => {
    const summary = makeSummary();
    const result = allocationBreakdown(summary, {}); // no metadata at all
    const assetKeys = result.byAssetClass.map((s) => s.key);
    expect(assetKeys).toContain("unknown");
    expect(result.bySector.find((s) => s.key === "uncategorized")).toBeDefined();
    expect(result.byRegion.find((s) => s.key === "Other")).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — unpriced holdings excluded
// ---------------------------------------------------------------------------

describe("allocationBreakdown — unpriced holdings", () => {
  it("holding without a price is valued at cost basis, not excluded (issue #744)", () => {
    const summary = summarizePortfolio({
      transactions: [
        tx({ instrumentId: BBCA, type: "buy", quantity: "100", price: "9000", currency: "IDR" }),
        tx({ instrumentId: null, type: "deposit", price: "9000", quantity: "1", currency: "IDR" }),
      ],
      prices: {}, // no prices → BBCA has no market price, valued at cost (900,000 IDR)
      displayCurrency: "IDR",
      cashCounted: true,
    });
    const result = allocationBreakdown(summary, instruments);
    // BBCA still shows up, at cost — dropping it would understate net worth by its
    // whole cost basis, which is exactly the artifact #744 fixed.
    expect(result.byAssetClass.map((s) => s.key)).toContain("equity");
    const equity = result.byAssetClass.find((s) => s.key === "equity")!;
    expect(equity.value).toBe("900000"); // 100 × 9000 cost basis
    expect(result.topHoldings).toHaveLength(1);
    expect(result.topHoldings[0]!.instrumentId).toBe(BBCA);
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — empty portfolio
// ---------------------------------------------------------------------------

describe("allocationBreakdown — empty portfolio", () => {
  it("returns empty slices and zeroed concentration for an empty summary", () => {
    const empty = summarizePortfolio({ transactions: [], prices: {}, displayCurrency: "IDR" });
    const result = allocationBreakdown(empty, {});

    expect(result.byAssetClass).toHaveLength(0);
    expect(result.byCurrency).toHaveLength(0);
    expect(result.byRegion).toHaveLength(0);
    expect(result.byCountry).toHaveLength(0);
    expect(result.bySector).toHaveLength(0);
    expect(result.byIndustry).toHaveLength(0);
    expect(result.topHoldings).toHaveLength(0);
    expect(result.concentration.hhi).toBe(0);
    expect(result.concentration.label).toBe("diversified");
  });
});

// ---------------------------------------------------------------------------
// concentration
// ---------------------------------------------------------------------------

describe("concentration", () => {
  const h = (pct: number): TopHolding => ({
    instrumentId: "x",
    value: String(pct * 100),
    pct,
  });

  it("single holding at 100% → HHI 10 000, concentrated", () => {
    const c = concentration([h(100)]);
    expect(c.hhi).toBe(10000);
    expect(c.label).toBe("concentrated");
    expect(c.top1Pct).toBe(100);
    expect(c.top5Pct).toBe(100);
  });

  it("10 equal holdings at 10% → HHI 1 000, diversified", () => {
    const c = concentration(Array.from({ length: 10 }, () => h(10)));
    expect(c.hhi).toBe(1000);
    expect(c.label).toBe("diversified");
    expect(c.top5Pct).toBe(50);
  });

  it("2 equal holdings at 50% → HHI 5 000, concentrated", () => {
    const c = concentration([h(50), h(50)]);
    expect(c.hhi).toBe(5000);
    expect(c.label).toBe("concentrated");
  });

  it("6 equal holdings at ~16.67% → HHI ~1 667, moderate", () => {
    const c = concentration(Array.from({ length: 6 }, () => h(100 / 6)));
    expect(c.hhi).toBeGreaterThanOrEqual(1500);
    expect(c.hhi).toBeLessThan(2500);
    expect(c.label).toBe("moderate");
  });

  it("empty list → HHI 0, diversified, all pcts 0", () => {
    const c = concentration([]);
    expect(c.hhi).toBe(0);
    expect(c.label).toBe("diversified");
    expect(c.top1Pct).toBe(0);
    expect(c.top5Pct).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// countryToRegion
// ---------------------------------------------------------------------------

describe("countryToRegion", () => {
  it("maps United States to North America", () => {
    expect(countryToRegion("United States")).toBe("North America");
  });

  it("maps Germany to Europe", () => {
    expect(countryToRegion("Germany")).toBe("Europe");
  });

  it("maps Japan to Asia", () => {
    expect(countryToRegion("Japan")).toBe("Asia");
  });

  it("maps unknown country to Other", () => {
    expect(countryToRegion("Atlantis")).toBe("Other");
  });
});

// ---------------------------------------------------------------------------
// marketToRegion
// ---------------------------------------------------------------------------

describe("marketToRegion", () => {
  it("maps IDX to Asia", () => {
    expect(marketToRegion("IDX")).toBe("Asia");
  });

  it("is case-insensitive", () => {
    expect(marketToRegion("xetra")).toBe("Europe");
  });

  it("maps unknown market to Other", () => {
    expect(marketToRegion("UNKNOWN")).toBe("Other");
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — ETF countryWeights look-through
// ---------------------------------------------------------------------------

describe("allocationBreakdown — ETF countryWeights look-through", () => {
  const ETF_CW = "inst-etf-cw";

  function makeEtfCwSummary(): PortfolioSummary {
    return summarizePortfolio({
      transactions: [
        {
          instrumentId: null,
          type: "deposit",
          price: "1",
          quantity: "1",
          fees: "0",
          currency: "USD",
          executedAt: new Date("2026-01-01"),
        },
        {
          instrumentId: ETF_CW,
          type: "buy",
          price: "1",
          quantity: "1",
          fees: "0",
          currency: "USD",
          executedAt: new Date("2026-01-01"),
        },
      ],
      prices: { [ETF_CW]: { price: "10000", currency: "USD" } },
      displayCurrency: "USD",
      cashCounted: true,
      fxRate: (_f, _t) => "1",
    });
  }

  it("decomposes ETF countryWeights into region breakdown", () => {
    const inst: Record<string, AllocationInstrumentMeta> = {
      [ETF_CW]: {
        assetClass: "etf",
        market: "XETRA",
        countryWeights: { "United States": 0.6, Germany: 0.2, Japan: 0.1 },
      },
    };
    const result = allocationBreakdown(makeEtfCwSummary(), inst);

    // US → North America: 6000, Germany → Europe: 2000, Japan → Asia: 1000; the 10%
    // remainder goes to the XETRA listing venue, which is also Europe: 2000 + 1000.
    const na = result.byRegion.find((s) => s.key === "North America");
    expect(na).toBeDefined();
    expect(Math.abs(Number(na!.value) - 6000)).toBeLessThan(1);

    const eu = result.byRegion.find((s) => s.key === "Europe");
    expect(eu).toBeDefined();
    expect(Math.abs(Number(eu!.value) - 3000)).toBeLessThan(1);

    const asia = result.byRegion.find((s) => s.key === "Asia");
    expect(asia).toBeDefined();
    expect(Math.abs(Number(asia!.value) - 1000)).toBeLessThan(1);
  });

  it("adds remainder to listing venue region when countryWeights < 1", () => {
    const inst: Record<string, AllocationInstrumentMeta> = {
      [ETF_CW]: {
        assetClass: "etf",
        market: "XETRA",
        countryWeights: { "United States": 0.7 },
      },
    };
    const result = allocationBreakdown(makeEtfCwSummary(), inst);

    // 70% US → North America = 7000, 30% remainder → Europe (XETRA listing venue)
    const na = result.byRegion.find((s) => s.key === "North America");
    expect(na).toBeDefined();
    expect(Math.abs(Number(na!.value) - 7000)).toBeLessThan(1);

    const eu = result.byRegion.find((s) => s.key === "Europe");
    expect(eu).toBeDefined();
    expect(Math.abs(Number(eu!.value) - 3000)).toBeLessThan(1);
  });

  it("region values sum to total when using countryWeights", () => {
    const inst: Record<string, AllocationInstrumentMeta> = {
      [ETF_CW]: {
        assetClass: "etf",
        market: "XETRA",
        countryWeights: { "United States": 0.5, Germany: 0.3 },
      },
    };
    const result = allocationBreakdown(makeEtfCwSummary(), inst);
    const regionTotal = result.byRegion.reduce((acc, s) => acc + Number(s.value), 0);
    expect(Math.abs(regionTotal - 10000)).toBeLessThan(0.01);
  });

  it("ETF with empty countryWeights falls back to listing venue", () => {
    const inst: Record<string, AllocationInstrumentMeta> = {
      [ETF_CW]: {
        assetClass: "etf",
        market: "XETRA",
        countryWeights: {},
      },
    };
    const result = allocationBreakdown(makeEtfCwSummary(), inst);
    const eu = result.byRegion.find((s) => s.key === "Europe");
    expect(eu).toBeDefined();
    expect(Math.abs(Number(eu!.value) - 10000)).toBeLessThan(1);
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — byCountry dimension
// ---------------------------------------------------------------------------

describe("allocationBreakdown — byCountry", () => {
  it("ETF countryWeights are decomposed into byCountry slices", () => {
    const inst: Record<string, AllocationInstrumentMeta> = {
      [ETF]: {
        assetClass: "etf",
        market: "US",
        countryWeights: { "United States": 0.6, Germany: 0.25, Japan: 0.15 },
      },
    };
    const summary = summarizePortfolio({
      transactions: [
        {
          instrumentId: null,
          type: "deposit",
          price: "1",
          quantity: "1",
          fees: "0",
          currency: "USD",
          executedAt: new Date("2026-01-01"),
        },
        {
          instrumentId: ETF,
          type: "buy",
          price: "1",
          quantity: "1",
          fees: "0",
          currency: "USD",
          executedAt: new Date("2026-01-01"),
        },
      ],
      prices: { [ETF]: { price: "10000", currency: "USD" } },
      displayCurrency: "USD",
      cashCounted: true,
      fxRate: (_f: string, _t: string) => "1",
    });
    const result = allocationBreakdown(summary, inst);

    const us = result.byCountry.find((s) => s.key === "United States");
    expect(us).toBeDefined();
    expect(Math.abs(Number(us!.value) - 6000)).toBeLessThan(1);

    const de = result.byCountry.find((s) => s.key === "Germany");
    expect(de).toBeDefined();
    expect(Math.abs(Number(de!.value) - 2500)).toBeLessThan(1);

    const jp = result.byCountry.find((s) => s.key === "Japan");
    expect(jp).toBeDefined();
    expect(Math.abs(Number(jp!.value) - 1500)).toBeLessThan(1);
  });

  it("equity with country field uses country, not market", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    // BBCA has no country field → falls back to market "IDX"
    const id = result.byCountry.find((s) => s.key === "IDX");
    expect(id).toBeDefined();
    expect(Math.abs(Number(id!.value) - 950_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("equity with explicit country field uses it", () => {
    const instWithCountry: Record<string, AllocationInstrumentMeta> = {
      ...instruments,
      [BBCA]: {
        ...instruments[BBCA],
        country: "Indonesia",
      },
    };
    const result = allocationBreakdown(makeSummary(), instWithCountry);
    const id = result.byCountry.find((s) => s.key === "Indonesia");
    expect(id).toBeDefined();
    expect(Math.abs(Number(id!.value) - 950_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("byCountry values sum to total exposure minus cash", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    const countryTotal = result.byCountry.reduce((s, sl) => s + Number(sl.value), 0);
    // Cash has no country, so total = TOTAL - cash (500 000)
    expect(Math.abs(countryTotal - (TOTAL - 500_000))).toBeLessThan(TOLERANCE_IDR);
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — byIndustry dimension
// ---------------------------------------------------------------------------

describe("allocationBreakdown — byIndustry", () => {
  it("equity with industry field is categorized", () => {
    const instWithIndustry: Record<string, AllocationInstrumentMeta> = {
      [BBCA]: {
        assetClass: "equity",
        market: "IDX",
        sector: "Financials",
        industry: "Banking",
        name: "Bank Central Asia",
      },
      [XETR]: {
        assetClass: "equity",
        market: "XETRA",
        sector: "Technology",
        industry: "Software",
        name: "SAP SE",
      },
      [GOLD]: { assetClass: "gold", market: "XAU", sector: null, name: "Gold" },
      [BOND]: { assetClass: "bond", market: "BEI", sector: null, name: "ORI023" },
    };
    const result = allocationBreakdown(makeSummary(), instWithIndustry);
    const banking = result.byIndustry.find((s) => s.key === "Banking");
    expect(banking).toBeDefined();
    expect(Math.abs(Number(banking!.value) - 950_000)).toBeLessThan(TOLERANCE_IDR);

    const sw = result.byIndustry.find((s) => s.key === "Software");
    expect(sw).toBeDefined();
    expect(Math.abs(Number(sw!.value) - 17_600_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("ETFs are 'uncategorized' (no look-through)", () => {
    const inst: Record<string, AllocationInstrumentMeta> = {
      [ETF]: {
        assetClass: "etf",
        market: "US",
        sectorWeights: { Technology: 0.6, Financials: 0.3 },
        name: "SP500 ETF",
      },
    };
    const summary = summarizePortfolio({
      transactions: [
        {
          instrumentId: null,
          type: "deposit",
          price: "1",
          quantity: "1",
          fees: "0",
          currency: "IDR",
          executedAt: new Date("2026-01-01"),
        },
        {
          instrumentId: ETF,
          type: "buy",
          price: "1",
          quantity: "1",
          fees: "0",
          currency: "IDR",
          executedAt: new Date("2026-01-01"),
        },
      ],
      prices: { [ETF]: { price: "10000", currency: "IDR" } },
      displayCurrency: "IDR",
      cashCounted: true,
      fxRate: (_f: string, _t: string) => "1",
    });
    const result = allocationBreakdown(summary, inst);
    const unc = result.byIndustry.find((s) => s.key === "uncategorized");
    expect(unc).toBeDefined();
    expect(Math.abs(Number(unc!.value) - 10_000)).toBeLessThan(1);
  });

  it("equity without industry field → 'uncategorized'", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    // None of the test equities have an industry field
    const unc = result.byIndustry.find((s) => s.key === "uncategorized");
    expect(unc).toBeDefined();
    // BBCA 950000 + XETR 17600000 + GOLD 5500000 + BOND 5000000 = 29050000
    expect(Math.abs(Number(unc!.value) - 29_050_000)).toBeLessThan(TOLERANCE_IDR);
  });

  it("byIndustry values sum to total exposure (no cash)", () => {
    const instWithIndustry: Record<string, AllocationInstrumentMeta> = {
      [BBCA]: {
        assetClass: "equity",
        market: "IDX",
        sector: "Financials",
        industry: "Banking",
        name: "Bank Central Asia",
      },
      [XETR]: {
        assetClass: "equity",
        market: "XETRA",
        sector: "Technology",
        industry: "Software",
        name: "SAP SE",
      },
      [GOLD]: { assetClass: "gold", market: "XAU", sector: null, name: "Gold" },
      [BOND]: { assetClass: "bond", market: "BEI", sector: null, name: "ORI023" },
    };
    const result = allocationBreakdown(makeSummary(), instWithIndustry);
    const industryTotal = result.byIndustry.reduce((s, sl) => s + Number(sl.value), 0);
    // Cash has no industry, so total = TOTAL - cash (500000)
    expect(Math.abs(industryTotal - (TOTAL - 500_000))).toBeLessThan(TOLERANCE_IDR);
  });
});

// ---------------------------------------------------------------------------
// allocationBreakdown — at-cost holdings are not double-counted as cash (audit B7)
// ---------------------------------------------------------------------------

describe("allocationBreakdown — at-cost holdings (audit B7)", () => {
  it("one unpriced holding, no cash → cash slice is 0 and slices sum to total", () => {
    const summary = summarizePortfolio({
      transactions: [
        tx({ instrumentId: XETR, type: "buy", quantity: "10", price: "100", currency: "EUR" }),
      ],
      prices: {},
      displayCurrency: "EUR",
      fx,
      cashCounted: true,
    });
    expect(summary.holdings[0]?.valuedAtCost).toBe(true);

    const result = allocationBreakdown(summary, instruments);
    expect(result.byAssetClass.find((s) => s.key === "cash")).toBeUndefined();
    const assetTotal = result.byAssetClass.reduce((s, sl) => s + Number(sl.value), 0);
    const regionTotal = result.byRegion.reduce((s, sl) => s + Number(sl.value), 0);
    expect(assetTotal).toBeCloseTo(1000, 6);
    expect(regionTotal).toBeCloseTo(1000, 6);
    expect(result.byAssetClass.reduce((s, sl) => s + sl.pct, 0)).toBeCloseTo(100, 1);
  });

  it("at-cost holding in a foreign cost currency is attributed to that currency", () => {
    const summary = summarizePortfolio({
      transactions: [
        tx({ instrumentId: null, type: "deposit", price: "2000", currency: "EUR" }),
        tx({ instrumentId: XETR, type: "buy", quantity: "10", price: "100", currency: "EUR" }),
      ],
      prices: {},
      displayCurrency: "IDR",
      fx,
      cashCounted: true,
    });
    const result = allocationBreakdown(summary, instruments);
    // 1,000 EUR at cost + 1,000 EUR cash, both × 16,000 → cash slice is exactly the cash.
    const cash = result.byAssetClass.find((s) => s.key === "cash");
    expect(Number(cash?.value)).toBeCloseTo(16_000_000, 0);
    const assetTotal = result.byAssetClass.reduce((s, sl) => s + Number(sl.value), 0);
    expect(assetTotal).toBeCloseTo(32_000_000, 0);
  });
});

describe("allocationBreakdown — merged at-cost row with mixed cost currencies (#1302)", () => {
  it("is not booked a second time as cash", () => {
    const depot = (currency: string) =>
      summarizePortfolio({
        transactions: [
          tx({ instrumentId: XETR, type: "buy", quantity: "10", price: "100", currency }),
        ],
        prices: {},
        displayCurrency: "EUR",
        fx: () => "1",
        cashCounted: true,
      });
    const merged = aggregatePortfolios([depot("EUR"), depot("USD")], "EUR");
    const row = merged.holdings[0]!;
    expect(row.costCurrencyMixed).toBe(true);
    expect(row.valuedAtCost).toBe(true);

    const result = allocationBreakdown(merged, instruments);
    expect(result.byAssetClass.find((s) => s.key === "cash")).toBeUndefined();
    const assetTotal = result.byAssetClass.reduce((s, sl) => s + Number(sl.value), 0);
    expect(assetTotal).toBeCloseTo(2000, 6);
    expect(result.byAssetClass.reduce((s, sl) => s + sl.pct, 0)).toBeCloseTo(100, 1);
  });

  it("attributes the cash alongside the mixed row to its own currency", () => {
    const eur = summarizePortfolio({
      transactions: [
        tx({ type: "deposit", instrumentId: null, quantity: "1", price: "2000", currency: "EUR" }),
        tx({ instrumentId: XETR, type: "buy", quantity: "10", price: "100", currency: "EUR" }),
      ],
      prices: {},
      displayCurrency: "EUR",
      fx: () => "1",
      cashCounted: true,
    });
    const usd = summarizePortfolio({
      transactions: [
        tx({ instrumentId: XETR, type: "buy", quantity: "10", price: "100", currency: "USD" }),
      ],
      prices: {},
      displayCurrency: "EUR",
      fx: () => "1",
      cashCounted: true,
    });
    const merged = aggregatePortfolios([eur, usd], "EUR");
    expect(merged.holdings[0]!.costCurrencyMixed).toBe(true);
    const cashEur = Number(merged.cashDisplay.EUR ?? 0);
    const result = allocationBreakdown(merged, instruments);
    const cash = result.byAssetClass.find((s) => s.key === "cash");
    expect(Number(cash?.value ?? 0)).toBeCloseTo(cashEur, 6);
    const na = result.byRegion.find((s) => s.key === "North America");
    expect(Number(na?.value ?? 0)).toBe(0);
  });

  it("does not book the at-cost depot's value as cash beside a priced depot (partial at cost)", () => {
    const priced = summarizePortfolio({
      transactions: [
        tx({ instrumentId: XETR, type: "buy", quantity: "10", price: "100", currency: "EUR" }),
      ],
      prices: { [XETR]: { price: "110", currency: "EUR" } },
      displayCurrency: "EUR",
      fx: () => "1",
      cashCounted: true,
    });
    const atCost = summarizePortfolio({
      transactions: [
        tx({ instrumentId: XETR, type: "buy", quantity: "10", price: "100", currency: "USD" }),
      ],
      prices: {},
      displayCurrency: "EUR",
      fx: () => "1",
      cashCounted: true,
    });
    const merged = aggregatePortfolios([priced, atCost], "EUR");
    expect(merged.holdings[0]!.costCurrencyMixed).toBe(true);

    const result = allocationBreakdown(merged, instruments);
    expect(result.byAssetClass.find((s) => s.key === "cash")).toBeUndefined();
    const assetTotal = result.byAssetClass.reduce((s, sl) => s + Number(sl.value), 0);
    expect(assetTotal).toBeCloseTo(2100, 6);
  });
});

describe("allocationBreakdown — negative cash (#1750)", () => {
  const meta: Record<string, AllocationInstrumentMeta> = {
    [XETR]: { assetClass: "equity", market: "XETRA", sector: "Technology" },
    [BOND]: { assetClass: "bond", market: "XETRA" },
  };
  const eur = (p: Parameters<typeof tx>[0]) => tx({ currency: "EUR", ...p });
  const value = (transactions: CoreTransaction[]) =>
    summarizePortfolio({
      transactions,
      prices: {
        [XETR]: { price: "100", currency: "EUR" },
        [BOND]: { price: "100", currency: "EUR" },
      },
      displayCurrency: "EUR",
      fx,
      cashCounted: true,
    });
  const deposit = eur({ instrumentId: null, type: "deposit", price: "8000" });

  it("divides by the emitted slices, not by the net of the overdraft", () => {
    const summary = value([deposit, eur({ instrumentId: XETR, quantity: "100", price: "100" })]);
    expect(summary.netWorth).toBe("8000");

    const result = allocationBreakdown(summary, meta);
    expect(result.byAssetClass).toEqual([{ key: "equity", value: "10000", pct: 100 }]);
    for (const slices of [result.byRegion, result.byCountry, result.bySector, result.byIndustry]) {
      expect(slices.map((x) => x.pct)).toEqual([100]);
    }
    expect(result.topHoldings[0]!.pct).toBe(100);
    expect(result.concentration).toMatchObject({ top1Pct: 100, top5Pct: 100, hhi: 10000 });
    // The currency view still reports the net exposure.
    expect(result.byCurrency).toEqual([{ key: "EUR", value: "8000", pct: 100 }]);
  });

  it("keeps two holdings' shares summing to 100", () => {
    const summary = value([
      deposit,
      eur({ instrumentId: XETR, quantity: "75", price: "100" }),
      eur({ instrumentId: BOND, quantity: "25", price: "100" }),
    ]);

    const result = allocationBreakdown(summary, meta);
    expect(result.byAssetClass.map((x) => [x.key, x.pct])).toEqual([
      ["equity", 75],
      ["bond", 25],
    ]);
    expect(result.topHoldings.map((h) => h.pct)).toEqual([75, 25]);
  });

  it("leaves a positive-cash portfolio's shares unchanged", () => {
    const result = allocationBreakdown(makeSummary(), instruments);
    const share = (v: number) => Math.round((v / TOTAL) * 1_000_000) / 10_000;
    expect(result.byAssetClass.map((x) => [x.key, x.pct])).toEqual([
      ["equity", share(18_550_000)],
      ["gold", share(5_500_000)],
      ["bond", share(5_000_000)],
      ["cash", share(500_000)],
    ]);
    expect(result.topHoldings[0]!.pct).toBe(share(17_600_000));
  });
});

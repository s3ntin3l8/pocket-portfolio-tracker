import { describe, it, expect } from "vitest";
import { renderHook } from "@testing-library/react";
import { useTransactionBanners } from "../src/components/transactions-table/hooks";
import type { TxRow } from "../src/components/transactions-table";

function row(overrides: Partial<TxRow> & { type: string; executedAt: string }): TxRow {
  return {
    id: Math.random().toString(36).slice(2),
    portfolioId: "p1",
    quantity: "0",
    price: "0",
    fees: "0",
    tax: null,
    fxRate: null,
    currency: "IDR",
    source: "manual",
    instrument: null,
    ...overrides,
  } as TxRow;
}

const tBanner = (key: string) => `banner:${key}`;

const rows: TxRow[] = [
  row({ type: "buy", quantity: "10", price: "100", executedAt: "2026-06-01T00:00:00Z" }),
  row({ type: "sell", quantity: "5", price: "50", executedAt: "2026-05-01T00:00:00Z" }),
  row({ type: "dividend", price: "1000", executedAt: "2026-01-15T00:00:00Z" }),
];

describe("useTransactionBanners", () => {
  it("returns null for all banners when mode is null", () => {
    const { result } = renderHook(() =>
      useTransactionBanners(null, null, [], "IDR", "en", tBanner),
    );
    expect(result.current.allBanner).toBeNull();
    expect(result.current.incomeBanner).toBeNull();
    expect(result.current.tradeBanner).toBeNull();
  });

  describe("allBanner", () => {
    it("delegates to computeAllBanner when summary is null", () => {
      const { result } = renderHook(() =>
        useTransactionBanners("all", null, rows, "IDR", "en", tBanner),
      );
      expect(result.current.allBanner).not.toBeNull();
      expect(result.current.allBanner!.mix.length).toBeGreaterThan(0);
    });

    it("builds tiles and the cash-flow mix from the summary totals, in exact amounts", () => {
      const summary = { totalInvested: "50000", totalProceeds: "30000", totalIncome: "5000" };
      const { result } = renderHook(() =>
        useTransactionBanners("all", summary, rows, "EUR", "de", tBanner, undefined),
      );
      const b = result.current.allBanner!;
      expect(b.tiles.length).toBe(3);
      // Exact, not compact (DESIGN.md "The Compact Money Rule": compact is for the map only).
      expect(b.tiles[0].value).toContain("50.000,00");
      expect(b.mix.map((m) => m.amount)).toEqual([50000, 30000, 5000]);
      expect(b.mix.map((m) => m.label)).toEqual(["banner:buys", "banner:sells", "banner:income"]);
    });

    it("leaves a zero or negative total out of the mix, decided on the decimal string", () => {
      const summary = { totalInvested: "50000", totalProceeds: "0.00", totalIncome: "-12.5" };
      const { result } = renderHook(() =>
        useTransactionBanners("all", summary, rows, "EUR", "de", tBanner, undefined),
      );
      expect(result.current.allBanner!.mix.map((m) => m.label)).toEqual(["banner:buys"]);
      // The tiles still show every total, zero included.
      expect(result.current.allBanner!.tiles[1].value).toContain("0,00");
    });

    it("leaves a null summary total out of the mix", () => {
      const summary = { totalInvested: "50000", totalProceeds: null, totalIncome: "5000" };
      const { result } = renderHook(() =>
        useTransactionBanners("all", summary, rows, "EUR", "de", tBanner, undefined),
      );
      expect(result.current.allBanner!.mix.map((m) => m.amount)).toEqual([50000, 5000]);
    });

    it("labels the summary Income tile with its definition (audit G2)", () => {
      const summary = { totalInvested: "50000", totalProceeds: "30000", totalIncome: "5000" };
      const { result } = renderHook(() =>
        useTransactionBanners("all", summary, rows, "EUR", "de", tBanner, undefined),
      );
      const [invested, , income] = result.current.allBanner!.tiles;
      expect(income.basis).toBe("banner:incomeBasis");
      expect(invested.basis).toBeUndefined();
    });

    it("shows em dash for tile values when a summary field is null", () => {
      const summary = { totalInvested: null, totalProceeds: "0", totalIncome: null } as unknown as {
        totalInvested: string;
        totalProceeds: string;
        totalIncome: string;
      };
      const { result } = renderHook(() =>
        useTransactionBanners("all", summary, rows, "EUR", "de", tBanner, undefined),
      );
      const b = result.current.allBanner!;
      expect(b.tiles[0].value).toBe("—");
      expect(b.tiles[1].value).not.toBe("—");
      expect(b.tiles[2].value).toBe("—");
    });

    it("returns null when mode is not all", () => {
      const { result } = renderHook(() =>
        useTransactionBanners("buy", null, rows, "IDR", "en", tBanner),
      );
      expect(result.current.allBanner).toBeNull();
    });
  });

  describe("incomeBanner", () => {
    it("delegates to computeIncomeBanner when mode is income", () => {
      const { result } = renderHook(() =>
        useTransactionBanners("income", null, rows, "IDR", "en", tBanner),
      );
      expect(result.current.incomeBanner).not.toBeNull();
    });

    it("has no server headline without a summary (the holder scope's rows are complete)", () => {
      const { result } = renderHook(() =>
        useTransactionBanners("income", null, rows, "IDR", "en", tBanner),
      );
      expect(result.current.incomeBanner!.headline).toBeUndefined();
    });

    it("heads with the server's filter-wide income total, not the loaded page", () => {
      const summary = { totalInvested: "0", totalProceeds: "0", totalIncome: "5000" };
      const { result } = renderHook(() =>
        useTransactionBanners("income", summary, rows, "EUR", "de", tBanner, "2025"),
      );
      expect(result.current.incomeBanner!.headline).toEqual({
        label: "2025",
        value: expect.stringContaining("5.000,00"),
        basis: "banner:incomeBasis",
      });
    });

    it("returns null when mode is not income", () => {
      const { result } = renderHook(() =>
        useTransactionBanners("all", null, rows, "IDR", "en", tBanner),
      );
      expect(result.current.incomeBanner).toBeNull();
    });
  });

  describe("tradeBanner", () => {
    it("delegates to computeTradeBanner when summary is null", () => {
      const { result } = renderHook(() =>
        useTransactionBanners("buy", null, rows, "IDR", "en", tBanner),
      );
      const b = result.current.tradeBanner!;
      expect(b.avg).not.toBe("—");
      expect(b.bySymbol.length).toBeGreaterThan(0);
    });

    it("uses summary total and row-computed avg/bySymbol when summary is present", () => {
      const summary = { totalInvested: "50000", totalProceeds: "30000", totalIncome: "5000" };
      const { result } = renderHook(() =>
        useTransactionBanners("buy", summary, rows, "EUR", "de", tBanner),
      );
      const b = result.current.tradeBanner!;
      expect(b.total).toContain("50.000");
      expect(b.avg).not.toBe("—");
      expect(b.bySymbol.length).toBeGreaterThan(0);
    });

    it("falls back to placeholder when summary has total but no matching rows", () => {
      const summary = { totalInvested: "50000", totalProceeds: "30000", totalIncome: "5000" };
      const empty: TxRow[] = [];
      const { result } = renderHook(() =>
        useTransactionBanners("buy", summary, empty, "EUR", "de", tBanner),
      );
      const b = result.current.tradeBanner!;
      expect(b.total).toContain("50.000");
      expect(b.avg).toBe("—");
      expect(b.bySymbol).toEqual([]);
    });

    it("returns null when mode is not buy/sell", () => {
      const { result } = renderHook(() =>
        useTransactionBanners("all", null, rows, "IDR", "en", tBanner),
      );
      expect(result.current.tradeBanner).toBeNull();
    });
  });
});

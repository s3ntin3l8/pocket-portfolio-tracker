import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { NetWorth } from "@portfolio/api-client";

// Server-side translations resolve to their own key so assertions don't depend on ICU text.
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

const loaders = vi.hoisted(() => {
  const loadAnomalies = vi.fn();
  const loadNetworthAnomalies = vi.fn();
  const loadHolderAnomalies = vi.fn();
  return {
    loadHasIntraday: vi.fn(),
    loadNetWorthHistory: vi.fn(),
    loadNetWorthHolderScope: vi.fn(),
    getSelectedPortfolioId: vi.fn(),
    loadAnomalies,
    loadNetworthAnomalies,
    loadHolderAnomalies,
    // Mirrors the real scope-aware entry point: one portfolio, one holder's portfolios,
    // or the all-portfolios aggregate.
    loadScopeAnomalies: vi.fn(
      async (scope: { kind: string; portfolioId?: string; holderId?: string }) => {
        if (scope.kind === "portfolio") return loadAnomalies(scope.portfolioId);
        if (scope.kind === "holder") return loadHolderAnomalies(scope.holderId);
        return loadNetworthAnomalies();
      },
    ),
  };
});
vi.mock("@/lib/server-api", () => loaders);

// Client children are out of scope — stub them with markers that expose the props we care about.
const heroProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));
vi.mock("@/components/holdings/hero-glance-card", () => ({
  HeroGlanceCard: (p: Record<string, unknown>) => {
    heroProps.last = p;
    return <div data-testid="hero" />;
  },
}));
vi.mock("@/components/gain-explainer", () => ({
  GainExplainer: () => <span data-testid="explainer" />,
}));
vi.mock("@/components/scope-link", () => ({
  ScopeLink: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
import {
  HoldingsHeroSection,
  startHoldingsHeroData,
} from "../src/components/holdings/holdings-hero-section";
import { AttentionAnomalyRows } from "../src/components/holdings/needs-attention";

const rows = (
  scope:
    | { kind: "all" }
    | { kind: "portfolio"; portfolioId: string }
    | { kind: "holder"; holderId: string },
  other = 0,
  phoneHidden = 0,
) => AttentionAnomalyRows({ locale: "en", scope, otherRows: other, phoneHiddenRows: phoneHidden });

function summary(over: Partial<NetWorth> = {}): NetWorth {
  return {
    netWorth: "1000",
    displayCurrency: "EUR",
    totalCost: "800",
    totalMarketValue: "1000",
    totalUnrealizedPnL: "200",
    totalDayChange: "50",
    holdings: [
      {
        valuedAtCost: true,
        fxMissing: false,
        marketValueDisplay: "300",
        instrument: { assetClass: "equity" },
      },
      {
        valuedAtCost: false,
        fxMissing: true,
        marketValueDisplay: null,
        instrument: { assetClass: "gold" },
      },
    ],
    allocation: {
      byAssetClass: [
        { key: "equity", value: "300", pct: 30 },
        { key: "gold", value: "0", pct: 0 },
      ],
      byRegion: [{ key: "europe", value: "300", pct: 30 }],
      byCurrency: [{ key: "EUR", value: "300", pct: 30 }],
    },
    ...over,
  } as unknown as NetWorth;
}

beforeEach(() => {
  heroProps.last = null;
  loaders.loadHasIntraday.mockResolvedValue(false);
  loaders.loadNetWorthHistory.mockResolvedValue([{ date: "2026-01-01", value: "1" }]);
  loaders.loadNetWorthHolderScope.mockResolvedValue("holder-1");
  loaders.getSelectedPortfolioId.mockResolvedValue("p1");
  loaders.loadAnomalies.mockResolvedValue([]);
  loaders.loadNetworthAnomalies.mockResolvedValue([]);
});

describe("HoldingsHeroSection", () => {
  it("passes the resolved history/scope and the at-cost / FX-missing counts to the hero", async () => {
    const data = startHoldingsHeroData(undefined);
    render(
      await HoldingsHeroSection({
        summary: summary(),
        data,
        portfolioParam: "p9",
        benchmarkSymbol: "^GDAXI",
      }),
    );
    expect(screen.getByTestId("hero")).toBeInTheDocument();
    expect(heroProps.last).toMatchObject({
      netWorth: "1000",
      currency: "EUR",
      initialRange: "1y",
      selectedId: "p1",
      holderId: "holder-1",
      benchmarkSymbol: "^GDAXI",
      atCostCount: 1,
      fxMissingCount: 1,
      atCostHref: "/holdings?portfolio=p9&filter=at-cost",
    });
    expect(heroProps.last?.initialHistory).toHaveLength(1);
  });

  it("falls back from an intraday ?range= when no intraday data exists", async () => {
    const data = startHoldingsHeroData("1d");
    render(await HoldingsHeroSection({ summary: summary(), data, benchmarkSymbol: "^GSPC" }));
    expect(heroProps.last?.initialRange).toBe("1y");
    expect(loaders.loadNetWorthHistory).toHaveBeenCalledWith("1y");
  });

  it("keeps an intraday ?range= when intraday data exists", async () => {
    loaders.loadHasIntraday.mockResolvedValue(true);
    const data = startHoldingsHeroData("1d");
    render(await HoldingsHeroSection({ summary: summary(), data, benchmarkSymbol: "^GSPC" }));
    expect(heroProps.last?.initialRange).toBe("1d");
  });

  it("does not raise an unhandled rejection when the page never renders the hero", async () => {
    loaders.loadNetWorthHistory.mockRejectedValue(new Error("boom"));
    const data = startHoldingsHeroData(undefined);
    await expect(data).rejects.toThrow("boom");
  });
});

describe("AttentionAnomalyRows", () => {
  it("uses the aggregate endpoint for the all-portfolios scope and says nothing needs attention when clean", async () => {
    render(await rows({ kind: "all" }));
    expect(loaders.loadNetworthAnomalies).toHaveBeenCalled();
    expect(loaders.loadAnomalies).not.toHaveBeenCalled();
    expect(screen.getByText("attentionEmpty")).toBeInTheDocument();
  });

  it("drops the empty line when the page already rendered another row", async () => {
    render(await rows({ kind: "all" }, 1));
    expect(screen.queryByText("attentionEmpty")).toBeNull();
  });

  it("shows the empty line on phones only when the only row is hidden there", async () => {
    render(await rows({ kind: "all" }, 0, 1));
    expect(screen.queryByText("attentionEmpty")).toBeNull();
    expect(screen.getByText("attentionNothingElse")).toHaveClass("tab:hidden");
  });

  it("shows one row linking to Transactions for row-attached anomalies", async () => {
    loaders.loadAnomalies.mockResolvedValue([
      { code: "oversell", severity: "error", transactionId: "t1" },
    ]);
    render(await rows({ kind: "portfolio", portfolioId: "p1" }));
    expect(loaders.loadAnomalies).toHaveBeenCalledWith("p1");
    expect(screen.getByText("bannerError")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "viewTransactions" })).toHaveAttribute(
      "href",
      "/transactions",
    );
    expect(screen.queryByText("attentionEmpty")).toBeNull();
  });

  it("uses the holder's own anomalies under a holder scope, never the aggregate", async () => {
    // The positions beside the box under a holder scope are that holder's, so the rows must be
    // the holder's anomalies too: the all-portfolios set would be a second scope on one screen.
    loaders.loadHolderAnomalies.mockResolvedValue([]);
    render(await rows({ kind: "holder", holderId: "h1" }));
    expect(loaders.loadHolderAnomalies).toHaveBeenCalledWith("h1");
    expect(loaders.loadNetworthAnomalies).not.toHaveBeenCalled();
    expect(loaders.loadAnomalies).not.toHaveBeenCalled();
  });

  it("uses the warning wording when there are only warnings, and the combined one for both", async () => {
    loaders.loadNetworthAnomalies.mockResolvedValue([
      { code: "x", severity: "warning", transactionId: "t1" },
    ]);
    const { unmount } = render(await rows({ kind: "all" }));
    expect(screen.getByText("bannerWarning")).toBeInTheDocument();
    unmount();

    loaders.loadNetworthAnomalies.mockResolvedValue([
      { code: "x", severity: "warning", transactionId: "t1" },
      { code: "y", severity: "error", transactionId: "t2" },
    ]);
    render(await rows({ kind: "all" }));
    expect(screen.getByText("bannerBoth")).toBeInTheDocument();
  });

  it("gives each reconciliation gap its own row with its one action", async () => {
    loaders.loadNetworthAnomalies.mockResolvedValue([
      { code: "reconciliation_gap", severity: "warning", meta: { portfolioId: "p9" } },
    ]);
    render(await rows({ kind: "all" }));
    expect(screen.queryByText("bannerWarning")).toBeNull();
    expect(screen.getByText("reconciliationTitle")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "openConnection" })).toHaveAttribute(
      "href",
      "/settings/portfolios/p9",
    );
  });
});

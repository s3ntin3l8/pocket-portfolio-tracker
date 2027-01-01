import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

// The one-depot Holdings page (#1373), rendered with stubbed loaders: the Total box shows the
// depot's "Last update" from the payload, however the depot is fed.

const state = vi.hoisted(() => ({
  locale: "en" as "en" | "id",
  netWorth: null as unknown,
  portfolioIds: [] as string[],
}));

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const en = (await import("../messages/en.json")).default;
  const id = (await import("../messages/id.json")).default;
  return {
    setRequestLocale: () => {},
    getTranslations: async (namespace: string) =>
      createTranslator({
        locale: state.locale,
        messages: state.locale === "en" ? en : id,
        namespace: namespace as "HoldingsBento",
      }),
  };
});
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/server-api", () => ({
  loadHoldings: async () => ({
    status: "ok",
    displayCurrency: "EUR",
    holdings: [{ instrumentId: "a", quantity: "1", instrument: { assetClass: "equity" } }],
    cash: {},
    cashDisplay: {},
    cashTracked: false,
  }),
  loadNetWorth: async () => ({ status: "ok", data: state.netWorth }),
  loadPreferences: async () => null,
  loadMe: async () => null,
  loadScopeAnomalies: async () => [],
  loadTrConnection: async () => ({ status: "ok", data: null }),
}));
vi.mock("@/lib/server-api/_shared", () => ({
  getScopeSelection: async () => ({ kind: "portfolio", portfolioId: state.portfolioIds[0] }),
  legacyScopeValue: () => null,
  listPortfoliosCached: async () =>
    state.portfolioIds.map((id) => ({
      id,
      name: `Depot ${id}`,
      cashCounted: false,
      accountHolderId: null,
      accountHolder: null,
      country: null,
    })),
  resolveEffectiveScope: vi.fn(),
}));
vi.mock("@/components/scope-link", () => ({
  ScopeLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/components/holdings/holdings-hero-section", () => ({
  startHoldingsHeroData: () => null,
  HoldingsHeroSection: () => null,
}));
vi.mock("@/components/holdings/positions-list", () => ({ PositionsList: () => null }));
vi.mock("@/components/holdings/holdings-map-slot", () => ({ HoldingsMapSlot: () => null }));
vi.mock("@/components/holdings/ranked-positions", () => ({ RankedPositionsBox: () => null }));
vi.mock("@/components/holdings/ranked-depots-box", () => ({
  RankedDepotsBox: () => null,
}));
vi.mock("@/components/holdings/needs-attention", () => ({
  AttentionRow: () => null,
  AttentionAnomalyRows: () => null,
}));
vi.mock("@/components/holdings/holdings-page-commands", () => ({
  HoldingsPageCommands: () => null,
}));
vi.mock("@/components/holdings/tr-connection-banner", () => ({ TrConnectionBanner: () => null }));
vi.mock("@/components/export-csv-button", () => ({ ExportCsvButton: () => null }));
vi.mock("@/components/fx-missing-banner", () => ({ FxMissingBanner: () => null }));
vi.mock("@/components/page-header", () => ({ PageHeader: () => null }));

import HoldingsPage from "../src/app/[locale]/(app)/holdings/page";

const summary = (extra: Record<string, unknown>) => ({
  displayCurrency: "EUR",
  holdings: [],
  cash: {},
  cashTracked: false,
  cashDisplay: {},
  netWorth: "100",
  totalCost: "80",
  totalMarketValue: "100",
  totalUnrealizedPnL: "20",
  totalDayChange: "0",
  ...extra,
});

const depotEntry = (portfolioId: string, lastUpdatedAt: string | null) => ({
  portfolioId,
  name: `Depot ${portfolioId}`,
  accountHolderId: null,
  country: null,
  cashCounted: false,
  netWorth: "100",
  totalMarketValue: "100",
  totalUnrealizedPnL: "20",
  totalDayChange: "0",
  cashDisplay: {},
  holdings: [],
  lastUpdatedAt,
});

async function totalBox(locale: "en" | "id" = "en") {
  state.locale = locale;
  const page = await HoldingsPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve({}),
  });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? messages : idMessages}>
      {page}
    </NextIntlClientProvider>,
  );
  return screen.getByRole("region", { name: locale === "en" ? "Depot total" : "Total depot" });
}

const fact = (box: HTMLElement, label: string) =>
  within(box).queryByText(label)?.parentElement?.querySelector("dd")?.textContent ?? null;

beforeEach(() => {
  state.portfolioIds = ["p1"];
});

describe("Holdings page: the one-depot Total box's Last update", () => {
  // A one-depot scope is that portfolio's summary: its own `lastUpdatedAt`, whatever fed it.
  it.each([
    ["a synced depot", "2026-03-14T06:30:00.000Z", "Mar 14, 2026"],
    ["an IBKR depot", "2026-03-13T23:30:00.000Z", "Mar 13, 2026"],
    ["a manual depot", "2025-11-02T00:00:00.000Z", "Nov 2, 2025"],
  ])("shows the day for %s", async (_name, lastUpdatedAt, day) => {
    state.netWorth = summary({ lastUpdatedAt });
    const box = await totalBox();
    expect(fact(box, "Last update")).toBe(day);
    expect(within(box).queryByText("Last sync")).toBeNull();
  });

  it("takes the depot's own entry from a multi-depot response", async () => {
    state.portfolioIds = ["p1", "p2"];
    state.netWorth = summary({
      byPortfolio: [
        depotEntry("p2", "2026-05-05T00:00:00.000Z"),
        depotEntry("p1", "2026-02-01T00:00:00.000Z"),
      ],
    });
    expect(fact(await totalBox(), "Last update")).toBe("Feb 1, 2026");
  });

  it("shows no fact when there is nothing to date", async () => {
    state.netWorth = summary({ lastUpdatedAt: null });
    const box = await totalBox();
    expect(within(box).queryByText("Last update")).toBeNull();
    expect(within(box).getByText("Positions")).toBeInTheDocument();
  });

  it("leaves a missing country out of the phones' owner line only", async () => {
    state.netWorth = summary({ lastUpdatedAt: null });
    const box = await totalBox();
    expect(within(box).getByText("No owner")).toHaveClass("tab:hidden");
    expect(within(box).getByText("No owner · No country")).toHaveClass("max-tab:hidden");
  });

  it("speaks Indonesian", async () => {
    state.netWorth = summary({ lastUpdatedAt: "2026-03-14T06:30:00.000Z" });
    expect(fact(await totalBox("id"), "Pembaruan terakhir")).toBe("14 Mar 2026");
  });
});

import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ExcludedTrade } from "@portfolio/api-client";
import messages from "../messages/en.json";

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ children, href }: { children: React.ReactNode; href?: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/en/trades",
  useSearchParams: () => new URLSearchParams(),
}));

import { TradesTable } from "../src/components/trades-table";
import { FxMissingBanner } from "../src/components/fx-missing-banner";

const shop: ExcludedTrade = {
  portfolioId: "pf-1",
  instrumentId: "i-shop",
  currency: "CAD",
  status: "closed",
  entryDate: "2024-01-10",
  exitDate: "2024-09-02",
  invested: "275.4",
  realizedPnL: "29.1",
  dividends: "0",
  instrument: {
    symbol: "SHOP",
    name: "Shopify",
    displayName: null,
    assetClass: "equity",
    unit: "shares",
    market: "TSX",
    sector: null,
    sectorWeights: null,
    countryWeights: null,
    country: null,
    industry: null,
  },
};

const wrap = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    {ui}
  </NextIntlClientProvider>
);

afterEach(cleanup);

describe("excluded trades in the ledger", () => {
  it("lists an excluded trade in its own currency with no converted figures", () => {
    render(wrap(<TradesTable trades={[]} currency="EUR" excluded={[shop]} />));
    const [row] = screen.getAllByTestId("excluded-trade-row");
    expect(within(row!).getByText("SHOP")).toBeInTheDocument();
    expect(row).toHaveTextContent(/CA\$275\.40/);
    expect(row).toHaveTextContent(/\+CA\$29\.10/);
    expect(row).toHaveTextContent("no CAD rate");
    // No details overlay link: that reads converted figures.
    expect(within(row!).queryByRole("link", { name: /detail/i })).toBeNull();
    // And no total footer figure is built from it.
    expect(screen.queryByText("No trades match your filters.")).toBeNull();
  });

  it("drops it under the Gain filter (no converted return to match)", () => {
    render(wrap(<TradesTable trades={[]} currency="EUR" excluded={[shop]} />));
    expect(screen.getAllByTestId("excluded-trade-row").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Gain" }));
    expect(screen.queryAllByTestId("excluded-trade-row")).toHaveLength(0);
  });
});

describe("FxMissingBanner second line", () => {
  it("names the excluded trade with its own-currency realized", () => {
    render(wrap(<FxMissingBanner currencies={["CAD"]} excluded={[shop]} />));
    expect(screen.getByTestId("fx-missing-excluded")).toHaveTextContent(
      /SHOP \(1 closed trade, CA\$29\.10 realized\) is left out of every total and the per-year chart\./,
    );
  });

  it("has no second line without excluded trades", () => {
    render(wrap(<FxMissingBanner currencies={["CAD"]} excluded={[]} />));
    expect(screen.queryByTestId("fx-missing-excluded")).toBeNull();
  });
});

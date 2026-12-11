import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { followHistory } from "./url-search-params-utils";

vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  ...(await import("./url-search-params-utils")).navigationHooks,
}));
import { DisposalTable, IdSalesTable } from "../src/components/tax/disposal-table";
import type { TaxDisposalRow } from "../src/lib/server-api";

let stopFollowing: () => void;
beforeEach(() => {
  stopFollowing = followHistory("/en/tax");
});
afterEach(() => stopFollowing());

// These are client components (useTranslations + local money formatting from
// currency/locale props — a function prop like `money`/`t` can't cross the
// server→client boundary, see disposal-table.tsx's comment) — wrap in the real
// provider so the ICU plural in `disposals.lotsLine` is genuinely parsed, not stubbed.
function wrap(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

// A single-lot disposal — should render exactly like the old flat row (no chevron).
const singleLot: TaxDisposalRow = {
  symbol: "NVDA",
  when: "2026-03-12",
  proceeds: "1240",
  gain: "430",
  tfRate: "0",
  gainAdjusted: "430",
  quantity: "10",
  cost: "810",
  avgBuyPrice: "81",
  sellPrice: "124",
  lots: [
    {
      acqDate: "2025-01-10",
      quantity: "10",
      buyPrice: "81",
      sellPrice: "124",
      proceeds: "1240",
      gain: "430",
      holdingDays: 400,
      longTerm: true,
    },
  ],
};

// A multi-lot disposal — an ETF bought in three tranches, sold together.
// IWDA is an equity ETF — 30% Teilfreistellung, so it exercises the Tf-adjusted
// sub-line (unlike singleLot's plain stock, tfRate 0).
const multiLot: TaxDisposalRow = {
  symbol: "IWDA",
  when: "2026-04-01",
  proceeds: "2892",
  gain: "546",
  tfRate: "0.30",
  gainAdjusted: "382.20",
  quantity: "25",
  cost: "2346",
  avgBuyPrice: "78.2",
  sellPrice: "96.4",
  lots: [
    {
      acqDate: "2021-01-15",
      quantity: "12",
      buyPrice: "71.1",
      sellPrice: "96.4",
      proceeds: "1156.8",
      gain: "303.6",
      holdingDays: 1900,
      longTerm: true,
    },
    {
      acqDate: "2022-06-10",
      quantity: "8",
      buyPrice: "80.5",
      sellPrice: "96.4",
      proceeds: "771.2",
      gain: "127.2",
      holdingDays: 1400,
      longTerm: true,
    },
    {
      acqDate: "2023-02-20",
      quantity: "5",
      buyPrice: "88.0",
      sellPrice: "96.4",
      proceeds: "482.0",
      gain: "42.0",
      holdingDays: 1000,
      longTerm: true,
    },
  ],
};

describe("DisposalTable (German)", () => {
  it("renders a sale with its date and lots line", () => {
    wrap(
      <DisposalTable
        rows={[singleLot]}
        totalProceeds="1240"
        totalGain="430"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );
    expect(screen.getByText("NVDA")).toBeInTheDocument();
    expect(screen.getByText("Mar 12, 2026")).toBeInTheDocument();
    expect(screen.getAllByText("€1,240.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("+€430.00").length).toBeGreaterThan(0);
    expect(screen.getByText(/avg €81\.00 → €124\.00 · 1 lot/)).toBeInTheDocument();
    // tfRate=0 (a plain stock) — no Tf-adjusted sub-line.
    expect(screen.queryByText(/after.*% TF/)).toBeNull();
  });

  it("shows a Tf-adjusted sub-line under the gain for a partially-exempt instrument (ETF)", () => {
    wrap(
      <DisposalTable
        rows={[multiLot]}
        totalProceeds="2892"
        totalGain="546"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );
    expect(screen.getByText(/€382\.20 after 30% TF/)).toBeInTheDocument();
  });

  it("collapses a multi-lot disposal into one aggregate row with an avg buy → sell summary", () => {
    wrap(
      <DisposalTable
        rows={[multiLot]}
        totalProceeds="2892"
        totalGain="546"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );
    expect(screen.getByText("IWDA")).toBeInTheDocument();
    // One row for the sale, not three lot rows — real ICU plural resolution via next-intl.
    expect(screen.getByText(/avg €78\.20 → €96\.40 · 3 lots/)).toBeInTheDocument();
    expect(screen.queryByText(/Jan 15, 2021/)).toBeNull();
  });

  it("opens the sale's lots in the details overlay (?lots=), with its figures", () => {
    wrap(
      <DisposalTable
        rows={[multiLot]}
        totalProceeds="2892"
        totalGain="546"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );
    const link = screen.getByRole("link", { name: /IWDA/ });
    expect(link.getAttribute("href")).toContain("lots=h1");
    fireEvent.click(link);
    expect(new URLSearchParams(window.location.search).get("lots")).toBe("h1~IWDA:2026-04-01");
    const dialog = screen.getByRole("dialog", { name: "IWDA · sold Apr 1, 2026" });
    expect(within(dialog).getByText(/3 lots · first in, first out/)).toBeInTheDocument();
    expect(within(dialog).getByText("Bought Jan 15, 2021")).toBeInTheDocument();
    expect(within(dialog).getByText("Bought Jun 10, 2022")).toBeInTheDocument();
    expect(within(dialog).getByText("Bought Feb 20, 2023")).toBeInTheDocument();
    expect(within(dialog).getByText("+€303.60")).toBeInTheDocument();
    // The cost comes from the loader (Σ lot cost), not derived here.
    expect(within(dialog).getByText("€2,346.00")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/€382\.20 counts after 30% Teilfreistellung/),
    ).toBeInTheDocument();
  });

  it("keeps another holder's sale closed (the value names the holder)", () => {
    window.history.replaceState(null, "", "/en/tax?lots=h2~IWDA:2026-04-01");
    wrap(
      <DisposalTable
        rows={[multiLot]}
        totalProceeds="2892"
        totalGain="546"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sorts by Gain ascending when the Gain header is clicked", () => {
    // cheap (gain 10) must render BELOW rich (gain 546) by default — the table has
    // no inherent order, so we assert that clicking Gain flips the row order.
    const cheap = { ...singleLot, proceeds: "100", gain: "10" };
    const rich = { ...multiLot, proceeds: "2892", gain: "546" };
    wrap(
      <DisposalTable
        rows={[rich, cheap]}
        totalProceeds="2992"
        totalGain="556"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Gain/i }));
    const dataRows = screen.getAllByRole("row").slice(1);
    // After asc: cheap (10) first, rich (546) second.
    expect(dataRows[0]).toHaveTextContent("NVDA");
    expect(dataRows[1]).toHaveTextContent("IWDA");
    // Active column gets aria-sort=ascending.
    expect(screen.getByRole("button", { name: /Gain/i }).closest("th")).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
  });
});

describe("IdSalesTable (Indonesian)", () => {
  const idSingle = { ...singleLot, tax: "1.24" };
  const idMulti = { ...multiLot, tax: "2.89" };

  it("renders one row per disposal (proceeds + 0.1% tax) plus a total row", () => {
    wrap(
      <IdSalesTable
        rows={[idSingle]}
        totalProceeds="1240"
        totalSalesTax="1.24"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );
    expect(screen.getByText("NVDA")).toBeInTheDocument();
    expect(screen.getAllByText("€1,240.00").length).toBeGreaterThan(0);
    expect(screen.getByText("Total")).toBeInTheDocument();
    expect(screen.getByText("Share sales · 0.1% final")).toBeInTheDocument();
  });

  it("opens a sale's lots in the overlay, as the German table does", () => {
    wrap(
      <IdSalesTable
        rows={[idMulti]}
        totalProceeds="2892"
        totalSalesTax="2.89"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );
    expect(screen.getByText(/avg €78\.20 → €96\.40 · 3 lots/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: /IWDA/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Bought Jan 15, 2021")).toBeInTheDocument();
    // The sale's tax is the API's, not a per-lot share worked out here.
    expect(within(dialog).getAllByText("€2.89").length).toBeGreaterThan(0);
  });

  it("renders the empty state when there are no disposals", () => {
    wrap(
      <IdSalesTable
        rows={[]}
        totalProceeds="0"
        totalSalesTax="0"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );
    expect(screen.getByText(/No disposals/)).toBeInTheDocument();
    expect(screen.queryByText("Total")).not.toBeInTheDocument();
  });

  it("sorts by Tax ascending when the Tax header is clicked", () => {
    // idSingle (tax 1.24) and idMulti (tax 2.89) — single-lot row is the
    // tax-cheap one, multi-lot the tax-rich one. Same shape as the German
    // Gain test, just on a different column.
    wrap(
      <IdSalesTable
        rows={[idMulti, idSingle]}
        totalProceeds="4132"
        totalSalesTax="4.13"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Tax/i }));
    const dataRows = screen.getAllByRole("row").slice(1);
    // After asc: idSingle (1.24) first, idMulti (2.89) second.
    expect(dataRows[0]).toHaveTextContent("NVDA");
    expect(dataRows[1]).toHaveTextContent("IWDA");
    expect(screen.getByRole("button", { name: /Tax/i }).closest("th")).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
  });

  // Regression guard for the row-key collision found in PR #496 review: two distinct
  // instruments that share a displayed `symbol` (dual-listed tickers, or the
  // `instrumentId.slice(0, 8)` fallback for unnamed instruments) and both have a
  // disposal on the same day must not collide on the same React key / overlay value.
  // Two multi-lot rows that look identical (same symbol, same when, same day) but
  // belong to different instruments — opening one must not show the other's lots.
  it("treats two rows with the same symbol+when as distinct when instrumentId differs", () => {
    const sharedSymbol = "DUP";
    const sharedWhen = "2026-05-15";
    const dupA: TaxDisposalRow = {
      instrumentId: "inst-A",
      symbol: sharedSymbol,
      when: sharedWhen,
      proceeds: "100",
      gain: "10",
      tfRate: "0",
      gainAdjusted: "10",
      quantity: "1",
      cost: "90",
      avgBuyPrice: "100",
      sellPrice: "100",
      lots: [
        {
          acqDate: "2025-01-10",
          quantity: "1",
          buyPrice: "100",
          sellPrice: "100",
          proceeds: "100",
          gain: "10",
          holdingDays: 400,
          longTerm: true,
        },
      ],
    };
    const dupB: TaxDisposalRow = {
      instrumentId: "inst-B",
      symbol: sharedSymbol,
      when: sharedWhen,
      proceeds: "200",
      gain: "20",
      tfRate: "0",
      gainAdjusted: "20",
      quantity: "1",
      cost: "180",
      avgBuyPrice: "200",
      sellPrice: "200",
      lots: [
        {
          acqDate: "2025-06-20",
          quantity: "1",
          buyPrice: "200",
          sellPrice: "200",
          proceeds: "200",
          gain: "20",
          holdingDays: 300,
          longTerm: false,
        },
      ],
    };
    // A second lot on each, so the two overlays differ by more than one row.
    dupA.lots.push({
      acqDate: "2025-02-15",
      quantity: "1",
      buyPrice: "100",
      sellPrice: "100",
      proceeds: "100",
      gain: "10",
      holdingDays: 380,
      longTerm: true,
    });
    dupB.lots.push({
      acqDate: "2025-07-01",
      quantity: "1",
      buyPrice: "200",
      sellPrice: "200",
      proceeds: "200",
      gain: "20",
      holdingDays: 290,
      longTerm: false,
    });

    wrap(
      <DisposalTable
        rows={[dupA, dupB]}
        totalProceeds="300"
        totalGain="30"
        currency="EUR"
        locale="en"
        year={2026}
        holderKey="h1"
      />,
    );

    // Both rows render.
    expect(screen.getAllByText("DUP")).toHaveLength(2);

    // Each row shows a distinct avg-buy line so we can tell them apart when expanded.
    // dupA's lots were both bought at €100, so its avg is €100; dupB's lots at €200,
    // avg €200. (avg = Σcost/Σqty, both at 1 share.)
    expect(screen.getByText(/avg €100\.00 → €100\.00 · 2 lots/)).toBeInTheDocument();
    expect(screen.getByText(/avg €200\.00 → €200\.00 · 2 lots/)).toBeInTheDocument();

    // Opening dupA shows dupA's lots only: the overlay value carries the instrument id.
    fireEvent.click(screen.getAllByRole("link", { name: /DUP/ })[0]!);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Bought Jan 10, 2025")).toBeInTheDocument();
    expect(within(dialog).getByText("Bought Feb 15, 2025")).toBeInTheDocument();
    expect(within(dialog).queryByText("Bought Jun 20, 2025")).toBeNull();
    expect(within(dialog).queryByText("Bought Jul 1, 2025")).toBeNull();
  });
});

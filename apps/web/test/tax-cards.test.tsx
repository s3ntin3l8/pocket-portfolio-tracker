import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// The Harvest link reads the current scope and year from the URL.
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import { TaxLeadDe } from "../src/components/reports/tax/tax-lead";
import {
  DistributionBox,
  VorabBox,
  ForecastBox,
  KvRows,
  signedMoney,
} from "../src/components/tax/tax-cards";
import { HarvestBox, HarvestRow, HarvestSummaryNote } from "../src/components/tax/harvest-cards";
import { harvestSummary } from "@portfolio/core";
import { DividendsTable } from "../src/components/tax/tax-tables";
import type { HarvestSuggestion, TaxDistribution, AllowanceUsage } from "@portfolio/api-client";
import { wrapClient, money, t } from "./tax-cards-helpers";

describe("TaxLeadDe: the estimate and its figures", () => {
  it("shows the estimate with its basis, and every former rail figure with its sub-label", () => {
    render(
      <TaxLeadDe
        allowanceUsage={makeAllowanceUsage({
          usedYtd: "1000",
          realizedGainsAdjusted: "1051.09",
          incomeYtd: "385.09",
          taxableExcess: "365.64",
          taxRate: "0.26375",
          foreignTaxCredit: "20.74",
          remaining: "0",
          taxSavingAvailable: "0",
        })}
        estimatedTax="75.7"
        disposalCount={4}
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByRole("region", { name: "Estimated tax 2026" })).toBeInTheDocument();
    expect(screen.getByText("Estimated tax · 2026")).toBeInTheDocument();
    expect(screen.getByText("Rp 75.7")).toBeInTheDocument();
    expect(screen.getByText("Taxable above allowance")).toBeInTheDocument();
    expect(
      screen.getByText("Abgeltungsteuer 26.375% on Rp 365.64, less Rp 20.74 foreign tax"),
    ).toBeInTheDocument();
    expect(screen.getByText("of Rp 1,000 allowance")).toBeInTheDocument();
    // The disposal count is the year's real count, not a hard-coded 0.
    expect(screen.getByText("4 disposals · Tf-adjusted")).toBeInTheDocument();
    expect(screen.getByText("Tf-adjusted, before allowance")).toBeInTheDocument();
    expect(screen.getByText("on Rp 0 remaining")).toBeInTheDocument();
    const gain = screen.getByText("+Rp 1,051.09");
    expect(gain.className).toContain("text-success");
  });

  it("tones a net realized loss as a loss, and zero neutral", () => {
    const { rerender } = render(
      <TaxLeadDe
        allowanceUsage={makeAllowanceUsage({ realizedGainsAdjusted: "-22.78" })}
        estimatedTax="0"
        disposalCount={1}
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText("Rp -22.78").className).toContain("text-destructive");
    rerender(
      <TaxLeadDe
        allowanceUsage={makeAllowanceUsage({ realizedGainsAdjusted: "0" })}
        estimatedTax="0"
        disposalCount={0}
        money={money}
        locale="en"
        t={t}
      />,
    );
    const zero = screen.getAllByText("Rp 0").find((el) => el.tagName === "SPAN")!;
    expect(zero.className).not.toMatch(/text-success|text-destructive/);
  });
});

describe("signedMoney", () => {
  it("signs a gain, leaves a loss to the formatter and zero unsigned", () => {
    expect(signedMoney("5", money)).toBe("+Rp 5");
    expect(signedMoney("-5", money)).toBe("Rp -5");
    expect(signedMoney("0", money)).toBe("Rp 0");
  });
});

describe("KvRows", () => {
  it("renders each label with its value and sub-label as a description list", () => {
    const { container } = render(
      <KvRows rows={[{ label: "FSA used", value: "€1", sub: "of €1,000 allowance" }]} />,
    );
    expect(container.querySelector("dl dt")).toHaveTextContent("FSA used");
    expect(container.querySelector("dl dd")).toHaveTextContent("€1of €1,000 allowance");
  });
});

describe("DividendsTable", () => {
  it("renders gross/tax/net per source, in the source's own currency, plus a total row", () => {
    wrapClient(
      <DividendsTable
        rows={[{ symbol: "SAP", currency: "EUR", gross: "168", tax: "35", net: "133" }]}
        totalsByCurrency={[{ currency: "EUR", gross: "168", tax: "35", net: "133" }]}
        locale="en"
        year={2026}
      />,
    );
    expect(screen.getByText("SAP")).toBeInTheDocument();
    expect(screen.getAllByText("€168.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€35.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€133.00").length).toBeGreaterThan(0);
  });

  it("joins multi-currency totals instead of summing across currencies", () => {
    wrapClient(
      <DividendsTable
        rows={[
          { symbol: "SAP", currency: "EUR", gross: "168", tax: "35", net: "133" },
          { symbol: "NVDA", currency: "USD", gross: "100", tax: "20", net: "80" },
        ]}
        totalsByCurrency={[
          { currency: "EUR", gross: "168", tax: "35", net: "133" },
          { currency: "USD", gross: "100", tax: "20", net: "80" },
        ]}
        locale="en"
        year={2026}
      />,
    );
    // Each row renders in its OWN currency, not a shared/converted one.
    expect(screen.getByText("SAP").closest("tr")).toHaveTextContent("€168.00");
    expect(screen.getByText("NVDA").closest("tr")).toHaveTextContent("$100.00");
    // The total row lists one amount per currency rather than summing raw numbers.
    const total = screen.getByText("Total").closest("tr")!;
    expect(total.querySelectorAll("td")[1]).toHaveTextContent("€168.00$100.00");
    expect(screen.getByText(/totals are per currency/)).toBeInTheDocument();
  });

  it("renders the empty state when there's no investment income", () => {
    wrapClient(<DividendsTable rows={[]} totalsByCurrency={[]} locale="en" year={2026} />);
    expect(screen.getByText(/No investment income/)).toBeInTheDocument();
  });
});

describe("HarvestBox", () => {
  const nvda: HarvestSuggestion = {
    instrumentId: "i-nvda",
    portfolioId: "p1",
    unrealizedGross: "900",
    tfRate: "0",
    unrealizedAdjusted: "900",
    harvestableGross: "592",
    taxSaving: "148",
    instrument: { symbol: "NVDA", name: "NVIDIA Corp.", assetClass: "equity", market: "US" },
  };
  const usage = {
    allowanceAnnual: "1000",
    usedYtd: "408",
    remaining: "592",
    taxSavingAvailable: "148",
    taxableExcess: "0",
  };

  it("shows the allowance left, its tax saving, the taxable gains and each suggestion", () => {
    render(
      <HarvestBox
        allowanceUsage={usage}
        suggestions={[nvda]}
        combined={harvestSummary([nvda], "592", "0.25")}
        hasForecast={false}
        estimatedTax={0}
        currency="EUR"
        money={money}
        t={t}
      />,
    );
    expect(screen.getByRole("heading", { name: "Harvest suggestions" })).toBeInTheDocument();
    expect(screen.getByText("Allowance left")).toBeInTheDocument();
    expect(screen.getByText("Rp 592")).toBeInTheDocument();
    expect(screen.getByText(/Rp 408 of Rp 1,000 used/)).toBeInTheDocument();
    expect(screen.getByText(/Tax saving available: Rp 148/)).toBeInTheDocument();
    expect(screen.getByText("Taxable gains YTD")).toBeInTheDocument();
    expect(screen.getByText(t("harvest.subtitleNoForecast"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Harvest" })).toBeInTheDocument();
    expect(screen.getByTestId("harvest-summary")).toBeInTheDocument();
    // No accent colour: the currency tag and the bar are ink, never violet.
    expect(document.body.innerHTML).not.toMatch(/violet|chart-4/);
  });

  it("says so when nothing is harvestable", () => {
    render(
      <HarvestBox
        allowanceUsage={usage}
        suggestions={[]}
        combined={harvestSummary([], "592", "0.25")}
        hasForecast
        estimatedTax={0}
        currency="EUR"
        money={money}
        t={t}
      />,
    );
    expect(screen.getByText("No harvestable gains right now.")).toBeInTheDocument();
    expect(screen.getByText(t("harvest.subtitle"))).toBeInTheDocument();
  });

  it("renders two suggestions for one instrument in two depots without a duplicate-key warning and names both depots", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const depotA: HarvestSuggestion = {
      ...nvda,
      portfolioId: "p1",
      unrealizedGross: "400",
      unrealizedAdjusted: "400",
      harvestableGross: "400",
      taxSaving: "100",
    };
    const depotB: HarvestSuggestion = {
      ...nvda,
      portfolioId: "p2",
      unrealizedGross: "200",
      unrealizedAdjusted: "200",
      harvestableGross: "200",
      taxSaving: "50",
    };
    const uniqueOther: HarvestSuggestion = {
      instrumentId: "i-msft",
      portfolioId: "p1",
      unrealizedGross: "100",
      tfRate: "0",
      unrealizedAdjusted: "100",
      harvestableGross: "100",
      taxSaving: "25",
      instrument: { symbol: "MSFT", name: "Microsoft Corp.", assetClass: "equity", market: "US" },
    };
    const depotRefs = {
      p1: { name: "Trade Republic" },
      p2: { name: "ING Depot" },
    };

    try {
      render(
        <HarvestBox
          allowanceUsage={usage}
          suggestions={[depotA, depotB, uniqueOther]}
          combined={harvestSummary([depotA, depotB, uniqueOther], "592", "0.25")}
          depotRefs={depotRefs}
          hasForecast={false}
          estimatedTax={0}
          currency="EUR"
          money={money}
          t={t}
        />,
      );

      expect(errorSpy).not.toHaveBeenCalled();
      expect(screen.getAllByText(/Trade Republic/)).toHaveLength(2);
      expect(screen.getAllByText(/ING Depot/)).toHaveLength(2);
      // Summary footer disambiguates repeated symbols by depot rather than printing "NVDA, NVDA".
      const summary = screen.getByTestId("harvest-summary");
      expect(summary).toHaveTextContent("NVDA (Trade Republic), NVDA (ING Depot)");
      expect(summary.textContent).not.toContain("NVDA, NVDA");
    } finally {
      errorSpy.mockRestore();
    }
  });
});

function makeAllowanceUsage(overrides: Partial<AllowanceUsage> = {}): AllowanceUsage {
  return {
    year: 2026,
    allowanceAnnual: "1000",
    realizedGainsAdjusted: "0",
    incomeYtd: "0",
    vorabpauschaleAccrued: "2.93",
    vorabpauschaleCredited: "0",
    stockPot: { netGainLoss: "0", carryForwardApplied: "0.00", used: "0" },
    generalPot: { netGainLoss: "0", carryForwardApplied: "0.00", used: "0" },
    usedYtd: "0",
    taxableExcess: "0",
    remaining: "1000",
    taxRate: "0.25",
    taxSavingAvailable: "250",
    currency: "IDR",
    forecastIncomeRestOfYear: "0",
    projectedUsedFullYear: "0",
    projectedRemaining: "1000",
    projectedTaxSavingAvailable: "250",
    ...overrides,
  };
}

describe("VorabBox", () => {
  it("shows accrued and credited Vorabpauschale amounts", () => {
    render(
      <VorabBox
        allowanceUsage={makeAllowanceUsage({
          vorabpauschaleAccrued: "2.93",
          vorabpauschaleCredited: "1.10",
        })}
        money={money}
        t={t}
      />,
    );
    expect(screen.getByText("Rp 2.93")).toBeInTheDocument();
    expect(screen.getByText("Rp 1.1")).toBeInTheDocument();
  });
});

describe("VorabBox estimate flag", () => {
  it("labels the accrued figure as an estimate only when flagged", () => {
    const { rerender } = render(
      <VorabBox allowanceUsage={makeAllowanceUsage()} money={money} t={t} />,
    );
    expect(screen.queryByText(/Estimated from year-start/)).toBeNull();
    rerender(
      <VorabBox
        allowanceUsage={makeAllowanceUsage({ vorabpauschaleEstimated: true })}
        money={money}
        t={t}
      />,
    );
    expect(screen.getByText(/Estimated from year-start and year-end prices/)).toBeInTheDocument();
    expect(screen.getByText("Estimated")).toBeInTheDocument();
  });
});

describe("TaxLeadDe: how it is covered", () => {
  it("shows the taxable-excess branch when gains exceed the FSA, even in a year with a net trading loss", () => {
    // Stock pot loss, but dividends push taxableExcess above zero — the two-pot
    // system means a net trading loss does NOT imply no tax is owed.
    render(
      <TaxLeadDe
        estimatedTax="0"
        disposalCount={0}
        allowanceUsage={makeAllowanceUsage({
          realizedGainsAdjusted: "-5000",
          taxableExcess: "2000",
        })}
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText(/Taxable income exceeding FSA/)).toBeInTheDocument();
    expect(screen.queryByText(/losses carried forward/)).not.toBeInTheDocument();
  });

  it("draws the allowance solid and the taxable part above it hatched, both neutral", () => {
    render(
      <TaxLeadDe
        estimatedTax="96.44"
        disposalCount={0}
        allowanceUsage={makeAllowanceUsage({
          allowanceAnnual: "1000",
          usedYtd: "1000",
          taxableExcess: "365.64",
        })}
        money={money}
        locale="en"
        t={t}
      />,
    );
    const bar = screen.getByTestId("allowance-cover-bar");
    const excess = screen.getByTestId("allowance-cover-excess");
    expect(parseFloat(excess.style.width)).toBeCloseTo((365.64 / 1365.64) * 100, 3);
    expect(bar.innerHTML).not.toMatch(/success|destructive/);
    expect(screen.getByText("Rp 1,000 of Rp 1,000 allowance")).toBeInTheDocument();
  });

  it("shows the loss-carried-forward branch only when nothing is taxable and there's a net trading loss", () => {
    render(
      <TaxLeadDe
        estimatedTax="0"
        disposalCount={0}
        allowanceUsage={makeAllowanceUsage({
          realizedGainsAdjusted: "-500",
          taxableExcess: "0",
        })}
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText(/losses carried forward/)).toBeInTheDocument();
  });

  it("shows the FSA-covered branch when nothing is taxable and there's no net trading loss", () => {
    render(
      <TaxLeadDe
        estimatedTax="0"
        disposalCount={0}
        allowanceUsage={makeAllowanceUsage({ realizedGainsAdjusted: "400", taxableExcess: "0" })}
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText(/covered by your FSA allowance/)).toBeInTheDocument();
  });

  it("reads the carry-forward-applied amount from the pots, not raw configured figures", () => {
    render(
      <TaxLeadDe
        estimatedTax="0"
        disposalCount={0}
        allowanceUsage={makeAllowanceUsage({
          stockPot: { netGainLoss: "0", carryForwardApplied: "0.00", used: "0" },
          generalPot: { netGainLoss: "0", carryForwardApplied: "300.00", used: "0" },
        })}
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText(/Rp 300/)).toBeInTheDocument();
  });

  it("renders per-pot net gain/loss and used rows", () => {
    render(
      <TaxLeadDe
        estimatedTax="0"
        disposalCount={0}
        allowanceUsage={makeAllowanceUsage({
          stockPot: { netGainLoss: "-500", carryForwardApplied: "0.00", used: "150" },
          generalPot: { netGainLoss: "1200", carryForwardApplied: "0.00", used: "800" },
        })}
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText("Rp -500").className).toContain("text-destructive");
    expect(screen.getByText("Rp 150")).toBeInTheDocument();
    expect(screen.getByText("+Rp 1,200").className).toContain("text-success");
    expect(screen.getByText("Rp 800")).toBeInTheDocument();
    expect(screen.getByText("Stock pot")).toBeInTheDocument();
    expect(screen.getByText("General pot")).toBeInTheDocument();
  });

  it("hides carry-forward row when zero", () => {
    render(
      <TaxLeadDe
        estimatedTax="0"
        disposalCount={0}
        allowanceUsage={makeAllowanceUsage({
          stockPot: { netGainLoss: "100", carryForwardApplied: "0.00", used: "50" },
          generalPot: { netGainLoss: "200", carryForwardApplied: "0.00", used: "100" },
        })}
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.queryByText("Carry-forward")).not.toBeInTheDocument();
  });

  it("shows carry-forward row when non-zero", () => {
    render(
      <TaxLeadDe
        estimatedTax="0"
        disposalCount={0}
        allowanceUsage={makeAllowanceUsage({
          stockPot: { netGainLoss: "0", carryForwardApplied: "100.00", used: "0" },
          generalPot: { netGainLoss: "0", carryForwardApplied: "0.00", used: "0" },
        })}
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText("Carry-forward")).toBeInTheDocument();
  });
});

describe("DistributionBox", () => {
  const distribution: TaxDistribution = {
    holderAllowanceCap: "1000",
    totalAllocated: "1000",
    remainingToDistribute: "0",
    overAllocated: false,
  };

  it("renders the cap/allocated/remaining figures in EUR, not the display currency", () => {
    // The page's display currency may be IDR; the Sparerpauschbetrag is still €1,000.
    render(
      <DistributionBox
        depots={[]}
        distribution={{ ...distribution, currency: "EUR" }}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText("Allowance across depots")).toBeInTheDocument();
    expect(screen.getAllByText("€1,000").length).toBe(2); // cap + allocated (whole euros)
    expect(screen.queryByText(/IDR|Rp/)).not.toBeInTheDocument();
  });

  const depotA = {
    id: "p1",
    name: "Depot A",
    code: { owner: "code-yellow", country: "ink", depot: "code-green" },
  } as const;
  const depotB = {
    id: "p2",
    name: "Depot B",
    code: { owner: "code-yellow", country: "ink", depot: "code-orange" },
  } as const;

  it('lists each depot with its code and "used of allocated", in EUR', () => {
    render(
      <DistributionBox
        depots={[
          { ...depotA, allocated: "300", used: "214.6", taxableExcess: "0.00" },
          { ...depotB, allocated: "400.5", used: "0.00", taxableExcess: "0.00" },
        ]}
        distribution={{ ...distribution, currency: "EUR" }}
        locale="en"
        t={t}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Depot A€214.60 of €300");
    expect(items[1]).toHaveTextContent("Depot B€0.00 of €400.50");
    expect(items[0]!.querySelectorAll("[data-token]")).toHaveLength(3);
    // The bar is filled by usage (214.60 / 300), not by the depot's share of the cap.
    const fill = items[0]!.querySelector("[data-testid=allowance-bar] i") as HTMLElement;
    expect(parseFloat(fill.style.width)).toBeCloseTo((214.6 / 300) * 100, 3);
    expect(screen.queryByText(/taxed at its bank/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Each bank applies only its own FSA/)).not.toBeInTheDocument();
  });

  it("says in words when a depot is over its allocation", () => {
    render(
      <DistributionBox
        depots={[{ ...depotA, allocated: "300", used: "300.00", taxableExcess: "340.00" }]}
        distribution={{ ...distribution, currency: "EUR" }}
        locale="en"
        t={t}
      />,
    );
    const [item] = screen.getAllByRole("listitem");
    expect(item).toHaveTextContent("€300.00 of €300");
    expect(item).toHaveTextContent("€340.00 above its allowance, taxed at its bank");
    expect(screen.getByText(/Each bank applies only its own FSA/)).toBeInTheDocument();
    const fill = item!.querySelector("[data-testid=allowance-bar] i") as HTMLElement;
    expect(fill.style.width).toBe("100%");
  });

  it("names a depot without an FSA whose bank withholds tax, with no bar", () => {
    render(
      <DistributionBox
        depots={[{ ...depotB, allocated: "0", used: "0.00", taxableExcess: "147.24" }]}
        distribution={{ ...distribution, currency: "EUR" }}
        locale="en"
        t={t}
      />,
    );
    const [item] = screen.getAllByRole("listitem");
    expect(item).toHaveTextContent("Depot BNo FSA");
    expect(item).toHaveTextContent("€147.24 taxed at its bank");
    expect(item!.querySelector("[data-testid=allowance-bar]")).toBeNull();
  });

  it('shows an unknown usage as "—" with no bar, never as 0', () => {
    render(
      <DistributionBox
        depots={[{ ...depotA, allocated: "300", used: null, taxableExcess: null }]}
        distribution={{ ...distribution, currency: "EUR" }}
        locale="en"
        t={t}
      />,
    );
    const [item] = screen.getAllByRole("listitem");
    expect(item).toHaveTextContent("— of €300");
    expect(item).not.toHaveTextContent("€0");
    expect(item!.querySelector("[data-testid=allowance-bar]")).toBeNull();
  });

  it("defaults to EUR for a response that predates the currency field", () => {
    render(<DistributionBox depots={[]} distribution={distribution} locale="en" t={t} />);
    expect(screen.getAllByText("€1,000").length).toBe(2);
  });

  it("keeps cents on a non-whole euro amount", () => {
    render(
      <DistributionBox
        depots={[]}
        distribution={{ ...distribution, totalAllocated: "800.5", remainingToDistribute: "199.5" }}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText("€800.50")).toBeInTheDocument();
    expect(screen.getByText("€199.50")).toBeInTheDocument();
  });

  it("lets the long German label hyphenate on a narrow tile (soft hyphens)", () => {
    for (const msgs of [messages, idMessages]) {
      const desc = (msgs as unknown as { Tax: { distribution: { capDesc: string } } }).Tax
        .distribution.capDesc;
      expect(desc).toContain("Sparer\u00adpausch\u00adbetrag");
    }
  });

  it("flags over-allocation with a warning banner", () => {
    render(
      <DistributionBox
        depots={[]}
        distribution={{ ...distribution, totalAllocated: "1200", overAllocated: true }}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText(/exceeds the personal cap/)).toBeInTheDocument();
  });
});

describe("HarvestRow", () => {
  const suggestion: HarvestSuggestion = {
    instrumentId: "i-nio",
    portfolioId: "p1",
    unrealizedGross: "-184",
    tfRate: "0.3",
    unrealizedAdjusted: "-128.8",
    harvestableGross: "184",
    taxSaving: "49",
    instrument: { symbol: "NIO", name: "NIO Inc.", assetClass: "equity", market: "US" },
  };

  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("renders the harvest button linking to the prefilled sell draft for its depot", () => {
    render(<HarvestRow s={suggestion} money={money} t={t} />);
    expect(screen.getByText("· NIO Inc.", { exact: false })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Harvest" });
    expect(link).toHaveAttribute("href", "/tax?harvestInstrument=i-nio&harvestDepot=p1");
  });

  it("keeps the current scope and year on the harvest link", () => {
    window.history.replaceState(null, "", "/en/tax?scope=h:X&year=2025");
    render(<HarvestRow s={suggestion} money={money} t={t} />);
    const href = screen.getByRole("link", { name: "Harvest" }).getAttribute("href") ?? "";
    expect(href).toContain("harvestDepot=p1");
    expect(href).toContain("scope=h%3AX");
    expect(href).toContain("year=2025");
  });

  it("shows the Teilfreistellung note when a TF rate applies", () => {
    render(<HarvestRow s={suggestion} money={money} t={t} />);
    // The TF note is now folded into the row's single meta line.
    expect(screen.getByText(/TF 30% applied/)).toBeInTheDocument();
  });
});

describe("HarvestSummaryNote", () => {
  const amd: HarvestSuggestion = {
    instrumentId: "i1",
    portfolioId: "p1",
    unrealizedGross: "3360.35",
    tfRate: "0",
    unrealizedAdjusted: "3360.35",
    harvestableGross: "148.46",
    taxSaving: "37.12",
    instrument: { symbol: "AMD", name: "AMD Inc.", assetClass: "equity", market: "US" },
  };
  const msft: HarvestSuggestion = {
    instrumentId: "i2",
    portfolioId: "p1",
    unrealizedGross: "-96",
    tfRate: "0",
    unrealizedAdjusted: "-96",
    harvestableGross: "96",
    taxSaving: "25",
    instrument: { symbol: "MSFT", name: "Microsoft Corp.", assetClass: "equity", market: "US" },
  };
  const googl: HarvestSuggestion = {
    instrumentId: "i3",
    portfolioId: "p1",
    unrealizedGross: "50",
    tfRate: "0",
    unrealizedAdjusted: "50",
    harvestableGross: "50",
    taxSaving: "12",
    instrument: { symbol: "GOOGL", name: "Alphabet Inc.", assetClass: "equity", market: "US" },
  };

  it("names only the position(s) actually in the plan — not every listed suggestion (the reported bug)", () => {
    // 3 suggestions listed, but the plan only needed AMD — reproduces the live scenario
    // that prompted this fix: the old copy said "Harvest all 3" even though 2 of them
    // (MSFT, GOOGL) were never touched.
    render(
      <HarvestSummaryNote
        suggestions={[amd, msft, googl]}
        combined={{
          positionsUsed: 1,
          combinedHarvestableGross: "148.46",
          combinedTaxSaving: "37.12",
          plan: [{ instrumentId: "i1", grossTake: "148.46", adjustedTake: "148.46" }],
        }}
        money={money}
        t={t}
      />,
    );
    expect(screen.getByText(/Sell part of AMD/)).toBeInTheDocument();
    expect(screen.getByText(/Rp 148/)).toBeInTheDocument();
    expect(screen.getByText(/Rp 37/)).toBeInTheDocument();
    // The other two positions are named as untouched, not folded into the plan.
    expect(screen.getByText(/other 2 positions/)).toBeInTheDocument();
    expect(screen.queryByText(/MSFT/)).toBeNull();
    expect(screen.queryByText(/GOOGL/)).toBeNull();
    expect(screen.queryByText(/Harvest all/)).toBeNull();
  });

  it("uses the 'harvest all' phrasing when every listed suggestion is actually in the plan", () => {
    render(
      <HarvestSummaryNote
        suggestions={[amd, msft]}
        combined={{
          positionsUsed: 2,
          combinedHarvestableGross: "280",
          combinedTaxSaving: "74",
          plan: [
            { instrumentId: "i1", grossTake: "184", adjustedTake: "184" },
            { instrumentId: "i2", grossTake: "96", adjustedTake: "96" },
          ],
        }}
        money={money}
        t={t}
      />,
    );
    expect(screen.getByText(/Harvest all 2 positions \(AMD, MSFT\)/)).toBeInTheDocument();
    expect(screen.getByText(/Rp 280/)).toBeInTheDocument();
    expect(screen.getByText(/Rp 74/)).toBeInTheDocument();
    expect(screen.queryByText(/Sell part of/)).toBeNull();
  });

  it("renders nothing when there's nothing harvestable", () => {
    const { container } = render(
      <HarvestSummaryNote
        suggestions={[
          {
            instrumentId: "i1",
            portfolioId: "p1",
            unrealizedGross: "0",
            tfRate: "0",
            unrealizedAdjusted: "0",
            harvestableGross: "0",
            taxSaving: "0",
            instrument: null,
          },
        ]}
        combined={{
          positionsUsed: 0,
          combinedHarvestableGross: "0",
          combinedTaxSaving: "0",
          plan: [],
        }}
        money={money}
        t={t}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ForecastBox", () => {
  it("shows the expected income, the projections and the gross-estimate note", () => {
    render(
      <ForecastBox
        allowanceUsage={makeAllowanceUsage({
          forecastIncomeRestOfYear: "79.94",
          projectedUsedFullYear: "240.51",
          projectedRemaining: "759.49",
          projectedTaxSavingAvailable: "200.32",
        })}
        money={money}
        t={t}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Expected dividends & coupons" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Rp 79.94")).toBeInTheDocument();
    expect(screen.getByText("Rp 240.51")).toBeInTheDocument();
    expect(screen.getByText("Projected tax saving: Rp 200.32")).toBeInTheDocument();
    expect(screen.getByText(/Gross estimates/)).toBeInTheDocument();
  });
});

describe("HarvestBox without an allowance", () => {
  it("draws an empty bar, not a full one, when the allowance is 0 (e.g. no EUR rate)", () => {
    render(
      <HarvestBox
        allowanceUsage={{
          allowanceAnnual: "0",
          usedYtd: "0",
          remaining: "0",
          taxSavingAvailable: "0",
          taxableExcess: "0",
        }}
        suggestions={[]}
        combined={harvestSummary([], "0", "0.25")}
        hasForecast={false}
        estimatedTax={0}
        currency="EUR"
        money={money}
        t={t}
      />,
    );
    const fill = screen.getByTestId("allowance-bar").firstElementChild as HTMLElement;
    expect(fill.style.width).toBe("0%");
  });
});

describe("TaxLeadDe without an allowance", () => {
  it("doesn't call a zero year covered by an allowance that isn't there", () => {
    render(
      <TaxLeadDe
        estimatedTax="0"
        disposalCount={0}
        allowanceUsage={makeAllowanceUsage({ allowanceAnnual: "0", taxableExcess: "0" })}
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText(/No FSA configured/)).toBeInTheDocument();
    expect(screen.queryByText(/covered by your FSA allowance/)).toBeNull();
    expect(screen.getByText("No tax owed — nothing taxable this year")).toBeInTheDocument();
  });
});

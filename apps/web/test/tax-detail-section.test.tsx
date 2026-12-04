import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { TaxHolderDe, TaxHolderId } from "../src/app/[locale]/(app)/tax/tax-detail-section";
import type { TaxYearDetail } from "../src/lib/server-api";
import type { TaxSummaryHolderWithCarryForward } from "../src/lib/server-api/_shared";
import type { TaxTranslator } from "../src/components/tax/tax-cards";

// One holder's boxes on the Tax page's bento grid. jsdom has no layout, so these pin which
// boxes render and the placement classes they get (see `tax-bento-layout.test.ts`).

const t: TaxTranslator = (key) => key;
const money = (n: string | number) => `IDR ${n}`;

const idDetail = {
  currency: "IDR",
  disposals: [],
  totalProceeds: "0",
  totalGain: "0",
  dividendRows: [],
  dividendTotalsByCurrency: [],
  byYear: [],
  indonesianFinalTax: {
    disposals: [],
    totalProceeds: "0",
    totalSalesTax: "0",
    income: [
      {
        symbol: "BBCA",
        currency: "IDR",
        category: "domestic_dividend",
        rate: "0.10",
        gross: "264000",
        tax: "26400.00",
        net: "237600.00",
        withheldAtSource: false,
        taxBasis: "estimated",
        foreignTaxWithheld: null,
      },
    ],
    incomeByCategory: [],
    totalIncomeGross: "264000",
    totalIncomeTax: "26400",
    totalIncomeNet: "237600",
    foreignIncomeGross: "0",
    foreignTaxWithheld: "0",
    estimatedTax: "26400",
    taxWithheldAtSource: "0",
    taxToSelfPay: "26400",
    byYear: [],
  },
} as unknown as TaxYearDetail;

function renderId() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <section>
        <TaxHolderId detail={idDetail} money={money} currency="IDR" locale="en" year={2026} t={t} />
      </section>
    </NextIntlClientProvider>,
  );
}

const boxTitles = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

describe("TaxHolderId", () => {
  it("renders the estimate, the sales and the income boxes, placed on the grid", () => {
    renderId();
    expect(boxTitles()).toEqual([
      "id.hero.estimatedTax",
      "Share sales · 0.1% final",
      "Investment income · final tax by type",
    ]);
    // No foreign income and no years: those boxes are left out, not rendered empty.
    expect(screen.queryByText("Foreign income · not in the estimate")).toBeNull();
    const hero = screen.getByRole("heading", { name: "id.hero.estimatedTax" }).closest("section")!;
    expect(hero.className).toContain("@min-[72rem]:col-span-5");
    // The final-tax footnote sits in the estimate box.
    expect(hero).toHaveTextContent("id.footnote");
  });

  it("says so when the breakdown is missing", () => {
    render(
      <TaxHolderId detail={null} money={money} currency="IDR" locale="en" year={2026} t={t} />,
    );
    expect(screen.getByText("id.unavailable")).toBeInTheDocument();
  });
});

const usage = {
  year: 2026,
  allowanceAnnual: "1000",
  realizedGainsAdjusted: "0",
  incomeYtd: "160",
  vorabpauschaleAccrued: "0",
  vorabpauschaleCredited: "0",
  stockPot: { netGainLoss: "0", carryForwardApplied: "0", used: "0" },
  generalPot: { netGainLoss: "160", carryForwardApplied: "0", used: "160" },
  usedYtd: "160",
  taxableExcess: "0",
  remaining: "840",
  taxRate: "0.26375",
  taxSavingAvailable: "221.40",
  currency: "EUR",
  forecastIncomeRestOfYear: "0",
  projectedUsedFullYear: "160",
  projectedRemaining: "840",
  projectedTaxSavingAvailable: "221.40",
};

const deEntry = (over: Partial<TaxSummaryHolderWithCarryForward> = {}) =>
  ({
    holder: { id: "h1", name: "Holder", taxAllowanceAnnual: "1000" },
    year: 2026,
    currency: "EUR",
    allowanceUsage: usage,
    harvestSuggestions: [],
    accountHolderId: null,
    ...over,
  }) as unknown as TaxSummaryHolderWithCarryForward;

function renderDe(entry: TaxSummaryHolderWithCarryForward, detail: TaxYearDetail | null) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TaxHolderDe entry={entry} detail={detail} depots={[]} locale="en" t={t} />
    </NextIntlClientProvider>,
  );
}

describe("TaxHolderDe", () => {
  it("leaves out the boxes it has no data for, and the rows close up", () => {
    renderDe(deEntry(), null);
    // No distribution, no forecast, no account holder (no carry-forward editor), no detail.
    expect(boxTitles()).toEqual([
      "hero.estimatedTax",
      "coverage.title",
      "vorabpauschale.title",
      "harvest.title",
    ]);
    // Two boxes in the first desktop row, one in the second: they take the row between them.
    const hero = screen.getByRole("heading", { name: "hero.estimatedTax" }).closest("section")!;
    expect(hero.className).toContain("@min-[72rem]:col-span-6");
    const vorab = screen.getByRole("heading", { name: "vorabpauschale.title" }).closest("section")!;
    expect(vorab.className).toContain("@min-[72rem]:col-span-14");
    expect(screen.getByText("footnote")).toBeInTheDocument();
  });

  it("adds the distribution, forecast and tables when they are there", () => {
    renderDe(
      deEntry({
        allowanceUsage: { ...usage, forecastIncomeRestOfYear: "80" },
        distribution: {
          holderAllowanceCap: "1000",
          totalAllocated: "1000",
          remainingToDistribute: "0",
          overAllocated: false,
        },
      }),
      {
        currency: "EUR",
        disposals: [],
        totalProceeds: "0",
        totalGain: "0",
        dividendRows: [],
        dividendTotalsByCurrency: [],
        byYear: [],
      } as unknown as TaxYearDetail,
    );
    expect(boxTitles()).toEqual([
      "hero.estimatedTax",
      "coverage.title",
      "distribution.title",
      "vorabpauschale.title",
      "forecast.label",
      "harvest.title",
      "Realized gains · Abgeltungsteuer",
      "Investment income · tax withheld",
    ]);
  });

  it("renders nothing without allowance data", () => {
    const { container } = renderDe(deEntry({ allowanceUsage: undefined }), null);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("pinned first column in a totals row", () => {
  it("matches the footer's background", () => {
    const css = readFileSync(resolve(__dirname, "../src/app/globals.css"), "utf8");
    // Just that utility's block: from its opening to the next top-level closing brace.
    const start = css.indexOf("@utility sticky-first-col");
    const rule = css.slice(start, css.indexOf("\n}\n", start) + 2);
    expect(rule).toMatch(/tfoot :is\(th, td\):first-child \{\s*background-color: var\(--card-2\)/);
    // Row hover only applies in the body, so a hovered totals row stays one tone.
    expect(rule).toContain("& tbody tr:hover > :is(th, td):first-child");
    expect(rule).not.toMatch(/^\s*& tr:hover/m);
  });
});

describe("totals row hover", () => {
  it("doesn't highlight header or footer rows, so their pinned cells stay one tone", async () => {
    const { Table, TableHeader, TableHead, TableFooter, TableRow, TableCell } =
      await import("../src/components/ui/table");
    const { container } = render(
      <Table caption="Test table" edgeAffordance>
        <TableHeader>
          <TableRow>
            <TableHead>Source</TableHead>
          </TableRow>
        </TableHeader>
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
          </TableRow>
        </TableFooter>
      </Table>,
    );
    expect(container.querySelector("tfoot")!.getAttribute("class")).toContain(
      "[&_tr]:hover:bg-transparent",
    );
    expect(container.querySelector("thead")!.getAttribute("class")).toContain(
      "[&_tr]:hover:bg-transparent",
    );
  });
});

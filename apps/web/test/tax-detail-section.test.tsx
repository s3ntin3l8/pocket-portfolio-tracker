import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { TaxHolderDe, TaxHolderId } from "../src/app/[locale]/(app)/tax/tax-detail-section";
import type { DataFailure } from "../src/lib/data-status";
import type { TaxYearDetail } from "../src/lib/server-api";
import type { TaxSummaryHolderWithCarryForward } from "../src/lib/server-api/_shared";
import type { TaxTranslator } from "../src/components/tax/tax-cards";
import type { TaxYearSummaryEntry, YearLedger } from "@portfolio/api-client";
import { followHistory } from "./url-search-params-utils";

vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  ...(await import("./url-search-params-utils")).navigationHooks,
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

let stopFollowing: () => void;
beforeEach(() => {
  stopFollowing = followHistory("/en/tax");
});
afterEach(() => stopFollowing());

// One holder's Tax report in its three tiers. jsdom has no layout, so these pin which boxes
// render, in which tier and order (the headings, in document order), and which column.

const t: TaxTranslator = (key) => key;
const money = (n: string | number) => `IDR ${n}`;

const idDetail = {
  currency: "IDR",
  disposals: [],
  totalProceeds: "0",
  totalGain: "0",
  dividendRows: [],
  dividendTotalsByCurrency: [],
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
    selfPay: [
      {
        transactionId: "t1",
        instrumentId: "bbca",
        symbol: "BBCA",
        currency: "IDR",
        paidOn: "2026-10-08",
        gross: "264000",
        tax: "26400.00",
        dueDate: "2026-11-15",
      },
    ],
    byYear: [],
  },
} as unknown as TaxYearDetail;

function renderId() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <section>
        <TaxHolderId
          detail={idDetail}
          money={money}
          currency="IDR"
          locale="en"
          year={2026}
          holderKey="h1"
          t={t}
        />
      </section>
    </NextIntlClientProvider>,
  );
}

const boxTitles = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

describe("TaxHolderId", () => {
  it("draws the three tiers: lead, the tax you pay yourself, then the evidence", () => {
    renderId();
    expect(boxTitles()).toEqual([
      "lead.coverage",
      "tiers.act.title",
      "id.selfPay.title",
      "id.about.title",
      "id.about.foreignTitle",
      "tiers.evidence.title",
      "Share sales · 0.1% final",
      "Investment income · final tax by type",
    ]);
    // No foreign income and no years: those boxes are left out, not rendered empty.
    expect(screen.queryByText("Foreign income · not in the estimate")).toBeNull();
    // The side boxes sit in the side column; the lead in the main column.
    const side = screen
      .getByRole("heading", { name: "id.about.title" })
      .closest("[data-slot=settings-side]");
    expect(side).not.toBeNull();
    expect(
      screen.getByRole("region", { name: "lead.label" }).closest("[data-slot=settings-main]"),
    ).not.toBeNull();
    // A domestic dividend's tax is the holder's to pay: listed under tier 2.
    const selfPay = screen.getByRole("region", { name: "id.selfPay.title" });
    expect(selfPay).toHaveTextContent("BBCA");
  });

  it("lists each self-paid payment with its tax and due date, one row per payment", () => {
    const base = idDetail.indonesianFinalTax!;
    const detail = {
      ...idDetail,
      indonesianFinalTax: {
        ...base,
        selfPay: [
          ...base.selfPay,
          {
            transactionId: "t2",
            instrumentId: "bbca",
            symbol: "BBCA",
            currency: "IDR",
            paidOn: "2026-12-20",
            gross: "100000",
            tax: "10000.00",
            dueDate: "2027-01-15",
          },
        ],
      },
    } as unknown as TaxYearDetail;
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <section>
          <TaxHolderId
            detail={detail}
            money={money}
            currency="IDR"
            locale="en"
            year={2026}
            holderKey="h1"
            t={t}
          />
        </section>
      </NextIntlClientProvider>,
    );
    const rows = within(screen.getByRole("region", { name: "id.selfPay.title" })).getAllByRole(
      "listitem",
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("id.selfPay.paid");
    expect(rows[0]).toHaveTextContent("id.selfPay.due");
    expect(rows[0]).toHaveTextContent("26,400");
    expect(rows[1]).toHaveTextContent("10,000");
  });

  it("says nothing is to pay when no payment is listed", () => {
    const detail = {
      ...idDetail,
      indonesianFinalTax: { ...idDetail.indonesianFinalTax, selfPay: [] },
    } as unknown as TaxYearDetail;
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <section>
          <TaxHolderId
            detail={detail}
            money={money}
            currency="IDR"
            locale="en"
            year={2026}
            holderKey="h1"
            t={t}
          />
        </section>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("id.selfPay.none")).toBeInTheDocument();
  });

  it("treats a payload without selfPay (an older API) as nothing to pay", () => {
    const detail = {
      ...idDetail,
      indonesianFinalTax: { ...idDetail.indonesianFinalTax, selfPay: undefined },
    } as unknown as TaxYearDetail;
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <section>
          <TaxHolderId
            detail={detail}
            money={money}
            currency="IDR"
            locale="en"
            year={2026}
            holderKey="h1"
            t={t}
          />
        </section>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("id.selfPay.none")).toBeInTheDocument();
  });

  it("lists the expected dividends and coupons with their final tax beside the self-pay box", () => {
    const detail = {
      ...idDetail,
      indonesianFinalTax: {
        ...idDetail.indonesianFinalTax,
        expected: [
          {
            instrumentId: "b",
            symbol: "SBR015T2",
            kind: "coupon",
            date: "2026-12-15",
            currency: "IDR",
            category: "bond_interest",
            rate: "0.10",
            gross: "59167",
            tax: "5916.70",
            withheldAtSource: true,
            estimated: true,
          },
          {
            instrumentId: "f",
            symbol: "RDSN",
            kind: "dividend",
            date: "2026-12-20",
            currency: "IDR",
            category: "fund_distribution",
            rate: "0",
            gross: "100000",
            tax: "0.00",
            withheldAtSource: false,
            estimated: true,
          },
        ],
      },
    } as unknown as TaxYearDetail;
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TaxHolderId
          detail={detail}
          money={money}
          currency="IDR"
          locale="en"
          year={2026}
          holderKey="h1"
          t={t}
        />
      </NextIntlClientProvider>,
    );
    const box = screen.getByRole("region", { name: "id.expected.title" });
    expect(box).toHaveTextContent("SBR015T2");
    expect(box).toHaveTextContent("id.expected.taxWithheld");
    // A 0% category says so instead of showing a zero tax.
    expect(box).toHaveTextContent("RDSN");
    expect(box).toHaveTextContent("id.expected.notTaxed");
    const titles = boxTitles();
    expect(titles.indexOf("id.expected.title")).toBe(titles.indexOf("id.selfPay.title") + 1);
  });

  it("says so when the breakdown is missing", () => {
    render(
      <TaxHolderId
        detail={null}
        money={money}
        currency="IDR"
        locale="en"
        year={2026}
        holderKey="h1"
        t={t}
      />,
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

function renderDe(
  entry: TaxSummaryHolderWithCarryForward,
  detail: TaxYearDetail | null,
  extras?: {
    summary?: TaxYearSummaryEntry & { regime: "DE" };
    ledger?: YearLedger;
    failure?: DataFailure;
  },
) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TaxHolderDe
        entry={entry}
        detail={detail}
        failure={extras?.failure}
        summary={extras?.summary}
        ledger={extras?.ledger}
        depots={[]}
        locale="en"
        t={t}
      />
    </NextIntlClientProvider>,
  );
}

describe("TaxHolderDe", () => {
  it("leaves out the boxes it has no data for", () => {
    renderDe(deEntry(), null);
    // No distribution, no forecast, no account holder (no carry-forward editor), no detail,
    // no year summary and no ledger.
    expect(boxTitles()).toEqual([
      "lead.coverage",
      "tiers.act.title",
      "harvest.title",
      "about.title",
      "tiers.evidence.title",
      "vorabpauschale.title",
    ]);
    // Alone in the evidence grid, the Vorabpauschale spans the row.
    const vorab = screen.getByRole("heading", { name: "vorabpauschale.title" }).closest("section")!;
    expect(vorab.className).toContain("tab:col-span-2");
    expect(screen.getByText("footnote")).toBeInTheDocument();
    // No "Figures for the tax return" button: that page doesn't exist yet.
    expect(screen.queryByRole("link", { name: /tax return/i })).toBeNull();
  });

  it("adds the distribution, forecast, tables, drill-downs and by year when they are there", () => {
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
      } as unknown as TaxYearDetail,
      { summary: SUMMARY, ledger: LEDGER },
    );
    expect(boxTitles()).toEqual([
      "lead.coverage",
      "tiers.act.title",
      "distribution.title",
      "forecast.label",
      "harvest.title",
      "about.title",
      "tiers.evidence.title",
      "Realized gains",
      "Investment income and tax withheld",
      "vorabpauschale.title",
      "Tax withheld by kind",
      "Foreign tax by country",
      "By year",
    ]);
    // The foreign tax the bank already credited is never guessed.
    expect(screen.getByTestId("bank-credited")).toHaveTextContent(
      "Foreign tax your bank already creditedNot known",
    );
  });

  it("shows a failed detail load as a failure, not as a year without sales", () => {
    renderDe(deEntry(), null, { failure: { status: "unavailable" } });
    expect(screen.getByText(messages.DataState.unavailableTitle)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: messages.DataState.retry })).toBeInTheDocument();
    // The lead box states no count of sales; the figures from /networth/tax still render.
    expect(screen.queryByText("hero.realizedGainsDesc")).toBeNull();
    expect(screen.getByText("lead.realizedGains")).toBeInTheDocument();
    expect(screen.getByText("lead.allowanceUsed")).toBeInTheDocument();
  });

  it("renders nothing without allowance data", () => {
    const { container } = renderDe(deEntry({ allowanceUsage: undefined }), null);
    expect(container).toBeEmptyDOMElement();
  });
});

const zeroGl = { gains: "0.00", losses: "0.00", net: "0.00" };
const zeroForeign = {
  withheld: "0.00",
  creditableBeforeCap: "0.00",
  credited: "0.00",
  notCreditable: "0.00",
};
const SUMMARY = {
  regime: "DE",
  holder: {
    id: "h1",
    taxAllowanceAnnual: "1000",
    capitalGainsTaxRate: null,
    churchTax: null,
    taxResidence: null,
  },
  year: 2026,
  currency: "EUR",
  fxMissingCurrencies: [],
  summary: {
    withheld: {
      kapitalertragsteuer: "10.00",
      solidaritaetszuschlag: "0.55",
      kirchensteuer: "0.00",
      quellensteuer: "2.99",
      notItemised: "0.00",
      total: "13.54",
      transactions: { itemised: 2, notItemised: 0 },
      transactionIds: {
        kapitalertragsteuer: ["t1"],
        solidaritaetszuschlag: ["t1"],
        kirchensteuer: [],
        quellensteuer: ["t2"],
        notItemised: [],
      },
    },
    foreignTax: {
      ...zeroForeign,
      withheld: "2.99",
      byCountry: [{ ...zeroForeign, withheld: "2.99", country: "US", transactionIds: ["t2"] }],
      bankCredited: { status: "unavailable", reason: "not_in_source_documents" },
    },
    disposals: { stock: { gross: zeroGl, afterPartialExemption: zeroGl } },
  },
} as unknown as TaxYearSummaryEntry & { regime: "DE" };

const LEDGER: YearLedger = {
  currency: "EUR",
  regime: "DE",
  years: [
    {
      year: 2026,
      ytd: true,
      netContributed: "0",
      income: {
        net: "150",
        taxWithheld: "10",
        gross: "160",
        payments: 3,
        cashInterest: "0",
        expectedRestOfYear: null,
      },
      realizedGains: "0",
      fees: { order: "0", savingsPlan: "0", account: "0", financing: "0", other: "0", total: "0" },
      tax: { estimated: "0.00", allowanceUsed: "160.00", unavailable: null, partial: false },
      netWorthYearEnd: null,
      netWorthYearStart: null,
      gain: null,
      twr: null,
      xirr: null,
    },
  ],
  basis: { costBasisMode: "purchase_price", realizedMethod: "average", currentSettings: true },
  fxMissingCurrencies: [],
};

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

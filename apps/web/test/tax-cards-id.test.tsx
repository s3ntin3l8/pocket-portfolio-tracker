import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import { TaxLeadId } from "../src/components/reports/tax/tax-lead";
import {
  DividendsTable,
  IdIncomeTable,
  IdForeignIncomeTable,
  IdByYearTable,
} from "../src/components/tax/tax-tables";
import { TAXED_INCOME_TYPES, type IdIncomeTax } from "@portfolio/core";
import { wrapClient, CURRENCY, LOCALE, money, t } from "./tax-cards-helpers";

// ---------------------------------------------------------------------------
// Indonesian final-tax components
// ---------------------------------------------------------------------------
// IdSalesTable now lives in ./disposal-table.tsx alongside its German counterpart
// DisposalTable — see disposal-table.test.tsx for both.

const incomeRow = (o: Partial<IdIncomeTax> & Pick<IdIncomeTax, "symbol" | "category">) =>
  ({
    currency: "IDR",
    rate: "0.10",
    exemption: null,
    gross: "0",
    tax: "0",
    net: "0",
    withheldAtSource: false,
    taxBasis: "estimated",
    foreignTaxWithheld: null,
    ...o,
  }) satisfies IdIncomeTax;

describe("IdIncomeTable", () => {
  it("shows each income type with its own rate and marks withheld tax", () => {
    wrapClient(
      <IdIncomeTable
        rows={[
          incomeRow({
            symbol: "BBCA",
            category: "domestic_dividend",
            gross: "420000",
            tax: "42000.00",
            net: "378000.00",
          }),
          incomeRow({
            symbol: "ORI023",
            category: "bond_interest",
            gross: "300000",
            tax: "30000.00",
            net: "270000.00",
            withheldAtSource: true,
          }),
          incomeRow({
            symbol: "interest",
            category: "deposit_interest",
            rate: "0.20",
            gross: "250000",
            tax: "40000.00",
            net: "210000.00",
            withheldAtSource: true,
            taxBasis: "recorded",
          }),
          incomeRow({
            symbol: "SBR012",
            category: "bond_interest",
            gross: "100000",
            tax: "12500.00",
            net: "87500.00",
            withheldAtSource: true,
            taxBasis: "mixed",
          }),
          incomeRow({
            symbol: "RDSAHAM",
            category: "fund_distribution",
            rate: "0",
            gross: "50000",
            tax: "0.00",
            net: "50000.00",
            taxBasis: null,
          }),
        ]}
        totalIncomeGross="1120000"
        totalIncomeTax="124500.00"
        totalIncomeNet="995500.00"
        currency={CURRENCY}
        locale={LOCALE}
        year={2026}
      />,
    );
    expect(screen.getByText("Investment income · final tax by type")).toBeInTheDocument();
    expect(screen.queryByText(/10% final$/)).toBeNull();
    expect(screen.getByText("Dividend · 10%")).toBeInTheDocument();
    expect(screen.getAllByText("Bond interest · 10%")).toHaveLength(2);
    expect(screen.getByText("Bank interest · 20%")).toBeInTheDocument();
    expect(screen.getByText("Fund distribution · 0%")).toBeInTheDocument();
    // Withheld tax doesn't read as tax still to pay; a dividend's does.
    expect(screen.getByText("withheld at source")).toBeInTheDocument();
    expect(screen.getByText("withheld (as recorded)")).toBeInTheDocument();
    // Part recorded, part at the rate: not presented as entirely recorded.
    expect(screen.getByText("withheld (partly as recorded)")).toBeInTheDocument();
    expect(screen.getByText("you pay")).toBeInTheDocument();
    expect(screen.getByText("not taxed")).toBeInTheDocument();
    expect(screen.getAllByText("IDR 124,500").length).toBeGreaterThan(0);
    // One note per category present, including the reinvestment and Rp7.5M rules.
    expect(screen.getByText(messages.Tax.id.notes.domestic_dividend)).toBeInTheDocument();
    expect(messages.Tax.id.notes.domestic_dividend).toMatch(/reinvest.*3 years/);
    expect(screen.getByText(messages.Tax.id.notes.deposit_interest)).toBeInTheDocument();
    expect(messages.Tax.id.notes.deposit_interest).toMatch(/Rp7\.5 million/);
    expect(messages.Tax.id.notes.deposit_interest).toMatch(/one portfolio as one bank/);
    expect(messages.Tax.id.notes.deposit_interest).not.toMatch(/isn't applied/);
    expect(screen.getByText(messages.Tax.id.notes.bond_interest)).toBeInTheDocument();
    expect(screen.getByText(messages.Tax.id.notes.fund_distribution)).toBeInTheDocument();
  });

  it("shows exempt bank interest as exempt, in the gross but with no tax", () => {
    wrapClient(
      <IdIncomeTable
        rows={[
          incomeRow({
            symbol: "Cash interest · IDR",
            cashSource: { type: "interest", currency: "IDR" },
            category: "deposit_interest",
            rate: "0",
            exemption: "small_balance",
            gross: "60000",
            tax: "0.00",
            net: "60000.00",
            withheldAtSource: true,
            taxBasis: null,
          }),
          incomeRow({
            symbol: "Cash interest · IDR",
            cashSource: { type: "interest", currency: "IDR" },
            category: "deposit_interest",
            rate: "0.20",
            gross: "40000",
            tax: "8000.00",
            net: "32000.00",
            withheldAtSource: true,
          }),
        ]}
        totalIncomeGross="100000"
        totalIncomeTax="8000.00"
        totalIncomeNet="92000.00"
        currency={CURRENCY}
        locale={LOCALE}
        year={2026}
      />,
    );
    expect(screen.getByText("Bank interest · exempt (balance ≤ Rp7.5M)")).toBeInTheDocument();
    expect(screen.getByText("Bank interest · 20%")).toBeInTheDocument();
    // Nothing is withheld on exempt interest; only the taxed row says "withheld".
    expect(screen.getByText("exempt")).toBeInTheDocument();
    expect(screen.getAllByText("withheld at source")).toHaveLength(1);
    // The exempt gross is in the total; the tax total is the taxed row's only.
    expect(screen.getByText("IDR 100,000")).toBeInTheDocument();
    expect(screen.getAllByText("IDR 8,000").length).toBeGreaterThan(0);
  });

  it("labels exempt bank interest in Indonesian too", () => {
    expect(idMessages.Tax.id.exemption.small_balance).toBe("dikecualikan (saldo ≤ Rp7,5 juta)");
    expect(idMessages.Tax.id.incomeTable.exempt).toBe("dikecualikan");
    expect(idMessages.Tax.id.notes.deposit_interest).toMatch(/satu portofolio sebagai satu bank/);
  });

  it("only lists the notes of the categories present", () => {
    wrapClient(
      <IdIncomeTable
        rows={[incomeRow({ symbol: "BBCA", category: "domestic_dividend", gross: "100" })]}
        totalIncomeGross="100"
        totalIncomeTax="10"
        totalIncomeNet="90"
        currency={CURRENCY}
        locale={LOCALE}
        year={2026}
      />,
    );
    expect(screen.getByText(messages.Tax.id.notes.domestic_dividend)).toBeInTheDocument();
    expect(screen.queryByText(messages.Tax.id.notes.deposit_interest)).toBeNull();
  });

  it("renders the empty state when there's no investment income (ID)", () => {
    wrapClient(
      <IdIncomeTable
        rows={[]}
        totalIncomeGross="0"
        totalIncomeTax="0"
        totalIncomeNet="0"
        currency={CURRENCY}
        locale={LOCALE}
        year={2026}
      />,
    );
    expect(screen.getByText(/No Indonesian investment income/)).toBeInTheDocument();
  });
});

describe("IdForeignIncomeTable", () => {
  it("lists foreign income with the foreign tax withheld, outside the estimate", () => {
    wrapClient(
      <IdForeignIncomeTable
        rows={[
          incomeRow({
            symbol: "AAPL",
            category: "foreign",
            rate: null,
            gross: "1840000",
            tax: null,
            net: null,
            taxBasis: null,
            foreignTaxWithheld: "240000",
          }),
        ]}
        foreignIncomeGross="1840000"
        foreignTaxWithheld="240000"
        currency={CURRENCY}
        locale={LOCALE}
      />,
    );
    expect(screen.getByText("Foreign income · not in the estimate")).toBeInTheDocument();
    expect(screen.getByText("AAPL")).toBeInTheDocument();
    expect(screen.getAllByText("IDR 1,840,000").length).toBe(2);
    expect(screen.getAllByText("IDR 240,000").length).toBe(2);
    expect(screen.getByText(/marginal rate \(5–35%\).*credit for foreign tax/)).toBeInTheDocument();
  });

  it("renders nothing without foreign income", () => {
    const { container } = wrapClient(
      <IdForeignIncomeTable
        rows={[]}
        foreignIncomeGross="0"
        foreignTaxWithheld="0"
        currency={CURRENCY}
        locale={LOCALE}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("IdByYearTable", () => {
  it("renders every year's Est. tax column, not just the current year", () => {
    wrapClient(
      <IdByYearTable
        rows={[
          {
            year: 2026,
            realized: "324000",
            income: "1284000",
            foreignIncome: "0",
            tax: "128724.00",
          },
          {
            year: 2025,
            realized: "1940000",
            income: "2110000",
            foreignIncome: "555000",
            tax: "212940.00",
          },
        ]}
        currency={CURRENCY}
        locale={LOCALE}
      />,
    );
    const years = screen.getAllByText(/^(2026|2025)$/).map((el) => el.textContent);
    expect(years).toEqual(["2026", "2025"]);
    expect(screen.getByText("IDR 128,724")).toBeInTheDocument();
    expect(screen.getByText("IDR 212,940")).toBeInTheDocument();
    // Foreign income has its own column and is not part of Est. tax.
    expect(screen.getByRole("columnheader", { name: /Foreign income/ })).toBeInTheDocument();
    expect(screen.getByText("IDR 555,000")).toBeInTheDocument();
  });

  it("renders nothing when there are no years", () => {
    const { container } = wrapClient(
      <IdByYearTable rows={[]} currency={CURRENCY} locale={LOCALE} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

// ---------------------------------------------------------------------------
// Cash income (no paying instrument) — a readable label, never the type key
// ---------------------------------------------------------------------------

describe("cash income labels", () => {
  it("has a label for every cash income type, in en and id", () => {
    for (const type of TAXED_INCOME_TYPES) {
      for (const m of [messages, idMessages]) {
        const label = (m.Tax.cashSource as Record<string, string>)[type];
        expect(label, type).toMatch(/\{currency\}/);
      }
    }
  });

  const cashRow = (currency: string, o: Partial<IdIncomeTax> = {}) =>
    incomeRow({
      // What the API sent before it labelled cash rows: the bare type key.
      symbol: "interest",
      cashSource: { type: "interest", currency },
      ...o,
    } as Partial<IdIncomeTax> & Pick<IdIncomeTax, "symbol" | "category">);

  it("labels foreign cash interest by type and its own currency", () => {
    wrapClient(
      <IdForeignIncomeTable
        rows={[
          cashRow("EUR", {
            category: "foreign",
            rate: null,
            gross: "676237",
            tax: null,
            net: null,
            taxBasis: null,
            foreignTaxWithheld: "0",
          }),
          cashRow("USD", {
            category: "foreign",
            rate: null,
            gross: "1000",
            tax: null,
            net: null,
            taxBasis: null,
            foreignTaxWithheld: "0",
          }),
        ]}
        foreignIncomeGross="677237"
        foreignTaxWithheld="0"
        currency={CURRENCY}
        locale={LOCALE}
      />,
    );
    expect(screen.getByText("Cash interest · EUR")).toBeInTheDocument();
    expect(screen.getByText("Cash interest · USD")).toBeInTheDocument();
    expect(screen.queryByText("interest")).toBeNull();
  });

  it("labels IDR cash interest in the domestic table, in Indonesian too", () => {
    const rows = [
      cashRow("IDR", {
        category: "deposit_interest",
        rate: "0.20",
        gross: "250000",
        tax: "50000.00",
        net: "200000.00",
        withheldAtSource: true,
      }),
    ];
    const table = (
      <IdIncomeTable
        rows={rows}
        totalIncomeGross="250000"
        totalIncomeTax="50000"
        totalIncomeNet="200000"
        currency={CURRENCY}
        locale={LOCALE}
        year={2026}
      />
    );
    const { unmount } = wrapClient(table);
    expect(screen.getByText("Cash interest · IDR")).toBeInTheDocument();
    expect(screen.queryByText("interest")).toBeNull();
    unmount();
    render(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        {table}
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Bunga tunai · IDR")).toBeInTheDocument();
  });

  it("labels German-table cash income that has no description", () => {
    wrapClient(
      <DividendsTable
        rows={[
          {
            symbol: "interest",
            cashType: "interest",
            // Stored lower-case: the label still reads "EUR", as the ID tables do.
            currency: "eur",
            gross: "12",
            tax: "3",
            net: "9",
          },
        ]}
        totalsByCurrency={[{ currency: "eur", gross: "12", tax: "3", net: "9" }]}
        locale="en"
        year={2026}
      />,
    );
    expect(screen.getByText("Cash interest · EUR")).toBeInTheDocument();
    expect(screen.queryByText("interest")).toBeNull();
  });
});

describe("IdIncomeTable totals row", () => {
  it("keeps the Total cell one column wide (no colSpan on Total)", () => {
    const { container } = wrapClient(
      <IdIncomeTable
        rows={[incomeRow({ symbol: "BBCA", category: "domestic_dividend", gross: "100" })]}
        totalIncomeGross="100"
        totalIncomeTax="10"
        totalIncomeNet="90"
        currency={CURRENCY}
        locale={LOCALE}
        year={2026}
      />,
    );
    const cells = container.querySelectorAll("tfoot td:not([aria-hidden])");
    expect(cells).toHaveLength(5);
    expect(cells[0]).toHaveTextContent("Total");
    expect(cells[0]!.getAttribute("colspan")).toBeNull();
  });
});

describe("TaxLeadId", () => {
  it("shows the final tax with its five figures and the withheld vs to-pay-yourself split", () => {
    render(
      <TaxLeadId
        year={2026}
        estimatedTax="266201"
        withheld="76761"
        selfPay="189440"
        salesTax="7954"
        proceeds="7954400"
        incomeTax="258247"
        foreignIncome="257.81"
        money={money}
        locale="en"
        t={t}
      >
        <p>note</p>
      </TaxLeadId>,
    );
    expect(screen.getByText("Estimated tax · 2026")).toBeInTheDocument();
    expect(screen.getByText("Rp 266,201")).toBeInTheDocument();
    expect(screen.getByText("on Rp 7,954,400 of share sales")).toBeInTheDocument();
    expect(screen.getByText("Rp 257.81")).toBeInTheDocument();
    expect(screen.getByText("29% withheld already")).toBeInTheDocument();
    expect(screen.getByText("Rp 189,440 is yours to pay; the rest is settled")).toBeInTheDocument();
    // Tax is neutral: both bar parts are neutral steps, never green or red.
    const bar = screen.getByTestId("id-cover-bar");
    expect(bar.innerHTML).not.toMatch(/success|destructive/);
    expect(screen.getByText("note")).toBeInTheDocument();
  });

  it("says there is no tax, and draws no bar, when nothing is due", () => {
    render(
      <TaxLeadId
        year={2026}
        estimatedTax="0"
        withheld="0"
        selfPay="0"
        salesTax="0"
        proceeds="0"
        incomeTax="0"
        foreignIncome="0"
        money={money}
        locale="en"
        t={t}
      />,
    );
    expect(screen.getByText("No tax this year")).toBeInTheDocument();
    expect(screen.queryByTestId("id-cover-bar")).toBeNull();
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});

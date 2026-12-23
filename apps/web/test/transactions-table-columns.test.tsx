import { describe, it, expect, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import messages from "../messages/en.json";
import {
  refresh,
  push,
  bulkDeleteTransactions,
  reassignTransactions,
  renderSingleRow,
  renderTable,
  setMockPathname,
} from "./transactions-table-helpers";
import { type TxRow } from "../src/components/transactions-table";

describe("TransactionsTable", () => {
  beforeEach(() => {
    refresh.mockClear();
    bulkDeleteTransactions.mockClear();
    reassignTransactions.mockClear();
    push.mockClear();
    setMockPathname("/transactions");
  });

  it("formats each row's amount in its own currency, not a hardcoded one", () => {
    renderTable();
    // t1 rows are IDR, t2 rows are USD — both currencies must appear.
    // Multiple cells may now show each currency (Amount, Fees, Net Amount), so use getAllBy.
    expect(screen.getAllByText(/IDR/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\$/).length).toBeGreaterThan(0);
  });

  it("renders the reference column headers (Transaction, Price, Source, Amount)", () => {
    renderTable();
    expect(
      screen.getByRole("button", { name: messages.Transactions.transactionCol }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /price/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /source/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /amount/i })).toBeInTheDocument();
  });

  it("ends with Amount (the table shows only where it fits, so it no longer scrolls sideways)", () => {
    renderTable();
    const order = screen.getAllByRole("columnheader").map((h) => h.textContent?.trim() ?? "");
    const transaction = order.findIndex((t) => t.includes(messages.Transactions.transactionCol));
    const amount = order.findIndex((t) => t.includes(messages.Transactions.amount));
    const price = order.findIndex((t) => t.includes(messages.Transactions.price));
    expect(transaction).toBeGreaterThanOrEqual(0);
    expect(amount).toBe(order.length - 1);
    expect(amount).toBeGreaterThan(price);

    // The header and the data cells must move together: a header-only move would misalign
    // every row. A data row's cell under "Amount" holds a currency amount, while the cell
    // under "Source" does not.
    const dataRow = screen
      .getAllByRole("row")
      .find((r) => r.querySelectorAll("td").length >= order.length);
    expect(dataRow).toBeDefined();
    const cells = Array.from(dataRow!.querySelectorAll("td"));
    expect(cells[amount].textContent).toMatch(/IDR|\$/);
    const source = order.findIndex((t) => t.includes(messages.Transactions.source));
    expect(cells[source].textContent).not.toMatch(/IDR|\$/);
  });

  it("shows a desktop-only Tax column with the withheld amount, dash when none", () => {
    renderTable();
    expect(screen.getByRole("button", { name: messages.Transactions.tax })).toBeInTheDocument();
    const table = screen.getByRole("table");
    // t2 (Apple): tax "10", currency USD → formatted "$10.00" in its own cell.
    const taxedRow = within(table).getByText("Apple").closest("tr")!;
    expect(within(taxedRow as HTMLElement).getByText("$10.00")).toBeInTheDocument();
    // t1 (Bank Central Asia): tax null → dash, not blank or "0".
    const untaxedRow = within(table).getByText("Bank Central Asia").closest("tr")!;
    const cells = within(untaxedRow as HTMLElement).getAllByRole("cell");
    expect(cells.some((c) => c.textContent === "—")).toBe(true);
  });

  it("shows a dash in the price column for qty-less cash rows", () => {
    const cashRow: TxRow = {
      id: "cash1",
      portfolioId: "p1",
      type: "deposit",
      quantity: "0",
      price: "500",
      fees: "0",
      tax: null,
      fxRate: null,
      currency: "EUR",
      executedAt: "2026-03-01T00:00:00.000Z",
      source: "manual",
      instrument: null,
    };
    renderSingleRow(cashRow);
    const cells = screen.getAllByRole("cell");
    const cellTexts = cells.map((c) => c.textContent ?? "");
    expect(cellTexts.some((t) => t === "—")).toBe(true);
  });

  it("shows shares/per-share (in native currency) instead of a dash, for a dividend that carries them", () => {
    // Rio Tinto GBP dividend: quantity stays "0" (net-EUR-credited convention), but
    // shares/perShare/nativeCurrency were parsed from the settlement PDF.
    const gbpDividendRow: TxRow = {
      id: "div-gbp",
      portfolioId: "p1",
      type: "dividend",
      quantity: "0",
      price: "34.23",
      fees: "0",
      tax: null,
      fxRate: "1.145199",
      shares: "27.526515",
      perShare: "1.08580023",
      nativeCurrency: "GBP",
      grossNative: "29.89",
      currency: "EUR",
      executedAt: "2025-09-25T00:00:00.000Z",
      source: "pytr",
      instrument: { symbol: "RIO1", name: "Rio Tinto" },
    };
    renderSingleRow(gbpDividendRow);
    const cells = screen.getAllByRole("cell");
    const texts = cells.map((c) => c.textContent ?? "");
    // Quantity cell shows the parsed share count, not "0" or "—".
    expect(texts.some((t) => t === "27.526515")).toBe(true);
    // Price cell shows the per-share rate formatted in GBP (native currency), not EUR.
    expect(texts.some((t) => t === "£1.09")).toBe(true);
  });

  it("falls back to a dash for a dividend with no shares/perShare captured (older/unparsed row)", () => {
    const plainDividendRow: TxRow = {
      id: "div-plain",
      portfolioId: "p1",
      type: "dividend",
      quantity: "0",
      price: "5.00",
      fees: "0",
      tax: null,
      fxRate: null,
      currency: "EUR",
      executedAt: "2025-01-01T00:00:00.000Z",
      source: "manual",
      instrument: { symbol: "BBCA", name: "Bank Central Asia" },
    };
    renderSingleRow(plainDividendRow);
    const cells = screen.getAllByRole("cell");
    const texts = cells.map((c) => c.textContent ?? "");
    expect(texts.some((t) => t === "—")).toBe(true);
  });

  it("shows the net cash amount for dividend rows", () => {
    // Normal dividend: price=0.07 (net), tax=0.03 (withheld) → Amount should show gross 0.10.
    const dividendRow: TxRow = {
      id: "div1",
      portfolioId: "p1",
      type: "dividend",
      quantity: "0",
      price: "0.07", // net cash credited (drives cashFlow)
      fees: "0",
      tax: "0.03", // withheld (positive = deduction)
      fxRate: null,
      currency: "EUR",
      executedAt: "2026-05-09T00:00:00.000Z",
      source: "csv",
      instrument: { symbol: "O", name: "Realty Income" },
    };
    renderSingleRow(dividendRow);
    // Reference table shows one Amount column = the NET cash movement (0.07).
    const cells = screen.getAllByRole("cell");
    const texts = cells.map((c) => c.textContent ?? "");
    expect(texts.some((t) => t.includes("0.07") || t.includes("0,07"))).toBe(true);
  });

  it("shows negative amount and net amount for a dividend reversal", () => {
    const reversalRow: TxRow = {
      id: "rev1",
      portfolioId: "p1",
      type: "dividend",
      quantity: "0",
      price: "-0.07", // negative net (cash back to broker)
      fees: "0",
      tax: "-0.03", // negative tax (refund, not a fresh withholding)
      fxRate: null,
      currency: "EUR",
      executedAt: "2026-11-15T00:00:00.000Z",
      source: "csv",
      instrument: { symbol: "O", name: "Realty Income" },
    };
    renderSingleRow(reversalRow);
    // net = -0.07 → Amount is negative
    const cells = screen.getAllByRole("cell");
    const texts = cells.map((c) => c.textContent ?? "");
    expect(texts.some((t) => t.includes("-") && (t.includes("0.07") || t.includes("0,07")))).toBe(
      true,
    );
  });

  it("renders bonus_cash rows with the Bonus type badge", () => {
    const bonusRow: TxRow = {
      id: "bonus1",
      portfolioId: "p1",
      type: "bonus_cash",
      quantity: "0",
      price: "22.86",
      fees: "0",
      tax: null,
      fxRate: null,
      currency: "EUR",
      executedAt: "2026-01-20T00:00:00.000Z",
      source: "csv",
      instrument: null,
    };
    renderSingleRow(bonusRow);
    // The TxType.bonus_cash label ("Bonus") should appear in the badge.
    // Title appears in both the desktop table and the mobile card list.
    expect(screen.getAllByText(messages.TxType.bonus_cash).length).toBeGreaterThan(0);
  });
});

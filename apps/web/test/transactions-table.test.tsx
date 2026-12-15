import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

// 98 tests, several rendering large tables / paginated drafts: ~5s each under CPU load,
// which trips vitest's default 5s timeout on busy hosts and CI shards. Per-file only.
// TODO: promote to a setupFiles entry if a second file needs this; if the slow path
// persists, trim the heavy fixtures (manyRows, paginated drafts) or shard the file.
vi.setConfig({ testTimeout: 20_000 });

const refresh = vi.fn();
const push = vi.fn();
const replace = vi.fn();
// Mutable per-test "current route" — defaults to Activity's own path. Tests that need to
// prove the instrument page's filter chips/search stay in place (rather than hardcoding
// `/transactions`, #585) override this before rendering.
let mockPathname = "/transactions";
const bulkDeleteTransactions = vi.fn(async () => ({ deleted: 1 }));
const deleteTransaction = vi.fn(async () => undefined);
const setTransactionStatus = vi.fn(async () => ({}));
const resolveDraftTransactions = vi.fn(async () => ({ updated: 1 }));
const reassignTransactions = vi.fn(async () => ({
  moved: 1,
  skippedConflicts: 0,
  skippedLoans: 0,
}));
const previewMergeTransactions = vi.fn(async () => ({
  ok: true,
  merged: {
    quantity: "10",
    price: "100",
    executedAt: "2026-02-01T00:00:00.000Z",
    type: "buy",
    currency: "IDR",
    tax: null,
    fees: "5",
    executedPrice: null,
    fxRate: null,
    venue: null,
    documentCount: 0,
  },
}));
const mergeTransactions = vi.fn(async () => ({ survivorId: "m1" }));
// "Show flagged only" fetches the flagged rows by id (#562) instead of filtering only
// already-rendered rows — each test in the flagged-filter suite below points these at
// its own fixture via `.mockImplementation`.
const listTransactionsByIds = vi.fn(async (_portfolioId: string, _ids: string[]) => [] as TxRow[]);
const listNetworthTransactionsByIds = vi.fn(async (_ids: string[]) => [] as TxRow[]);
const listMatchingTransactionKeys = vi.fn(
  async (_filters: Record<string, unknown>) =>
    ({ rows: [], truncatedAt: null }) as {
      rows: { id: string; portfolioId: string; status: string }[];
      truncatedAt: number | null;
    },
);

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh, push, replace }),
  usePathname: () => mockPathname,
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
// A stable object — some components (e.g. MergeDialog) depend on `api` in a useEffect,
// and a fresh object literal on every call would re-trigger that effect on every render.
const apiMock = {
  bulkDeleteTransactions,
  deleteTransaction,
  setTransactionStatus,
  resolveDraftTransactions,
  reassignTransactions,
  previewMergeTransactions,
  mergeTransactions,
  listTransactionsByIds,
  listMatchingTransactionKeys,
  listNetworthTransactionsByIds,
  // Needed once the in-place EditTransactionSheet mounts its AddTransactionForm.
  getGoldSources: vi.fn(async () => []),
  searchInstruments: vi.fn(async () => []),
  lookupInstruments: vi.fn(async () => []),
};
vi.mock("@/lib/api", () => ({
  useApiClient: () => apiMock,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const PORTFOLIOS = [
  { id: "p1", name: "Main", brokerage: null, accountHolder: null },
  { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
];

import { TransactionsTable, txNetAmount, type TxRow } from "../src/components/transactions-table";

const ROWS: TxRow[] = [
  {
    id: "t1",
    portfolioId: "p1",
    portfolioName: "Main",
    type: "buy",
    quantity: "10",
    price: "100",
    fees: "5",
    tax: null,
    fxRate: null,
    currency: "IDR",
    executedAt: "2026-02-01T00:00:00.000Z",
    source: "manual",
    instrumentId: "instr-bbca",
    instrument: { symbol: "BBCA", name: "Bank Central Asia" },
  },
  {
    id: "t2",
    portfolioId: "p2",
    portfolioName: "DKB",
    type: "sell",
    quantity: "5",
    price: "200",
    fees: "0",
    tax: "10",
    fxRate: "15500",
    currency: "USD",
    executedAt: "2026-01-01T00:00:00.000Z",
    source: "csv",
    instrumentId: "instr-aapl",
    instrument: { symbol: "AAPL", name: "Apple" },
  },
];

// Extended fixture: 3 rows across 2 types, 2 instruments, 2 years for filter tests.
const FILTER_ROWS: TxRow[] = [
  {
    id: "f1",
    portfolioId: "p1",
    type: "buy",
    quantity: "10",
    price: "100",
    fees: "0",
    tax: null,
    fxRate: null,
    currency: "IDR",
    executedAt: "2025-06-01T00:00:00.000Z",
    source: "manual",
    instrumentId: "instr-bbca",
    instrument: { symbol: "BBCA", name: "Bank Central Asia" },
  },
  {
    id: "f2",
    portfolioId: "p1",
    type: "dividend",
    quantity: "0",
    price: "50",
    fees: "0",
    tax: null,
    fxRate: null,
    currency: "IDR",
    executedAt: "2026-03-01T00:00:00.000Z",
    source: "manual",
    instrumentId: "instr-bbca",
    instrument: { symbol: "BBCA", name: "Bank Central Asia" },
  },
  {
    id: "f3",
    portfolioId: "p1",
    type: "buy",
    quantity: "5",
    price: "200",
    fees: "0",
    tax: null,
    fxRate: null,
    currency: "IDR",
    executedAt: "2026-04-01T00:00:00.000Z",
    source: "manual",
    instrumentId: "instr-aapl",
    instrument: { symbol: "AAPL", name: "Apple" },
  },
];

function renderFilterTable({
  typeFilter,
  yearFilter,
  searchQuery,
}: { typeFilter?: string; yearFilter?: string; searchQuery?: string } = {}) {
  let filteredRows = FILTER_ROWS;
  if (typeFilter === "buy") filteredRows = FILTER_ROWS.filter((r) => r.type === "buy");
  else if (typeFilter === "sell") filteredRows = FILTER_ROWS.filter((r) => r.type === "sell");
  else if (typeFilter === "income") filteredRows = FILTER_ROWS.filter((r) => r.type === "dividend");
  if (yearFilter)
    filteredRows = filteredRows.filter(
      (r) => new Date(r.executedAt).getFullYear().toString() === yearFilter,
    );
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    filteredRows = filteredRows.filter(
      (r) =>
        r.instrument?.symbol?.toLowerCase().includes(q) ||
        r.instrument?.name?.toLowerCase().includes(q) ||
        r.type?.toLowerCase().includes(q),
    );
  }

  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TransactionsTable
        rows={filteredRows}
        typeFilter={typeFilter}
        yearFilter={yearFilter}
        searchQuery={searchQuery}
        total={filteredRows.length}
      />
    </NextIntlClientProvider>,
  );
}

// Helper: render a minimal table with a single row for targeted assertions.
function renderSingleRow(row: TxRow) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TransactionsTable rows={[row]} />
    </NextIntlClientProvider>,
  );
}

const tb = messages.Transactions.batch;

/** Batch-select checkboxes are hidden until a long-press enters selection mode. Simulate
 *  the press-and-hold (450ms) on a row to reveal them. */
function enterSelectionMode(rowLabel = "Bank Central Asia") {
  const row = screen.getByText(rowLabel).closest("tr")!;
  vi.useFakeTimers();
  fireEvent.pointerDown(row);
  act(() => {
    vi.advanceTimersByTime(500);
  });
  fireEvent.pointerUp(row);
  vi.useRealTimers();
}

// Two rows in the SAME portfolio — the Merge action only appears when exactly two selected
// rows share a portfolio (a cross-portfolio merge doesn't correspond to a real event).
const MERGE_ROWS: TxRow[] = [
  {
    id: "m1",
    portfolioId: "p1",
    type: "buy",
    quantity: "10",
    price: "100",
    fees: "5",
    tax: null,
    fxRate: null,
    currency: "IDR",
    executedAt: "2026-02-01T00:00:00.000Z",
    source: "csv",
    instrument: { symbol: "BBCA", name: "Bank Central Asia" },
  },
  {
    id: "m2",
    portfolioId: "p1",
    type: "buy",
    quantity: "10",
    price: "100",
    fees: "5",
    tax: null,
    fxRate: null,
    currency: "IDR",
    executedAt: "2026-02-02T00:00:00.000Z",
    source: "pdf",
    instrument: { symbol: "TLKM", name: "Telkom" },
  },
];

function renderTable(showPortfolio = false) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TransactionsTable rows={ROWS} showPortfolio={showPortfolio} />
    </NextIntlClientProvider>,
  );
}

describe("TransactionsTable", () => {
  beforeEach(() => {
    refresh.mockClear();
    bulkDeleteTransactions.mockClear();
    reassignTransactions.mockClear();
    push.mockClear();
    mockPathname = "/transactions";
  });

  it("reassigns a single row to another portfolio", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={ROWS} showPortfolio portfolios={PORTFOLIOS} />
      </NextIntlClientProvider>,
    );
    // Single-row actions live in the detail sheet, opened via a per-row keyboard-reachable
    // button (whole-row onClick is gone for WCAG #684 batch-4 review).
    fireEvent.click(detailButton("Bank Central Asia")); // t1 (portfolio p1)
    // Secondary actions live in the header "⋯" overflow menu now.
    fireEvent.keyDown(screen.getByRole("button", { name: messages.Manage.actions }), {
      key: "Enter",
    });
    fireEvent.click(screen.getByRole("menuitem", { name: messages.Manage.reassign }));

    // The dialog shows; p1 is excluded so the only target is DKB (p2) — confirm the move.
    fireEvent.click(screen.getByRole("button", { name: messages.Transactions.reassign.confirm }));
    await waitFor(() => expect(reassignTransactions).toHaveBeenCalledWith("p1", ["t1"], "p2"));
  });

  // Scope to a row's own "select transaction" checkbox in the desktop table (both the
  // desktop and mobile renderings share the checkbox's aria-label, so an unscoped query
  // would match both).
  function selectRowCheckbox(label: string) {
    const table = screen.getByRole("table");
    const row = within(table).getByText(label).closest("tr")!;
    return within(row as HTMLElement).getByLabelText(tb.selectRow);
  }

  // Scope a row's own keyboard-reachable detail-sheet-open button. Used by every test
  // that used to `fireEvent.click(screen.getByText(rowLabel))` before the row-level
  // onClick was removed for accessibility.
  function detailButton(rowLabel: string) {
    const table = screen.getByRole("table");
    const row = within(table).getByText(rowLabel).closest("tr")!;
    return within(row as HTMLElement).getByRole("button", {
      name: messages.Manage.viewDetails,
    });
  }

  it("shows the select-all checkbox as mixed for a partial selection and selects all on click", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={MERGE_ROWS} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
    const selectAll = screen.getByLabelText(tb.selectAll);
    expect(selectAll).toHaveAttribute("aria-checked", "false");
    fireEvent.click(selectRowCheckbox("Bank Central Asia"));
    expect(selectAll).toHaveAttribute("aria-checked", "mixed");
    fireEvent.click(selectAll);
    expect(selectAll).toHaveAttribute("aria-checked", "true");
    // Fully selected: the next click clears the selection.
    fireEvent.click(selectAll);
    expect(selectAll).toHaveAttribute("aria-checked", "false");
  });

  it("offers Merge only when exactly two selected rows share a portfolio", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={MERGE_ROWS} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
    fireEvent.click(selectRowCheckbox("Bank Central Asia"));
    // Only one row selected so far — Merge isn't offered yet.
    expect(screen.queryByRole("button", { name: new RegExp(tb.merge) })).toBeNull();

    fireEvent.click(selectRowCheckbox("Telkom")); // both rows now selected, both in p1
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.merge) }));

    // The merge dialog opens and previews the merged result; the confirm button stays
    // disabled until the (async, mocked) preview resolves.
    await waitFor(() => expect(previewMergeTransactions).toHaveBeenCalledWith("p1", "m1", "m2"));
    const confirmButton = await screen.findByRole("button", {
      name: messages.Transactions.merge.confirm,
    });
    await waitFor(() => expect(confirmButton).not.toBeDisabled());
    fireEvent.click(confirmButton);
    await waitFor(() => expect(mergeTransactions).toHaveBeenCalledWith("p1", "m1", "m2"));
    expect(refresh).toHaveBeenCalled();
  });

  it("hides Merge when the two selected rows belong to different portfolios", () => {
    renderTable(true); // t1 in p1, t2 in p2
    fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
    fireEvent.click(selectRowCheckbox("Bank Central Asia"));
    fireEvent.click(selectRowCheckbox("Apple"));
    expect(screen.queryByRole("button", { name: new RegExp(tb.merge) })).toBeNull();
  });

  it("opens the edit sheet in place when Edit is clicked in the detail sheet", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={ROWS} showPortfolio portfolios={PORTFOLIOS} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(detailButton("Bank Central Asia")); // open the detail sheet
    fireEvent.click(screen.getByRole("button", { name: messages.Manage.edit }));
    // The edit sheet opens in place (no navigation) with its "Edit transaction" title.
    // Two copies legitimately exist (mobile header + desktop DialogTitle, CSS-hidden
    // per viewport, not conditionally mounted — see edit-transaction-sheet.test.tsx).
    expect(screen.getAllByText(messages.Manage.tx.editTitle).length).toBeGreaterThan(0);
  });

  it("hides the reassign action when only one portfolio exists", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={ROWS} portfolios={[PORTFOLIOS[0]]} />
      </NextIntlClientProvider>,
    );
    // Open the detail sheet — with a single portfolio there's nowhere to reassign to.
    fireEvent.click(detailButton("Bank Central Asia"));
    // The overflow menu still opens (status control), but Reassign isn't offered.
    fireEvent.keyDown(screen.getByRole("button", { name: messages.Manage.actions }), {
      key: "Enter",
    });
    expect(screen.queryByRole("menuitem", { name: messages.Manage.reassign })).toBeNull();
  });

  it("shows the portfolio column only in the aggregate view", () => {
    const { rerender } = renderTable(false);
    expect(screen.queryByText("Main")).toBeNull();
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={ROWS} showPortfolio />
      </NextIntlClientProvider>,
    );
    // Named in the table's Portfolio column and on the phone list's second line.
    const table = screen.getByRole("table");
    expect(within(table).getByText("Main")).toBeInTheDocument();
    expect(within(table).getByText("DKB")).toBeInTheDocument();
  });

  it("batch-deletes selected rows grouped by portfolio", async () => {
    renderTable(true);
    // Long-press to enter selection mode, then select all and delete (two-step confirm).
    enterSelectionMode();
    fireEvent.click(screen.getByLabelText(tb.selectAll));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.delete) }));
    fireEvent.click(screen.getByRole("button", { name: tb.confirm }));

    await waitFor(() => expect(bulkDeleteTransactions).toHaveBeenCalledTimes(2));
    expect(bulkDeleteTransactions).toHaveBeenCalledWith("p1", ["t1"]);
    expect(bulkDeleteTransactions).toHaveBeenCalledWith("p2", ["t2"]);
    expect(refresh).toHaveBeenCalled();
  });

  it("hides the batch toolbar when nothing is selected", () => {
    renderTable();
    expect(screen.queryByRole("button", { name: new RegExp(tb.delete) })).toBeNull();
  });

  it("hides desktop checkboxes by default and reveals them via the select-rows toggle", () => {
    renderTable();
    expect(screen.queryByLabelText(tb.selectAll)).toBeNull();
    expect(screen.queryByLabelText(tb.selectRow)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));

    expect(screen.getByLabelText(tb.selectAll)).toBeInTheDocument();
    // Entering selection mode with nothing picked yet shows the prompt, not "0 selected".
    expect(screen.getByText(tb.selectPrompt)).toBeInTheDocument();
  });

  it("cancel (X) exits selection mode and clears the selection", () => {
    renderTable();
    fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
    fireEvent.click(screen.getByLabelText(tb.selectAll));
    // Selection mode is active: the toggle is replaced by the select-all checkbox.
    expect(screen.queryByRole("button", { name: tb.selectRows })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: tb.cancel }));

    expect(screen.queryByLabelText(tb.selectAll)).toBeNull();
    expect(screen.getByRole("button", { name: tb.selectRows })).toBeInTheDocument();
  });

  it("formats each row's amount in its own currency, not a hardcoded one", () => {
    renderTable();
    // t1 rows are IDR, t2 rows are USD — both currencies must appear.
    // Multiple cells may now show each currency (Amount, Fees, Net Amount), so use getAllBy.
    expect(screen.getAllByText(/IDR/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\$/).length).toBeGreaterThan(0);
  });

  it("sorts rows by date ascending when date header is clicked", () => {
    renderTable();
    // Default order: t1 (2026-02-01), t2 (2026-01-01) — t1 first
    const rows = screen.getAllByRole("row").slice(1); // skip header
    expect(rows[0]).toHaveTextContent("BBCA");

    // Click the date sort header
    fireEvent.click(screen.getByRole("button", { name: /date/i }));
    const sortedRows = screen.getAllByRole("row").slice(1);
    // After sorting asc by date: t2 (Jan) should come first
    expect(sortedRows[0]).toHaveTextContent("AAPL");
    expect(sortedRows[1]).toHaveTextContent("BBCA");
  });

  it("reverses date sort order when date header is clicked again", () => {
    renderTable();
    fireEvent.click(screen.getByRole("button", { name: /date/i }));
    fireEvent.click(screen.getByRole("button", { name: /date/i }));
    const sortedRows = screen.getAllByRole("row").slice(1);
    // desc: t1 (Feb) should come first
    expect(sortedRows[0]).toHaveTextContent("BBCA");
    expect(sortedRows[1]).toHaveTextContent("AAPL");
  });

  it("sorts rows by quantity numerically (not lexicographic)", () => {
    renderTable();
    // ROWS: t1 qty "10", t2 qty "5"
    // numeric asc: 5 (AAPL) first, then 10 (BBCA)
    fireEvent.click(screen.getByRole("button", { name: /quantity/i }));
    const sortedRows = screen.getAllByRole("row").slice(1);
    expect(sortedRows[0]).toHaveTextContent("AAPL");
    expect(sortedRows[1]).toHaveTextContent("BBCA");
  });

  it("shows sort icons in headers (neutral, ascending, descending)", () => {
    renderTable();
    // Before sorting: all headers show the neutral ChevronsUpDown icon
    const dateBtn = screen.getByRole("button", { name: /date/i });
    // Click once: ascending
    fireEvent.click(dateBtn);
    const th = dateBtn.closest("th");
    expect(th).toHaveAttribute("aria-sort", "ascending");

    // Click again: descending
    fireEvent.click(dateBtn);
    expect(th).toHaveAttribute("aria-sort", "descending");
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

  // Matches a row title node whose text STARTS with `label` (it also carries a trailing
  // " · SYMBOL" from the instrument, e.g. "Saveback · BBCA"). Anchored + word-boundary so
  // "Buy" doesn't false-positive-match unrelated page chrome like the "Buys" filter chip.
  function titleStartsWith(label: string) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`^${escaped}(\\s|$)`);
  }

  describe("kind-aware sub-type label (saveback/roundup/crypto bonus)", () => {
    // Saveback, round-up and crypto-bonus all collapse to a generic `buy`/`savings_plan`
    // `type` — the list must prefer `kind` so they don't all read as plain "Buy".
    it("shows 'Saveback', not 'Savings plan', for a savings_plan row with kind=saveback", () => {
      renderSingleRow({ ...ROWS[0], type: "savings_plan", kind: "saveback" });
      expect(screen.getAllByText(titleStartsWith(messages.TxType.saveback)).length).toBeGreaterThan(
        0,
      );
      expect(
        screen.queryByText(titleStartsWith(messages.TxType.savings_plan)),
      ).not.toBeInTheDocument();
    });

    it("shows 'Round-up', not 'Buy', for a buy row with kind=roundup", () => {
      renderSingleRow({ ...ROWS[0], type: "buy", kind: "roundup" });
      expect(screen.getAllByText(titleStartsWith(messages.TxType.roundup)).length).toBeGreaterThan(
        0,
      );
      expect(screen.queryByText(titleStartsWith(messages.TxType.buy))).not.toBeInTheDocument();
    });

    it("shows 'Crypto bonus', not 'Buy', for a buy row with kind=crypto_bonus", () => {
      renderSingleRow({ ...ROWS[0], type: "buy", kind: "crypto_bonus" });
      expect(
        screen.getAllByText(titleStartsWith(messages.TxType.crypto_bonus)).length,
      ).toBeGreaterThan(0);
      expect(screen.queryByText(titleStartsWith(messages.TxType.buy))).not.toBeInTheDocument();
    });

    it("still shows the generic 'Buy' label for a plain buy row (no kind)", () => {
      renderSingleRow({ ...ROWS[0], type: "buy", kind: null });
      expect(screen.getAllByText(titleStartsWith(messages.TxType.buy)).length).toBeGreaterThan(0);
    });
  });

  describe("transaction status", () => {
    it("renders an Archived badge and dims the row for archived transactions", () => {
      renderSingleRow({ ...ROWS[0], status: "archived" });
      expect(
        within(screen.getByRole("table")).getByText(messages.Manage.status.badgeArchived),
      ).toBeInTheDocument();
      // The row is visually de-emphasised.
      const row = screen.getAllByRole("row").slice(1)[0];
      expect(row.className).toContain("opacity-50");
    });

    it("renders a Cash-neutral badge for cash_neutral transactions", () => {
      renderSingleRow({ ...ROWS[0], status: "cash_neutral" });
      expect(
        within(screen.getByRole("table")).getByText(messages.Manage.status.badgeCashNeutral),
      ).toBeInTheDocument();
    });

    it("exposes a per-row status control in the detail sheet", () => {
      renderSingleRow({ ...ROWS[0], status: "normal" });
      fireEvent.click(detailButton("Bank Central Asia"));
      // Status options live in the header "⋯" overflow menu.
      fireEvent.keyDown(screen.getByRole("button", { name: messages.Manage.actions }), {
        key: "Enter",
      });
      expect(
        screen.getByRole("menuitem", { name: messages.Manage.status.archived }),
      ).toBeInTheDocument();
    });
  });

  describe("txNetAmount — display net (drafts preview their face value)", () => {
    // A Vorabpauschale-style income leg: net cash lives in `price`, no quantity.
    const incomeLeg: TxRow = {
      id: "vp",
      portfolioId: "p1",
      portfolioName: "Main",
      type: "interest",
      quantity: "0",
      price: "-0.06",
      fees: "0",
      tax: "0.06",
      fxRate: null,
      currency: "EUR",
      executedAt: "2026-01-28T00:00:00.000Z",
      source: "csv",
      instrument: null,
    };

    it("a DRAFT row shows its face-value net, not 0", () => {
      expect(txNetAmount({ ...incomeLeg, status: "draft" })).toBeCloseTo(-0.06);
    });

    it("a normal row shows the same net", () => {
      expect(txNetAmount({ ...incomeLeg, status: "normal" })).toBeCloseTo(-0.06);
    });

    it("archived (voided) and cash_neutral rows keep their real net of 0", () => {
      expect(txNetAmount({ ...incomeLeg, status: "archived" })).toBeCloseTo(0);
      expect(txNetAmount({ ...incomeLeg, status: "cash_neutral" })).toBeCloseTo(0); // fees only (0)
    });
  });

  describe("draft transactions", () => {
    const md = messages.Manage.status;

    it("renders a Draft badge for draft rows", () => {
      renderSingleRow({ ...ROWS[0], status: "draft" });
      // The table and the phone list carry the same flags.
      expect(within(screen.getByRole("table")).getByText(md.badgeDraft)).toBeInTheDocument();
      expect(screen.getAllByText(md.badgeDraft)).toHaveLength(2);
    });

    it("shows a needs-review marker on a low-confidence draft, and not otherwise", () => {
      renderSingleRow({ ...ROWS[0], status: "draft", needsReview: true });
      expect(screen.getAllByLabelText(md.needsReview)).toHaveLength(2);
    });

    it("does not show the needs-review marker on a confident draft", () => {
      renderSingleRow({ ...ROWS[0], status: "draft", needsReview: false });
      expect(screen.queryByLabelText(md.needsReview)).toBeNull();
    });

    it("confirming a draft row calls resolveDraftTransactions with action=confirm", async () => {
      resolveDraftTransactions.mockClear();
      renderSingleRow({ ...ROWS[0], status: "draft" });
      fireEvent.click(detailButton("Bank Central Asia")); // open the detail sheet
      fireEvent.click(screen.getByRole("button", { name: md.confirmDraft }));
      await waitFor(() =>
        expect(resolveDraftTransactions).toHaveBeenCalledWith("p1", ["t1"], "confirm"),
      );
    });

    it("discarding a draft row calls resolveDraftTransactions with action=discard", async () => {
      resolveDraftTransactions.mockClear();
      renderSingleRow({ ...ROWS[0], status: "draft" });
      fireEvent.click(detailButton("Bank Central Asia")); // open the detail sheet
      fireEvent.click(screen.getByRole("button", { name: md.discardDraft }));
      await waitFor(() =>
        expect(resolveDraftTransactions).toHaveBeenCalledWith("p1", ["t1"], "discard"),
      );
    });

    it("keeps the detail sheet open and reflects the fresh status after router.refresh() re-feeds a confirmed row", () => {
      const draftRow = { ...ROWS[0], status: "draft" as const };
      const { rerender } = render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[draftRow]} />
        </NextIntlClientProvider>,
      );

      fireEvent.click(detailButton("Bank Central Asia")); // open the detail sheet
      expect(screen.getByRole("button", { name: md.confirmDraft })).toBeInTheDocument();

      // Confirming calls the API and triggers router.refresh(), which re-feeds `rows` with
      // the same transaction now status='normal' — simulate that prop update directly rather
      // than relying on the (mocked, no-op) refresh() to do anything.
      rerender(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[{ ...draftRow, status: "normal" }]} />
        </NextIntlClientProvider>,
      );

      // The sheet stays open (not closed/reset) but no longer offers Confirm/Discard, since
      // it's now re-pointed at the fresh (non-draft) row instead of the stale draft snapshot.
      // (Instrument name now renders in both the sheet and the row, hence getAllByText.)
      expect(screen.getAllByText("Bank Central Asia").length).toBeGreaterThan(0);
      expect(screen.queryByRole("button", { name: md.confirmDraft })).toBeNull();
      expect(screen.queryByRole("button", { name: md.discardDraft })).toBeNull();
    });

    it("drafts filter writes ?status=draft to the URL (server-side filter)", () => {
      push.mockClear();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={[ROWS[0], { ...ROWS[1], status: "draft" }]}
            total={40}
            draftCount={30}
          />
        </NextIntlClientProvider>,
      );
      // The chip count is the server's, not the 1 draft that happens to be loaded.
      const draftSelect = screen.getByRole("combobox", {
        name: messages.Transactions.filterDraftLabel,
      });
      expect(draftSelect).toHaveTextContent("Drafts only (30)");
      fireEvent.change(draftSelect, { target: { value: "drafts" } });
      expect(push).toHaveBeenCalledWith("/transactions?status=draft&page=1");
    });

    it("resets ?status=draft with a replace when the server says no drafts remain", () => {
      push.mockClear();
      replace.mockClear();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} total={0} draftCount={0} statusFilter="draft" />
        </NextIntlClientProvider>,
      );
      expect(replace).toHaveBeenCalledWith("/transactions?page=1");
      expect(push).not.toHaveBeenCalled();
    });

    it("does not reset the drafts filter while drafts remain, or without a server count", () => {
      replace.mockClear();
      const { rerender } = render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} total={0} draftCount={3} statusFilter="draft" />
        </NextIntlClientProvider>,
      );
      rerender(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} total={0} statusFilter="draft" />
        </NextIntlClientProvider>,
      );
      expect(replace).not.toHaveBeenCalled();
    });

    it("keeps the drafts chip (to leave the filter) when the server says zero drafts remain", () => {
      push.mockClear();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} total={0} draftCount={0} statusFilter="draft" />
        </NextIntlClientProvider>,
      );
      const draftSelect = screen.getByRole("combobox", {
        name: messages.Transactions.filterDraftLabel,
      });
      expect(draftSelect).toHaveValue("drafts");
      fireEvent.change(draftSelect, { target: { value: "all" } });
      expect(push).toHaveBeenCalledWith("/transactions?page=1");
    });

    it("selects every server-side match (beyond the loaded rows) and bulk-acts on all of them", async () => {
      bulkDeleteTransactions.mockClear();
      listMatchingTransactionKeys.mockClear();
      const keys = [
        ...[ROWS[0], ROWS[1]].map((r) => ({
          id: r.id,
          portfolioId: r.portfolioId,
          status: "draft",
        })),
        { id: "far-1", portfolioId: ROWS[0].portfolioId, status: "draft" },
        { id: "far-2", portfolioId: ROWS[0].portfolioId, status: "draft" },
      ];
      listMatchingTransactionKeys.mockResolvedValueOnce({ rows: keys, truncatedAt: null });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={[ROWS[0], ROWS[1]].map((r) => ({ ...r, status: "draft" as const }))}
            total={4}
            statusFilter="draft"
            draftCount={4}
          />
        </NextIntlClientProvider>,
      );
      enterSelectionMode();
      // Not offered until every loaded row is selected.
      expect(screen.queryByRole("button", { name: /Select all 4 matching/ })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: tb.selectAllLoaded }));
      fireEvent.click(screen.getByRole("button", { name: "Select all 4 matching" }));
      await waitFor(() => expect(screen.getByText("4 selected")).toBeInTheDocument());
      expect(listMatchingTransactionKeys).toHaveBeenCalledWith(
        expect.objectContaining({ status: "draft" }),
      );

      fireEvent.click(screen.getByRole("button", { name: tb.delete }));
      fireEvent.click(screen.getByRole("button", { name: tb.confirm }));
      await waitFor(() => expect(bulkDeleteTransactions).toHaveBeenCalled());
      const sent = bulkDeleteTransactions.mock.calls.flatMap((c: unknown[]) => c[1] as string[]);
      expect(new Set(sent)).toEqual(new Set(keys.map((k) => k.id)));
    });

    it("batch-confirms only the selected draft rows", async () => {
      resolveDraftTransactions.mockClear();
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[ROWS[0], { ...ROWS[1], status: "draft" }]} />
        </NextIntlClientProvider>,
      );
      // Select all (one normal, one draft), then confirm — only the draft is resolved.
      enterSelectionMode();
      fireEvent.click(screen.getByLabelText(tb.selectAll));
      fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.confirmDrafts) }));
      await waitFor(() =>
        expect(resolveDraftTransactions).toHaveBeenCalledWith("p2", ["t2"], "confirm"),
      );
    });
  });

  describe("list filters", () => {
    it("renders the reference filter chips (All / Buys / Sells / Income)", () => {
      renderFilterTable();
      expect(
        screen.getByRole("button", { name: messages.Transactions.banners.chipBuys }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: messages.Transactions.banners.chipSells }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: messages.Transactions.banners.chipIncome }),
      ).toBeInTheDocument();
    });

    it("filtering by the Buys chip shows only matching rows", () => {
      renderFilterTable({ typeFilter: "buy" });
      const rows = screen.getAllByRole("row").slice(1); // skip header
      expect(rows.length).toBe(2);
      expect(rows.some((r) => r.textContent?.includes("BBCA"))).toBe(true);
      expect(rows.some((r) => r.textContent?.includes("AAPL"))).toBe(true);
    });

    it("filtering by year shows only matching rows", () => {
      renderFilterTable({ yearFilter: "2025" });
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(1);
      expect(rows[0]).toHaveTextContent("BBCA");
    });

    it("composes the Buys chip and year filters", () => {
      renderFilterTable({ typeFilter: "buy", yearFilter: "2026" });
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(1);
      expect(rows[0]).toHaveTextContent("AAPL");
    });

    it("resetting to the All chip restores all rows", () => {
      renderFilterTable(); // no filter = all rows
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(3);
    });

    // Regression (#585): a chip click used to hardcode `router.push('/transactions?...')`,
    // so clicking a filter on the instrument detail page navigated away to Activity instead
    // of filtering in place. It must now push to whatever route currently hosts the table.
    it("a chip click navigates to the current pathname, not a hardcoded /transactions", () => {
      mockPathname = "/instruments/abc123";
      renderFilterTable();
      fireEvent.click(screen.getByRole("button", { name: messages.Transactions.banners.chipBuys }));
      expect(push).toHaveBeenCalledWith("/instruments/abc123?type=buy&page=1");
    });

    it("a chip click on Activity itself still pushes to /transactions", () => {
      renderFilterTable();
      fireEvent.click(
        screen.getByRole("button", { name: messages.Transactions.banners.chipSells }),
      );
      expect(push).toHaveBeenCalledWith("/transactions?type=sell&page=1");
    });
  });

  describe("load more pagination", () => {
    // No column sort is applied by default (useTableSort's `sort()` is a no-op until a
    // header is clicked), so the render order is simply array/insertion order — the same
    // order page.tsx already sorts rows into (newest-first) before handing them to this
    // component. "Instrument 0" (index 0) falls inside the first PAGE_SIZE-row window;
    // "Instrument 29" (the last index, for n=30) falls past it until Load more is clicked.
    function manyRows(n: number): TxRow[] {
      return Array.from({ length: n }, (_, i) => {
        const day = String((i % 28) + 1).padStart(2, "0");
        return {
          id: `m${i}`,
          portfolioId: "p1",
          type: "buy",
          quantity: "1",
          price: "100",
          fees: "0",
          tax: null,
          fxRate: null,
          currency: "IDR",
          executedAt: `2026-01-${day}T00:00:00.000Z`,
          source: "manual",
          instrument: { symbol: `SYM${i}`, name: `Instrument ${i}` },
        } satisfies TxRow;
      });
    }

    function renderMany(n: number) {
      return render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={manyRows(n)} />
        </NextIntlClientProvider>,
      );
    }

    it("caps the ledger at 25 rows and shows a Load more control with a count", () => {
      renderMany(30);
      expect(screen.getAllByRole("row").length - 1).toBe(25); // -1 for the header row
      // The 30th (last-index) row falls past the initial 25-row window.
      expect(screen.queryByText("Instrument 29")).toBeNull();
      expect(screen.getByRole("button", { name: tb.loadMore })).toBeInTheDocument();
      expect(
        screen.getByText(tb.showingCount.replace("{shown}", "25").replace("{total}", "30")),
      ).toBeInTheDocument();
    });

    it("clicking Load more reveals the rest and then hides the control", () => {
      renderMany(30);
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      expect(screen.getAllByRole("row").length - 1).toBe(30);
      expect(screen.getByText("Instrument 29")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();
    });

    it("hides Load more when the full set already fits on one page", () => {
      renderMany(10);
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();
    });

    it("re-caps the window when a filter narrows the view", () => {
      // 3 rows (unfiltered) is well under page size — no Load more.
      renderFilterTable();
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();
      // 2 buy rows under a buy filter is still under page size.
      renderFilterTable({ typeFilter: "buy" });
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();
    });

    it("select-all covers the full filtered set, not just the rendered window", () => {
      renderMany(30);
      enterSelectionMode("Instrument 0"); // present in the initial window
      fireEvent.click(screen.getByLabelText(tb.selectAll));
      // 30 rows total, only 25 rendered — the count must reflect all 30, not the window.
      expect(screen.getByText("30 selected")).toBeInTheDocument();
    });

    // Regression: aggregate ("All portfolios") mode has no `portfolioId` — `hasMore` used
    // to be gated by `portfolioId != null`, so once the initially-loaded rows were all
    // visible, "Load more" silently disappeared even though the server reported more rows
    // (`total`) than were loaded. No `portfolioId` prop is passed below, matching the
    // aggregate page.tsx call site.
    it("shows Load more in aggregate mode when total exceeds the loaded rows", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={manyRows(25)} total={60} />
        </NextIntlClientProvider>,
      );
      // All 25 loaded rows are already visible (one page fits exactly) — the button must
      // still show because `total` (60) says there's more to fetch from the server.
      expect(screen.getByRole("button", { name: tb.loadMore })).toBeInTheDocument();
    });

    it("fetches the next page from the aggregate endpoint (no portfolioId) on Load more", async () => {
      const spy = vi.fn(async () => ({
        json: async () => ({
          rows: manyRows(5).map((r) => ({ ...r, id: `next-${r.id}` })),
          total: 60,
        }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);
      const fetchSpy = spy as unknown as ReturnType<typeof vi.fn>;

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={manyRows(25)} total={60} />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));

      await waitFor(() =>
        expect(fetchSpy).toHaveBeenCalledWith(
          expect.stringContaining("/api/backend/networth/transactions?"),
        ),
      );
      expect(fetchSpy.mock.calls[0][0]).not.toContain("/portfolios/");

      vi.unstubAllGlobals();
    });

    // Regression (#585): "Load more" used to hardcode a portfolio-wide/networth-wide fetch
    // with no instrument scoping, so it would have pulled in unrelated instruments' rows if
    // ever reached from the instrument detail page. It must carry `instrumentId` through.
    it("includes instrumentId in the aggregate Load more fetch when scoped to an instrument", async () => {
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: [], total: 60 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);
      const fetchSpy = spy as unknown as ReturnType<typeof vi.fn>;

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={manyRows(25)} total={60} instrumentId="instr-1" />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));

      await waitFor(() =>
        expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining("instrumentId=instr-1")),
      );
      expect(fetchSpy.mock.calls[0][0]).toContain("/api/backend/networth/transactions?");

      vi.unstubAllGlobals();
    });

    it("includes instrumentId in the portfolio-scoped Load more fetch when scoped to an instrument", async () => {
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: [], total: 60 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);
      const fetchSpy = spy as unknown as ReturnType<typeof vi.fn>;

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={manyRows(25)}
            total={60}
            portfolioId="p1"
            instrumentId="instr-1"
          />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));

      await waitFor(() =>
        expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining("instrumentId=instr-1")),
      );
      expect(fetchSpy.mock.calls[0][0]).toContain("/api/backend/portfolios/p1/transactions?");

      vi.unstubAllGlobals();
    });
  });

  describe("year filter chip", () => {
    // Regression: the chip used to be gated on years *derived from the currently loaded
    // page* (`yearOptions` falling back to `rows` when the server `years` prop was empty),
    // so it only appeared once a filter (e.g. buy/sell) happened to span multiple years.
    // The server-provided `years` prop must make it show in the unfiltered "All" view too.
    it("shows the year chip in the default view when the server provides multiple years", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={FILTER_ROWS}
            years={["2026", "2025"]}
            total={FILTER_ROWS.length}
          />
        </NextIntlClientProvider>,
      );
      expect(screen.getByLabelText(messages.Transactions.filterYear)).toBeInTheDocument();
    });

    it("hides the year chip when the server reports only one year", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={FILTER_ROWS} years={["2026"]} total={FILTER_ROWS.length} />
        </NextIntlClientProvider>,
      );
      expect(screen.queryByLabelText(messages.Transactions.filterYear)).toBeNull();
    });
  });

  describe("anomaly banner and flagged-rows filter", () => {
    const ANOMALY_ROWS: TxRow[] = [
      {
        id: "a1",
        portfolioId: "p1",
        type: "sell",
        quantity: "100",
        price: "10",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2026-05-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "BBCA", name: "Bank Central Asia" },
      },
      {
        id: "a2",
        portfolioId: "p1",
        type: "buy",
        quantity: "50",
        price: "10",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2026-04-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "TLKM", name: "Telkom" },
      },
      {
        id: "a3",
        portfolioId: "p1",
        type: "buy",
        quantity: "10",
        price: "0",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2026-03-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "AAPL", name: "Apple" },
      },
    ];

    // a1 has an error, a3 has a warning, a2 is clean.
    const MIXED_ANOMALIES = [
      {
        code: "oversell" as const,
        severity: "error" as const,
        scope: "transaction" as const,
        transactionId: "a1",
      },
      {
        code: "zero_price" as const,
        severity: "warning" as const,
        scope: "transaction" as const,
        transactionId: "a3",
      },
    ];

    beforeEach(() => {
      // No `portfolioId` prop is passed in this suite (aggregate mode), so "Show flagged
      // only" fetches via `listNetworthTransactionsByIds`.
      listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) =>
        ANOMALY_ROWS.filter((r) => ids.includes(r.id)),
      );
    });

    it("renders the anomaly banner when transaction-scoped anomalies are present", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={MIXED_ANOMALIES} />
        </NextIntlClientProvider>,
      );
      // Banner text: 1 error + 1 warning → bannerBoth pattern
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    it("shows the 'Show flagged only' toggle when there are row-flagged anomalies", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={MIXED_ANOMALIES} />
        </NextIntlClientProvider>,
      );
      expect(
        screen.getByRole("button", { name: messages.Anomalies.showFlagged }),
      ).toBeInTheDocument();
    });

    it("clicking the toggle shows only flagged rows; clicking again restores all", async () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={MIXED_ANOMALIES} />
        </NextIntlClientProvider>,
      );
      const toggle = screen.getByRole("button", { name: messages.Anomalies.showFlagged });

      // Before: all 3 rows visible.
      expect(screen.getAllByRole("row").slice(1).length).toBe(3);

      fireEvent.click(toggle);
      // Flagged rows are fetched by id (#562), not filtered from what's already rendered —
      // wait for that fetch to resolve. After toggling: only a1 (error) and a3 (warning) —
      // a2 (clean) hidden.
      await waitFor(() => expect(screen.getAllByRole("row").slice(1).length).toBe(2));
      const filtered = screen.getAllByRole("row").slice(1);
      expect(filtered.some((r) => r.textContent?.includes("BBCA"))).toBe(true);
      expect(filtered.some((r) => r.textContent?.includes("AAPL"))).toBe(true);
      expect(filtered.every((r) => !r.textContent?.includes("TLKM"))).toBe(true);
      expect(listNetworthTransactionsByIds).toHaveBeenCalledWith(
        expect.arrayContaining(["a1", "a3"]),
      );

      // Toggle off: all restored.
      fireEvent.click(toggle);
      expect(screen.getAllByRole("row").slice(1).length).toBe(3);
    });

    it("surfaces a flagged row that isn't in the currently-loaded page (regression #562: banner said 2, 'Show flagged only' rendered nothing because the flagged rows sat past the loaded/paginated page)", async () => {
      // `rows` is the currently-loaded page — it does NOT contain the flagged transaction,
      // simulating a flagged row sitting on a later server page. The whole-scope anomalies
      // count still reports it, and the fix fetches it directly by id instead of filtering
      // only what's already loaded.
      const offPageId = "off-page-flagged";
      const offPageRow: TxRow = {
        id: offPageId,
        portfolioId: "p1",
        type: "transfer_in",
        quantity: "1",
        price: "0",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2020-01-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "OFFPAGE", name: "Off Page Co" },
      };
      listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) =>
        [offPageRow].filter((r) => ids.includes(r.id)),
      );

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={ANOMALY_ROWS}
            anomalies={[
              {
                code: "missing_transfer_basis" as const,
                severity: "warning" as const,
                scope: "transaction" as const,
                transactionId: offPageId,
              },
            ]}
          />
        </NextIntlClientProvider>,
      );

      // Before toggling: the loaded page (none of it flagged) is what's shown.
      expect(screen.queryByText("Off Page Co")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));

      // The previously-invisible off-page flagged row now renders instead of an empty list.
      await waitFor(() => expect(screen.getByText("Off Page Co")).toBeInTheDocument());
      expect(listNetworthTransactionsByIds).toHaveBeenCalledWith([offPageId]);
    });

    it("opens the detail sheet when clicking a flagged row in the 'Show flagged only' view (regression #580: reconciliation effect searched accumulatedRows instead of flaggedRows)", async () => {
      const offPageId = "off-page-flagged-580";
      const offPageRow: TxRow = {
        id: offPageId,
        portfolioId: "p1",
        type: "transfer_in",
        quantity: "1",
        price: "0",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2020-01-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "OFFPAGE", name: "Off Page Co" },
      };
      listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) =>
        [offPageRow].filter((r) => ids.includes(r.id)),
      );

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={ANOMALY_ROWS}
            anomalies={[
              {
                code: "missing_transfer_basis" as const,
                severity: "warning" as const,
                scope: "transaction" as const,
                transactionId: offPageId,
              },
            ]}
          />
        </NextIntlClientProvider>,
      );

      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));
      await waitFor(() => expect(screen.getByText("Off Page Co")).toBeInTheDocument());

      // Click the flagged row's keyboard-reachable detail button to open the detail sheet
      // (whole-row onClick is gone for WCAG accessibility, #684 batch-4 review).
      fireEvent.click(detailButton("Off Page Co"));

      // The detail sheet must stay open — pre-fix the reconciliation effect searched
      // accumulatedRows (which doesn't contain the off-page row) and immediately closed it.
      expect(screen.getByRole("button", { name: messages.Manage.edit })).toBeInTheDocument();
    });

    it("auto-clears the flagged filter when the last flagged transaction is dismissed", async () => {
      const { rerender } = render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={MIXED_ANOMALIES} />
        </NextIntlClientProvider>,
      );

      // Turn the filter on: only the 2 flagged rows are visible (fetched by id, #562).
      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));
      await waitFor(() => expect(screen.getAllByRole("row").slice(1).length).toBe(2));

      // Dismissing the last warning → router.refresh re-feeds an empty anomalies list.
      rerender(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={[]} />
        </NextIntlClientProvider>,
      );

      // Filter auto-clears: all rows visible again instead of an empty "No results" list.
      const restored = screen.getAllByRole("row").slice(1);
      expect(restored.length).toBe(3);
      // The previously-hidden clean row (a2 / TLKM) is back.
      expect(restored.some((r) => r.textContent?.includes("TLKM"))).toBe(true);
    });

    it("does not show the headline banner or toggle when only portfolio-scoped anomalies are present", () => {
      const portfolioOnlyAnomalies = [
        {
          code: "reconciliation_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
        },
      ];
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={portfolioOnlyAnomalies} />
        </NextIntlClientProvider>,
      );
      // Headline count only includes row-flaggable anomalies; a portfolio-scoped one (no
      // transactionId) contributes nothing to it — so with only one of those, the "N found"
      // banner doesn't render at all (it's surfaced separately as its own ReconciliationBanner,
      // see the dedicated "renders every portfolio-scoped anomaly" test below).
      expect(screen.queryByRole("alert")).toBeNull();
      // ...and no toggle either (no transactionIds → flaggedCount === 0).
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });

    it("shows no banner when anomalies array is empty (aggregate view)", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={[]} />
        </NextIntlClientProvider>,
      );
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });

    it("never shows an unmapped_broker_events anomaly to the user (admin-only data-mapping issue)", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={ANOMALY_ROWS}
            anomalies={[
              {
                code: "unmapped_broker_events" as const,
                severity: "warning" as const,
                scope: "portfolio" as const,
                meta: { eventType: "foo.bar", count: 3, portfolioId: "p1" },
              },
            ]}
          />
        </NextIntlClientProvider>,
      );
      expect(screen.queryByText(/could not be mapped/)).toBeNull();
      expect(screen.queryByText(messages.Anomalies.codes.unknown)).toBeNull();
      // No transactionId → never a flagged row, so no "Show flagged only" toggle.
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });

    it("renders every portfolio-scoped anomaly, not just the first (regression: reconciliation_gap + 2x position_gap all showed as only 1 banner)", () => {
      const portfolioAnomalies = [
        {
          code: "reconciliation_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: { currency: "EUR", reported: "3552.4", derived: "3579.92", diff: "27.52" },
        },
        {
          code: "position_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: {
            isin: "XF000BTC0017",
            reported: "0.026504",
            derived: "0.000262",
            diff: "0.026242",
          },
        },
        {
          code: "position_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: {
            isin: "XF000ETH0019",
            reported: "0.850477",
            derived: "0.008420",
            diff: "0.842057",
          },
        },
      ];
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={portfolioAnomalies} />
        </NextIntlClientProvider>,
      );
      // All 3 gaps are bundled into one banner with a detail line each (interpolated meta makes
      // each unique), not just the first one found — previously .find() only surfaced one.
      // Bundled: one banner titled for the group, one detail line per gap.
      expect(screen.getAllByText("Broker data doesn't reconcile").length).toBe(1);
      expect(screen.getByText(/XF000BTC0017/)).toBeInTheDocument();
      expect(screen.getByText(/XF000ETH0019/)).toBeInTheDocument();
      // Money / quantities are formatted, not the API's raw decimal strings.
      expect(screen.getByText(/EUR: reported €3,552.40, derived €3,579.92/)).toBeInTheDocument();
      expect(screen.getByText(/reported 0.026504, derived 0.000262/)).toBeInTheDocument();
      // None of these 3 are row-flaggable (no transactionId) → the headline "N found" count
      // excludes them entirely instead of promising rows "Show flagged only" can't produce —
      // they're already visible above as their own banners. No headline banner, no toggle.
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });

    it("headline counts only row-flaggable anomalies, excluding portfolio-scoped ones which render as their own banners instead (regression: banner said 7 warnings, 'Show flagged only' showed only 4)", async () => {
      const mixedWithPortfolio = [
        ...MIXED_ANOMALIES, // a1: 1 error, a3: 1 warning — both row-flaggable
        {
          code: "reconciliation_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: { currency: "EUR", reported: "1", derived: "2", diff: "1" },
        },
        {
          code: "position_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: { isin: "ISIN1", reported: "1", derived: "2", diff: "1" },
        },
        {
          code: "position_gap" as const,
          severity: "warning" as const,
          scope: "portfolio" as const,
          meta: { isin: "ISIN2", reported: "1", derived: "2", diff: "1" },
        },
      ];
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={mixedWithPortfolio} />
        </NextIntlClientProvider>,
      );
      // Headline = 1 error (a1) + 1 warning (a3) ONLY — exactly what "Show flagged only" can
      // show. The 3 portfolio-scoped anomalies render as their own ReconciliationBanners
      // instead of inflating this count to a number nothing on the page can match.
      expect(screen.getByText("1 error and 1 warning found in your data")).toBeInTheDocument();
      // All three gaps share ONE bundled banner.
      expect(screen.getAllByText("Broker data doesn't reconcile").length).toBe(1);
      expect(screen.getAllByText(/reconciliation gap vs\. broker/).length).toBe(2);
      expect(screen.getAllByText(/off the broker's balance/).length).toBe(1);
      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));
      await waitFor(() => expect(screen.getAllByRole("row").slice(1).length).toBe(2));
    });

    it("collapses two anomalies on the same transaction to one worst-severity row instead of double-counting", () => {
      const sameTxAnomalies = [
        {
          code: "oversell" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          transactionId: "a1",
        },
        {
          code: "zero_price" as const,
          severity: "warning" as const,
          scope: "transaction" as const,
          transactionId: "a1",
        },
      ];
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={sameTxAnomalies} />
        </NextIntlClientProvider>,
      );
      // a1 carries both — dedup keeps only the worse (error), so this is 1 error / 0 warnings,
      // not "1 error and 1 warning" (which would double-count the same row).
      expect(screen.getByText("1 data error found")).toBeInTheDocument();
    });

    it("surfaces a negative_cash anomaly with no transactionId as its own banner instead of dropping it (edge case: not row-flaggable, not a hardcoded portfolio-scope code)", () => {
      const orphanedNegativeCash = [
        {
          code: "negative_cash" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          // No transactionId — no cash-flow row matched that day. Under the old hardcoded
          // 3-code partition this fell into neither bucket: excluded from the row map (no
          // transactionId) AND excluded from portfolioAnomalies (scope isn't "portfolio"),
          // so it was counted nowhere and shown nowhere.
          meta: { currency: "EUR", balance: -8e-11 },
        },
      ];
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={ANOMALY_ROWS} anomalies={orphanedNegativeCash} />
        </NextIntlClientProvider>,
      );
      // Partitioned by `isRowAnomaly` (transactionId presence), not by code or scope — so it
      // renders as its own ReconciliationBanner rather than vanishing.
      expect(screen.getByText(messages.Anomalies.reconciliationTitle)).toBeInTheDocument();
      // Not row-flaggable → no headline banner (0/0 row-attached) and no toggle.
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });

    it("batch-deletes a flagged row that's outside the accumulated window (regression: Hermes flagged-view edge case)", async () => {
      // The flagged row `off1` is NOT in the initial `rows` (accumulatedRows). It only
      // appears via the by-id fetch when "Show flagged only" is on. Before the fix,
      // onBatchDelete iterated accumulatedRows and silently dropped it.
      const OFF_PAGE_FLAGGED: TxRow = {
        id: "off1",
        portfolioId: "p1",
        type: "sell",
        quantity: "100",
        price: "10",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2026-06-01T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "OFF1", name: "Off Page Flagged" },
      };
      const offPageAnomalies = [
        // a1 (Bank Central Asia) is also flagged so it's visible in the flagged view alongside
        // off1 — enterSelectionMode needs a row that's in the DOM to long-press.
        {
          code: "oversell" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          transactionId: "a1",
        },
        {
          code: "oversell" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          transactionId: "off1",
        },
      ];
      // The by-id fetch must return all requested rows so the flagged view shows both
      // a1 (Bank Central Asia, in ANOMALY_ROWS) and off1 (only in the mock).
      listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) => {
        const fromAnomalyRows = ANOMALY_ROWS.filter((r) => ids.includes(r.id));
        const off1 = ids.includes("off1") ? [OFF_PAGE_FLAGGED] : [];
        return [...fromAnomalyRows, ...off1];
      });

      bulkDeleteTransactions.mockClear();

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={ANOMALY_ROWS}
            anomalies={offPageAnomalies}
            showPortfolio={false}
          />
        </NextIntlClientProvider>,
      );

      // Turn on "Show flagged only" — the by-id fetch brings in `off1`.
      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));
      await waitFor(() => expect(screen.getByText("Off Page Flagged")).toBeInTheDocument());

      // Enter selection mode via long-press on a row that's in the DOM (Bank Central Asia
      // is in ANOMALY_ROWS and visible in the flagged view). Then select-all picks up
      // every visible row including off1 — which is NOT in accumulatedRows but IS in
      // flaggedRows. The fix sources onBatchDelete from batchSourceRows (flaggedRows
      // when showFlagged) so the delete call includes off1.
      enterSelectionMode();
      fireEvent.click(screen.getByLabelText(tb.selectAll));
      fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.delete) }));
      fireEvent.click(screen.getByRole("button", { name: tb.confirm }));

      await waitFor(() =>
        expect(bulkDeleteTransactions).toHaveBeenCalledWith("p1", expect.arrayContaining(["off1"])),
      );
    });

    it("draft count sources from flaggedRows in the flagged view (regression: Hermes flagged-view draftCount)", async () => {
      // In the flagged view, draftCount should count drafts from flaggedRows (what the user
      // sees), not from accumulatedRows (which may contain non-flagged drafts). Before the
      // fix, draftCount always used accumulatedRows, making the draft-filter count and the
      // setDraftFilter('all') auto-reset inconsistent with the selection source.
      const DRAFT_FLAGGED: TxRow = {
        ...ANOMALY_ROWS[0],
        id: "draft-flag",
        status: "draft",
      };
      // a1 is a normal flagged row; off-page draft-flag is also flagged.
      const flaggedDraftAnomalies = [
        {
          code: "oversell" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          transactionId: "a1",
        },
        {
          code: "oversell" as const,
          severity: "error" as const,
          scope: "transaction" as const,
          transactionId: "draft-flag",
        },
      ];
      // accumulatedRows contains an additional non-flagged draft (not in flaggedRows).
      const NON_FLAGGED_DRAFT: TxRow = {
        ...ANOMALY_ROWS[1],
        id: "non-flagged-draft",
        status: "draft",
      };
      listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) => {
        const fromAnomalyRows = ANOMALY_ROWS.filter((r) => ids.includes(r.id) && r.id !== "a1");
        const a1 = ids.includes("a1") ? [{ ...ANOMALY_ROWS[0] }] : [];
        const draftFlag = ids.includes("draft-flag") ? [DRAFT_FLAGGED] : [];
        return [...a1, ...fromAnomalyRows, ...draftFlag];
      });

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={[ANOMALY_ROWS[0], NON_FLAGGED_DRAFT]}
            anomalies={flaggedDraftAnomalies}
            showPortfolio={false}
          />
        </NextIntlClientProvider>,
      );

      // Before turning on "Show flagged only": accumulatedRows has 2 rows, 1 is a draft
      // (NON_FLAGGED_DRAFT). draftCount = 1.
      const draftSelect = screen.getByRole("combobox", {
        name: messages.Transactions.filterDraftLabel,
      });
      expect(draftSelect.querySelector('option[value="drafts"]')?.textContent).toContain("1");

      // Turn on "Show flagged only" — flaggedRows has a1 (normal) + draft-flag (draft).
      // draftCount should now be 1 (draft-flag), not 2 (which it would be if sourced from
      // accumulatedRows since NON_FLAGGED_DRAFT is also a draft but not flagged).
      fireEvent.click(screen.getByRole("button", { name: messages.Anomalies.showFlagged }));
      await waitFor(() => expect(screen.getAllByText("Bank Central Asia")).toHaveLength(2));

      // Re-query the select after the re-render.
      const draftSelectAfter = screen.getByRole("combobox", {
        name: messages.Transactions.filterDraftLabel,
      });
      expect(draftSelectAfter.querySelector('option[value="drafts"]')?.textContent).toContain("1");
    });
  });

  describe("text search", () => {
    // One shared search input (ToolbarSearch, part of the standardized TableToolbar
    // scaffold) reflows between a mobile and desktop width via CSS rather than
    // rendering twice — see components/table-toolbar.tsx.
    function getSearchInputs() {
      return screen.getAllByPlaceholderText(messages.Transactions.searchPlaceholder);
    }

    it("renders a search input", () => {
      renderFilterTable();
      const inputs = getSearchInputs();
      expect(inputs.length).toBe(1);
      inputs.forEach((input) => expect(input).toBeInTheDocument());
    });

    it("filters rows by instrument symbol", () => {
      renderFilterTable({ searchQuery: "BBCA" });
      // FILTER_ROWS: f1 (BBCA buy) + f2 (BBCA dividend) match; f3 (AAPL buy) does not.
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(2);
      expect(rows.every((r) => r.textContent?.includes("BBCA"))).toBe(true);
    });

    it("filters rows by instrument name (case-insensitive)", () => {
      renderFilterTable({ searchQuery: "apple" });
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(1);
      expect(rows[0]).toHaveTextContent("AAPL");
    });

    it("filters rows by raw type string", () => {
      renderFilterTable({ searchQuery: "dividend" });
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(1);
      expect(rows[0]).toHaveTextContent("BBCA");
    });

    it("shows noResults message when search matches nothing", () => {
      renderFilterTable({ searchQuery: "xyznonexistent" });
      // Empty message renders in both the desktop table and the mobile list.
      expect(screen.getAllByText(messages.Transactions.noResults).length).toBeGreaterThan(0);
    });

    it("shows empty (not noResults) when the full row set is empty and there is no query", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} />
        </NextIntlClientProvider>,
      );
      expect(screen.getAllByText(messages.Transactions.empty).length).toBeGreaterThan(0);
      expect(screen.queryByText(messages.Transactions.noResults)).toBeNull();
    });

    it("clearing the search via the X button restores all rows", () => {
      renderFilterTable({ searchQuery: "BBCA" });
      // The clear button should be visible (single shared copy, see getSearchInputs
      // above) when a search query is active.
      const clearButtons = screen.getAllByRole("button", {
        name: messages.Transactions.searchClear,
      });
      expect(clearButtons.length).toBe(1);
      clearButtons.forEach((button) => expect(button).toBeInTheDocument());
    });

    it("composes text search with the Buys chip filter", () => {
      renderFilterTable({ typeFilter: "buy", searchQuery: "AAPL" });
      // Only f3 (AAPL buy) matches both filters.
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.length).toBe(1);
      expect(rows[0]).toHaveTextContent("AAPL");
    });
  });

  describe("anomaly tooltip", () => {
    it("localizes the negative_cash flag tooltip with the formatted balance", async () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={ROWS}
            anomalies={[
              {
                code: "negative_cash",
                severity: "error",
                scope: "transaction",
                transactionId: "t1",
                meta: { currency: "EUR", balance: "-0.98" },
              },
            ]}
          />
        </NextIntlClientProvider>,
      );
      // The flag renders in both the desktop table and the mobile list.
      const flag = screen.getAllByLabelText(/Negative cash balance/)[0];
      expect(flag).toHaveAttribute("aria-label", expect.stringContaining("-€0.98"));
      fireEvent.focus(flag!);
      expect((await screen.findAllByText(/-€0\.98/)).length).toBeGreaterThan(0);
    });
  });

  describe("filter-scoped summary banners", () => {
    const b = messages.Transactions.banners;

    it("shows the All banner (Invested/Proceeds/Income tiles) by default", () => {
      renderFilterTable();
      // Boxes from 672px and the phone strip both name the figures.
      expect(screen.getAllByText(b.invested).length).toBeGreaterThan(0);
      expect(screen.getAllByText(b.proceeds).length).toBeGreaterThan(0);
      expect(screen.getAllByText(b.cashFlowMix).length).toBeGreaterThan(0);
    });

    it("does not render the All banner when there are no rows", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={[]} />
        </NextIntlClientProvider>,
      );
      expect(screen.queryByText(b.invested)).toBeNull();
    });

    it("switches to the Income banner when the Income chip is selected", () => {
      renderFilterTable({ typeFilter: "income" });
      expect(screen.queryByText(b.invested)).toBeNull();
      expect(screen.getAllByText(b.projected12mo).length).toBeGreaterThan(0);
      expect(screen.getAllByText(b.bySource).length).toBeGreaterThan(0);
    });

    it("switches to the Buys banner when the Buys chip is selected", () => {
      renderFilterTable({ typeFilter: "buy" });
      // Only the buy figures: the filtered server totals would print Proceeds and Income as 0.
      expect(screen.getAllByText(b.invested).length).toBeGreaterThan(0);
      expect(screen.queryByText(b.proceeds)).toBeNull();
      expect(screen.queryByText(b.cashFlowMix)).toBeNull();
      expect(screen.getAllByText(b.averageOrder).length).toBeGreaterThan(0);
      expect(screen.getAllByText(b.mostBought).length).toBeGreaterThan(0);
    });

    it("shows the reconciliation banner for a portfolio-scoped anomaly, independent of Show flagged", () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={FILTER_ROWS}
            anomalies={[
              {
                code: "reconciliation_gap",
                severity: "warning",
                scope: "portfolio",
                meta: { currency: "EUR", reported: "100", derived: "98" },
              },
            ]}
          />
        </NextIntlClientProvider>,
      );
      expect(screen.getByText(messages.Anomalies.reconciliationTitle)).toBeInTheDocument();
      expect(screen.getByText(messages.Anomalies.portfolioTag)).toBeInTheDocument();
      // meta fields must interpolate into the detail string (regression: previously
      // `codes.reconciliation_gap` was rendered with no values, throwing next-intl's
      // FORMATTING_ERROR).
      expect(
        screen.getByText(
          "Cash is €2.00 off the broker's balance (EUR: reported €100.00, derived €98.00)",
        ),
      ).toBeInTheDocument();
      // No transaction-scoped anomaly → no "Show flagged" toggle, yet the recon banner shows.
      expect(screen.queryByRole("button", { name: messages.Anomalies.showFlagged })).toBeNull();
    });
  });

  describe("detail-sheet open via keyboard-reachable button", () => {
    // The whole-row onClick (which used to open the TransactionDetailSheet) is gone for
    // WCAG keyboard-reachability — the only keyboard-reachable trigger is a dedicated
    // button. Helper: scope to a single row's button via the row's text label.
    function detailButton(rowLabel: string) {
      const table = screen.getByRole("table");
      const row = within(table).getByText(rowLabel).closest("tr")!;
      return within(row as HTMLElement).getByRole("button", {
        name: messages.Manage.viewDetails,
      });
    }

    it("opens the detail sheet via a per-row button (no whole-row onClick)", () => {
      renderTable(true);
      fireEvent.click(detailButton("Bank Central Asia"));
      // The sheet's overflow menu's Edit button is the canonical signal the sheet is open.
      expect(screen.getByRole("button", { name: messages.Manage.edit })).toBeInTheDocument();
    });

    it("clicking a non-button cell on the row no longer opens the detail sheet", () => {
      renderTable(true);
      // The date cell used to bubble to the row's onClick. It now does nothing.
      const table = screen.getByRole("table");
      const row = within(table).getByText("Bank Central Asia").closest("tr")!;
      const dateCell = within(row as HTMLElement).getByText(/^1 Feb/);
      fireEvent.click(dateCell);
      expect(screen.queryByRole("button", { name: messages.Manage.edit })).toBeNull();
    });
  });

  describe("keyboard accessibility", () => {
    it("renders exactly one focusable anchor per row (the per-cell instrument link)", () => {
      renderTable(true);
      // Skip the header row — only count data rows.
      const rows = screen.getAllByRole("row").slice(1);
      const dataRows = rows.filter((r) => !r.querySelector("td[colspan]"));
      expect(dataRows.length).toBeGreaterThan(0);
      for (const row of dataRows) {
        const anchors = row.querySelectorAll("a");
        expect(anchors.length, `row ${row.textContent}`).toBe(1);
      }
    });
  });

  describe("draft filter across paginated pages", () => {
    const PAGE1_ROWS: TxRow[] = Array.from({ length: 25 }, (_, i) => ({
      id: `p1-${i}`,
      portfolioId: "p1",
      type: "buy" as const,
      quantity: "1",
      price: "100",
      fees: "0",
      tax: null,
      fxRate: null,
      currency: "IDR",
      executedAt: `2026-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
      source: "manual" as const,
      instrument: { symbol: `NORM${i}`, name: `Normal ${i}` },
    }));

    const PAGE2_DRAFT: TxRow[] = [
      {
        id: "draft-p2-1",
        portfolioId: "p1",
        type: "buy",
        quantity: "3",
        price: "50",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: "2026-02-01T00:00:00.000Z",
        source: "csv",
        status: "draft",
        instrument: { symbol: "DFT1", name: "Draft On Page 2" },
      },
    ];

    it("shows the draft filter when drafts only exist on page 2+", async () => {
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: PAGE2_DRAFT, total: 26 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={PAGE1_ROWS} total={26} />
        </NextIntlClientProvider>,
      );

      // Page 1 has zero drafts — the draft filter should NOT be visible initially.
      expect(
        screen.queryByRole("combobox", { name: messages.Transactions.filterDraftLabel }),
      ).toBeNull();

      // Load page 2 which contains a draft row.
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());

      // Now that the draft is accumulated, the filter must appear.
      expect(
        screen.getByRole("combobox", { name: messages.Transactions.filterDraftLabel }),
      ).toBeInTheDocument();

      vi.unstubAllGlobals();
    });

    it("shows the draft filter with the correct count after loading page 2", async () => {
      const PAGE2_TWO_DRAFTS: TxRow[] = [
        {
          id: "draft-p2-1",
          portfolioId: "p1",
          type: "buy",
          quantity: "3",
          price: "50",
          fees: "0",
          tax: null,
          fxRate: null,
          currency: "IDR",
          executedAt: "2026-02-01T00:00:00.000Z",
          source: "csv",
          status: "draft",
          instrument: { symbol: "DFT1", name: "Draft 1" },
        },
        {
          id: "draft-p2-2",
          portfolioId: "p1",
          type: "sell",
          quantity: "1",
          price: "200",
          fees: "0",
          tax: null,
          fxRate: null,
          currency: "IDR",
          executedAt: "2026-02-02T00:00:00.000Z",
          source: "csv",
          status: "draft",
          instrument: { symbol: "DFT2", name: "Draft 2" },
        },
      ];
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: PAGE2_TWO_DRAFTS, total: 27 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={PAGE1_ROWS} total={27} />
        </NextIntlClientProvider>,
      );

      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());

      // The filter should show the correct draft count (2).
      const draftSelect = screen.getByRole("combobox", {
        name: messages.Transactions.filterDraftLabel,
      });
      expect(draftSelect).toBeInTheDocument();
      expect(draftSelect).toHaveValue("all");
      // The option text includes the count.
      const draftOption = draftSelect.querySelector('option[value="drafts"]');
      expect(draftOption?.textContent).toContain("2");

      vi.unstubAllGlobals();
    });

    it("keeps Load more visible when the draft filter is active but not all pages are loaded", async () => {
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: PAGE2_DRAFT, total: 26 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={PAGE1_ROWS} total={26} />
        </NextIntlClientProvider>,
      );

      // Load page 2.
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());

      // Switch to drafts filter — 1 draft loaded, but total (26) > accumulatedRows.length
      // is now false (26 === 26), so Load more hides.
      fireEvent.change(
        screen.getByRole("combobox", { name: messages.Transactions.filterDraftLabel }),
        { target: { value: "drafts" } },
      );

      // All pages loaded — Load more should be hidden.
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();

      vi.unstubAllGlobals();
    });

    it("with ?status=draft, Load more pages through drafts only and sends status to the API", async () => {
      // The server already narrowed rows/total to drafts: 40 drafts, 25 on page 1.
      const draftRow = (i: number): TxRow => ({
        ...PAGE1_ROWS[0],
        id: `dr-${i}`,
        status: "draft" as const,
        instrument: { symbol: `DR${i}`, name: `Draft ${i}` },
      });
      const page1 = Array.from({ length: 25 }, (_, i) => draftRow(i));
      const page2 = Array.from({ length: 15 }, (_, i) => draftRow(25 + i));
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: page2, total: 40 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={page1}
            total={40}
            draftCount={40}
            statusFilter="draft"
            portfolioId="p1"
          />
        </NextIntlClientProvider>,
      );
      expect(screen.getAllByRole("row").slice(1).length).toBe(25);
      expect(screen.getByText(/Showing 25 of 40/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());
      expect((spy as unknown as { mock: { calls: string[][] } }).mock.calls[0][0]).toContain(
        "status=draft",
      );
      await waitFor(() => expect(screen.getAllByRole("row").slice(1).length).toBe(40));
      expect(screen.queryByRole("button", { name: tb.loadMore })).toBeNull();

      vi.unstubAllGlobals();
    });

    it("batch-confirms draft rows loaded from page 2", async () => {
      resolveDraftTransactions.mockClear();
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: PAGE2_DRAFT, total: 26 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={PAGE1_ROWS} total={26} portfolioId="p1" />
        </NextIntlClientProvider>,
      );

      // Load page 2 containing the draft.
      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());

      // The draft row from page 2 is now accumulated — enter selection mode (no draft filter
      // needed; both normal and draft rows are visible) and select the draft row directly.
      enterSelectionMode("Draft On Page 2");
      fireEvent.click(screen.getByLabelText(tb.selectAll));
      fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.confirmDrafts) }));

      await waitFor(() =>
        expect(resolveDraftTransactions).toHaveBeenCalledWith("p1", ["draft-p2-1"], "confirm"),
      );

      vi.unstubAllGlobals();
    });

    it("keeps Load more visible under the draft filter when total > accumulatedRows (non-draft rows remain on unloaded pages)", async () => {
      // Scenario from Hermes' re-review: accumulatedRows.length < total (non-draft rows on
      // unloaded pages) while all drafts are already accumulated. Under the draft filter,
      // Load More must stay visible so the user can load more pages that might contain
      // additional drafts. This proves the hasMore logic correctly keeps the
      // server-fetch clause active even when the visible (filtered) window is already full.
      const PAGE1_ONLY_DRAFTS: TxRow[] = Array.from({ length: 10 }, (_, i) => ({
        id: `pd-${i}`,
        portfolioId: "p1",
        type: "buy" as const,
        quantity: "1",
        price: "100",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "IDR",
        executedAt: `2026-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
        source: "csv" as const,
        status: "draft" as const,
        instrument: { symbol: `PD${i}`, name: `Page1Draft ${i}` },
      }));

      // total=30, but only 10 drafts on page 1 — 20 non-draft rows remain on unloaded pages.
      // The draft filter shows only the 10 drafts, all fitting in the window. Load More must
      // stay visible because total > accumulatedRows.length (non-draft pages may also contain
      // drafts, and we can't know without loading).
      const spy = vi.fn(async () => ({
        json: async () => ({ rows: [], total: 30 }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable rows={PAGE1_ONLY_DRAFTS} total={30} />
        </NextIntlClientProvider>,
      );

      // Switch to drafts filter.
      fireEvent.change(
        screen.getByRole("combobox", { name: messages.Transactions.filterDraftLabel }),
        { target: { value: "drafts" } },
      );

      // 10 drafts visible, all fit in one page — but total (30) > accumulatedRows (10),
      // so Load More must stay visible to allow loading more pages.
      expect(screen.getByRole("button", { name: tb.loadMore })).toBeInTheDocument();

      vi.unstubAllGlobals();
    });
  });

  describe("per-month transaction counts on month headings", () => {
    it("shows the full month count when a month straddles two pages and keeps it after Load more", async () => {
      const tb = messages.Transactions.batch;
      const PAGE1_NOV: TxRow[] = Array.from({ length: 25 }, (_, i) => ({
        id: `nov-p1-${i}`,
        portfolioId: "p1",
        type: "buy" as const,
        quantity: "1",
        price: "100",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "EUR",
        executedAt: `2026-11-${String(28 - (i % 25)).padStart(2, "0")}T00:00:00.000Z`,
        source: "manual" as const,
        instrument: { symbol: `N${i}`, name: `Nov ${i}` },
      }));
      const PAGE2_ROWS: TxRow[] = [
        {
          id: "nov-p2-1",
          portfolioId: "p1",
          type: "buy",
          quantity: "1",
          price: "100",
          fees: "0",
          tax: null,
          fxRate: null,
          currency: "EUR",
          executedAt: "2026-11-01T00:00:00.000Z",
          source: "manual",
          instrument: { symbol: "N25", name: "Nov 25" },
        },
        {
          id: "oct-p2-1",
          portfolioId: "p1",
          type: "buy",
          quantity: "1",
          price: "100",
          fees: "0",
          tax: null,
          fxRate: null,
          currency: "EUR",
          executedAt: "2026-10-15T00:00:00.000Z",
          source: "manual",
          instrument: { symbol: "O1", name: "Oct 1" },
        },
      ];

      const spy = vi.fn(async () => ({
        json: async () => ({
          rows: PAGE2_ROWS,
          total: 27,
          monthCounts: { "2026-11": 26, "2026-10": 1 },
        }),
      })) as unknown as typeof fetch;
      vi.stubGlobal("fetch", spy);

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <TransactionsTable
            rows={PAGE1_NOV}
            total={27}
            portfolioId="p1"
            monthCounts={{ "2026-11": 26, "2026-10": 1 }}
          />
        </NextIntlClientProvider>,
      );

      // Before Load more: only 25 rows of November 2026 are loaded, but the heading shows 26.
      // Rendered in both desktop table and mobile list.
      expect(screen.getAllByText("26 transactions")).toHaveLength(2);
      expect(screen.queryByText("1 transaction")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: tb.loadMore }));
      await waitFor(() => expect(spy).toHaveBeenCalled());

      // After Load more: November 2026 still shows 26, and October 2026 shows singular "1 transaction".
      await waitFor(() => {
        expect(screen.getAllByText("26 transactions")).toHaveLength(2);
        expect(screen.getAllByText("1 transaction")).toHaveLength(2);
      });

      vi.unstubAllGlobals();
    });

    it("renders Indonesian plural messages and counts flagged rows directly in Needs review", async () => {
      const idMessages = (await import("../messages/id.json")).default;
      const flaggedRow: TxRow = {
        ...ROWS[0],
        id: "t1",
        executedAt: "2026-02-01T00:00:00.000Z",
      };
      listNetworthTransactionsByIds.mockResolvedValueOnce([flaggedRow]);

      render(
        <NextIntlClientProvider locale="id" messages={idMessages}>
          <TransactionsTable
            rows={ROWS}
            total={10}
            monthCounts={{ "2026-02": 8, "2026-01": 2 }}
            anomalies={[
              {
                code: "zero_price",
                severity: "warning",
                scope: "transaction",
                transactionId: "t1",
              },
            ]}
          />
        </NextIntlClientProvider>,
      );

      expect(screen.getAllByText("8 transaksi")).toHaveLength(2);
      expect(screen.getAllByText("2 transaksi")).toHaveLength(2);

      // Switch to Needs review: only 1 flagged row in 2026-02, so heading updates to 1 transaksi.
      fireEvent.click(
        screen.getByRole("button", {
          name: /Perlu ditinjau/,
        }),
      );
      await waitFor(() => {
        expect(screen.getAllByText("1 transaksi")).toHaveLength(2);
      });
    });
  });
});

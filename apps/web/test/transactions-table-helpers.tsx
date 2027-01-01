import { vi } from "vitest";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { TransactionsTable, type TxRow } from "../src/components/transactions-table";

// The transactions-table suites render large tables / paginated drafts: ~5s per test under CPU
// load, which trips vitest's default 5s timeout on busy hosts and CI shards. Set here so that it
// applies to every file importing these helpers; if the slow path persists, trim the heavy
// fixtures (manyRows, paginated drafts).
vi.setConfig({ testTimeout: 20_000 });
export const refresh = vi.fn();
export const push = vi.fn();
export const replace = vi.fn();
// Mutable per-test "current route" — defaults to Activity's own path. Tests that need to
// prove the instrument page's filter chips/search stay in place (rather than hardcoding
// `/transactions`, #585) override this before rendering.
let mockPathname = "/transactions";

/** Tests in other modules cannot assign the binding above directly. */
export function setMockPathname(pathname: string) {
  mockPathname = pathname;
}
export const bulkDeleteTransactions = vi.fn(async () => ({ deleted: 1 }));
const deleteTransaction = vi.fn(async () => undefined);
const setTransactionStatus = vi.fn(async () => ({}));
export const resolveDraftTransactions = vi.fn(async () => ({ updated: 1 }));
export const reassignTransactions = vi.fn(async () => ({
  moved: 1,
  skippedConflicts: 0,
  skippedLoans: 0,
  skippedMergers: 0,
}));
export const previewMergeTransactions = vi.fn(async () => ({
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
export const mergeTransactions = vi.fn(async () => ({ survivorId: "m1" }));
// "Show flagged only" fetches the flagged rows by id (#562) instead of filtering only
// already-rendered rows — each test in the flagged-filter suite (transactions-table.test.tsx)
// points these at its own fixture via `.mockImplementation`.
const listTransactionsByIds = vi.fn(async (_portfolioId: string, _ids: string[]) => [] as TxRow[]);
export const listNetworthTransactionsByIds = vi.fn(async (_ids: string[]) => [] as TxRow[]);
export const listMatchingTransactionKeys = vi.fn(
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
export const PORTFOLIOS = [
  { id: "p1", name: "Main", brokerage: null, accountHolder: null },
  { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
];
export const ROWS: TxRow[] = [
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
export const FILTER_ROWS: TxRow[] = [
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
export function renderFilterTable({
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
export function renderSingleRow(row: TxRow) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TransactionsTable rows={[row]} />
    </NextIntlClientProvider>,
  );
}
export const tb = messages.Transactions.batch;
/** Batch-select checkboxes are hidden until a long-press enters selection mode. Simulate
 *  the press-and-hold (450ms) on a row to reveal them. */
export function enterSelectionMode(rowLabel = "Bank Central Asia") {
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
export const MERGE_ROWS: TxRow[] = [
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
export function renderTable(showPortfolio = false) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TransactionsTable rows={ROWS} showPortfolio={showPortfolio} />
    </NextIntlClientProvider>,
  );
}
// Scope to a row's own "select transaction" checkbox in the desktop table (both the
// desktop and mobile renderings share the checkbox's aria-label, so an unscoped query
// would match both).
export function selectRowCheckbox(label: string) {
  const table = screen.getByRole("table");
  const row = within(table).getByText(label).closest("tr")!;
  return within(row as HTMLElement).getByLabelText(tb.selectRow);
}
// Scope a row's own keyboard-reachable detail-sheet-open button. Used by every test
// that used to `fireEvent.click(screen.getByText(rowLabel))` before the row-level
// onClick was removed for accessibility.
export function detailButton(rowLabel: string) {
  const table = screen.getByRole("table");
  const row = within(table).getByText(rowLabel).closest("tr")!;
  return within(row as HTMLElement).getByRole("button", {
    name: messages.Manage.viewDetails,
  });
}

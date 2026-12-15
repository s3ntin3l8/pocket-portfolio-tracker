import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { clearAssistantReturn, setAssistantReturn } from "@/lib/assistant-return";

vi.setConfig({ testTimeout: 20_000 });

const refresh = vi.fn();
const openAssistant = vi.fn();
const resolveDraftTransactions = vi.fn(async () => ({ updated: 1 }));
const getImport = vi.fn(async (_id: string) => ({ status: "confirmed", hasDraft: false }));
const apiMock = {
  resolveDraftTransactions,
  getImport,
  bulkDeleteTransactions: vi.fn(async () => ({ deleted: 1 })),
  deleteTransaction: vi.fn(async () => undefined),
  setTransactionStatus: vi.fn(async () => ({})),
  listMatchingTransactionKeys: vi.fn(async () => ({ rows: [], truncatedAt: null })),
  getGoldSources: vi.fn(async () => []),
  searchInstruments: vi.fn(async () => []),
  lookupInstruments: vi.fn(async () => []),
};

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/transactions",
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/api", () => ({ useApiClient: () => apiMock }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/assistant/assistant-provider", () => ({
  useAssistant: () => ({
    available: true,
    status: null,
    isOpen: false,
    open: openAssistant,
    close: vi.fn(),
  }),
}));

import { TransactionsTable, type TxRow } from "../src/components/transactions-table";

const row = (id: string, over: Partial<TxRow> = {}): TxRow => ({
  id,
  portfolioId: "p1",
  type: "buy",
  quantity: "10",
  price: "100",
  fees: "0",
  tax: null,
  fxRate: null,
  currency: "IDR",
  executedAt: "2026-02-01T00:00:00.000Z",
  source: "manual",
  instrumentId: "i1",
  instrument: { symbol: "BBCA", name: "Bank Central Asia" },
  status: "draft",
  importId: "impX",
  viaAssistant: true,
  ...over,
});

const renderTable = (rows: TxRow[]) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TransactionsTable rows={rows} />
    </NextIntlClientProvider>,
  );

const selectAllAndConfirm = () => {
  const tr = screen.getAllByText("Bank Central Asia")[0].closest("tr")!;
  vi.useFakeTimers();
  fireEvent.pointerDown(tr);
  act(() => {
    vi.advanceTimersByTime(500);
  });
  fireEvent.pointerUp(tr);
  vi.useRealTimers();
  fireEvent.click(screen.getByLabelText(messages.Transactions.batch.selectAll));
  fireEvent.click(
    screen.getByRole("button", {
      name: new RegExp(messages.Transactions.batch.confirmDrafts),
    }),
  );
};

describe("Activity: assistant drafts", () => {
  beforeEach(() => {
    clearAssistantReturn();
    openAssistant.mockClear();
    resolveDraftTransactions.mockClear();
    getImport.mockReset();
    getImport.mockResolvedValue({ status: "confirmed", hasDraft: false });
  });

  it("tags a draft written by the assistant, and not the same row once booked", () => {
    const { unmount } = renderTable([row("t1")]);
    expect(screen.getAllByText(messages.Manage.status.badgeAssistant).length).toBeGreaterThan(0);
    unmount();
    renderTable([row("t1", { status: "normal" })]);
    expect(screen.queryByText(messages.Manage.status.badgeAssistant)).toBeNull();
    expect(screen.getAllByText("Manual").length).toBeGreaterThan(0);
  });

  it("reopens the assistant once a batch confirm leaves the marked import without drafts", async () => {
    setAssistantReturn("impX", "/en/assistant");
    renderTable([row("t1"), row("t2")]);
    selectAllAndConfirm();
    await waitFor(() => expect(openAssistant).toHaveBeenCalledTimes(1));
    expect(getImport).toHaveBeenCalledWith("impX");
  });

  it("keeps the marker and the assistant closed while the import still has a draft", async () => {
    setAssistantReturn("impX", "/en/assistant");
    getImport.mockResolvedValue({ status: "confirmed", hasDraft: true });
    renderTable([row("t1"), row("t2")]);
    selectAllAndConfirm();
    await waitFor(() => expect(getImport).toHaveBeenCalled());
    await waitFor(() => expect(resolveDraftTransactions).toHaveBeenCalled());
    expect(openAssistant).not.toHaveBeenCalled();
  });

  it("does nothing for the assistant when no marker is set", async () => {
    renderTable([row("t1"), row("t2")]);
    selectAllAndConfirm();
    await waitFor(() => expect(resolveDraftTransactions).toHaveBeenCalled());
    expect(getImport).not.toHaveBeenCalled();
    expect(openAssistant).not.toHaveBeenCalled();
  });
});

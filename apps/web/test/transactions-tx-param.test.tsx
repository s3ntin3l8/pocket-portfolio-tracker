import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

vi.mock("next/navigation", async (importOriginal) => {
  const React = await import("react");
  return {
    ...(await importOriginal<typeof import("next/navigation")>()),
    usePathname: () => window.location.pathname,
    useSearchParams: () => {
      const search = React.useSyncExternalStore(
        (cb: () => void) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
        () => window.location.search,
      );
      return new URLSearchParams(search);
    },
  };
});

vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/transactions",
    Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
      React.createElement("a", { href, ...rest }, children),
  };
});

const apiMock = {
  bulkDeleteTransactions: vi.fn(async () => ({ deleted: 1 })),
  deleteTransaction: vi.fn(async () => undefined),
  setTransactionStatus: vi.fn(async () => ({})),
  resolveDraftTransactions: vi.fn(async () => ({ updated: 1 })),
  reassignTransactions: vi.fn(async () => ({
    moved: 1,
    skippedConflicts: 0,
    skippedLoans: 0,
    skippedMergers: 0,
  })),
  previewMergeTransactions: vi.fn(),
  mergeTransactions: vi.fn(),
  listTransactionsByIds: vi.fn(async () => []),
  listMatchingTransactionKeys: vi.fn(async () => ({ rows: [], truncatedAt: null })),
  listNetworthTransactionsByIds: vi.fn(async () => []),
  getGoldSources: vi.fn(async () => []),
  searchInstruments: vi.fn(async () => []),
  lookupInstruments: vi.fn(async () => []),
};
vi.mock("@/lib/api", () => ({ useApiClient: () => apiMock }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { TransactionsTable, type TxRow } from "../src/components/transactions-table";

const PORTFOLIOS = [
  { id: "p1", name: "Main", brokerage: null, accountHolder: null },
  { id: "p2", name: "DKB", brokerage: null, accountHolder: null },
];

const IN_SCOPE_ROW: TxRow = {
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
};

const OUT_OF_SCOPE_ROW: TxRow = {
  id: "t-other",
  portfolioId: "p2",
  portfolioName: "DKB",
  type: "sell",
  quantity: "4",
  price: "250",
  fees: "2.5",
  tax: null,
  fxRate: null,
  currency: "EUR",
  executedAt: "2026-03-10T00:00:00.000Z",
  source: "ibkr",
  instrumentId: "instr-msft",
  instrument: { symbol: "MSFT", name: "Microsoft" },
};

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

let pushSpy: ReturnType<typeof vi.spyOn>;
let replaceSpy: ReturnType<typeof vi.spyOn>;
let backSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  realReplace(null, "", "/en/transactions");
  pushSpy = vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
    realPush(...args);
    notify();
  });
  replaceSpy = vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    realReplace(...args);
    notify();
  });
  backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderTable(initialDetailTx: TxRow | null = null) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TransactionsTable
        rows={[IN_SCOPE_ROW]}
        portfolios={PORTFOLIOS}
        scopeCurrency="IDR"
        initialDetailTx={initialDetailTx}
      />
    </NextIntlClientProvider>,
  );
}

describe("TransactionsTable ?tx= param handling", () => {
  it("opens an out-of-scope transaction from ?tx= without pushing a back-to-close marker", () => {
    realReplace(null, "", "/en/transactions?scope=p:p1&tx=t-other");
    renderTable(OUT_OF_SCOPE_ROW);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain("MSFT");
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it("removes only ?tx= via shallow replaceState when closing a deep-linked sheet", () => {
    realReplace(null, "", "/en/transactions?scope=p:p1&tx=t-other");
    renderTable(OUT_OF_SCOPE_ROW);

    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    const params = new URLSearchParams(window.location.search);
    expect(params.get("tx")).toBeNull();
    expect(params.get("scope")).toBe("p:p1");
    expect(replaceSpy).toHaveBeenCalled();
    expect(backSpy).not.toHaveBeenCalled();
  });

  it("leaves a clean URL when ?tx= was the only query param", () => {
    realReplace(null, "", "/en/transactions?tx=t-other");
    renderTable(OUT_OF_SCOPE_ROW);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.location.search).toBe("");
    expect(backSpy).not.toHaveBeenCalled();
  });

  it("leaves the sheet closed for an unknown or foreign ?tx= id", () => {
    realReplace(null, "", "/en/transactions?tx=unknown-id");
    renderTable(null);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("pushes a back-to-close marker when opening a row without ?tx=", () => {
    realReplace(null, "", "/en/transactions");
    renderTable(null);

    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getAllByTestId("activity-row")[0]!);

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(pushSpy).toHaveBeenCalledWith(
      expect.objectContaining({ backToCloseMarkerId: expect.any(String) }),
      "",
    );
  });
});

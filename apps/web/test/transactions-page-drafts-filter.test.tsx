import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import messages from "../messages/en.json";

// Activity with `?status=draft` (#1531): no draft left drops the filter on the server, and a
// zero-row result with the filter set is never the first-run empty state.

const { list, redirect, getScopeSelection, loadHolderTransactions } = vi.hoisted(() => ({
  list: { draftCount: 0 },
  getScopeSelection: vi.fn(),
  loadHolderTransactions: vi.fn(),
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async (ns: string) => {
    const bag = (messages as unknown as Record<string, Record<string, string>>)[ns] ?? {};
    return (key: string) => bag[key] ?? key;
  },
}));
vi.mock("@/i18n/navigation", () => ({ redirect }));
vi.mock("@/lib/server-api/_shared", () => ({
  getScopeSelection,
  resolveEffectiveScope: () => getScopeSelection(),
  loadHolderTransactions,
  loadScopeAnomalies: async () => [],
}));
vi.mock("@/lib/server-api", () => ({
  loadImports: async () => ({ status: "ok", data: [] }),
  loadPortfoliosList: async () => ({
    status: "ok",
    portfolios: [{ id: "a", name: "A", baseCurrency: "EUR" }],
  }),
  loadNetworthTransactionsPaginated: async () => ({
    status: "ok",
    rows: [],
    total: 0,
    years: [],
    draftCount: list.draftCount,
  }),
  loadTransactionsPaginated: vi.fn(),
  loadMe: async () => ({ isAdmin: false, displayCurrency: "EUR" }),
}));

vi.mock("@/components/add-transaction-menu", () => ({ AddTransactionMenu: () => null }));
vi.mock("@/components/portfolio-form-dialog", () => ({ PortfolioFormDialog: () => null }));
vi.mock("@/components/transactions-table", () => ({
  TransactionsTable: () => <div data-testid="table" />,
}));
vi.mock("@/components/export-transactions-button", () => ({
  ExportTransactionsButton: () => null,
}));
vi.mock("@/components/export-documents-button", () => ({ ExportDocumentsButton: () => null }));
vi.mock("@/components/recent-imports-section", () => ({ RecentImportsSection: () => null }));
vi.mock("@/components/fx-missing-banner", () => ({ FxMissingBanner: () => null }));
vi.mock("@/components/page-header", () => ({ PageHeader: () => null }));

import TransactionsPage from "../src/app/[locale]/(app)/transactions/page";

const page = (searchParams: Record<string, string>) =>
  TransactionsPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve(searchParams),
  });

describe("/transactions?status=draft", () => {
  beforeEach(() => {
    list.draftCount = 0;
    redirect.mockClear();
    loadHolderTransactions.mockReset();
    getScopeSelection.mockResolvedValue({ kind: "all" });
  });

  it("drops status and page, keeping the other params, when no draft is left", async () => {
    await expect(page({ status: "draft", page: "2", type: "buy", scope: "p:a" })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(redirect).toHaveBeenCalledWith({
      href: { pathname: "/transactions", query: { type: "buy", scope: "p:a" } },
      locale: "en",
    });
  });

  it("shows the table, not the empty state, for zero rows while drafts remain", async () => {
    list.draftCount = 1;
    render(await page({ status: "draft" }));
    expect(screen.getByTestId("table")).toBeInTheDocument();
    expect(screen.queryByText(messages.Empty.noTransactionsTitle)).not.toBeInTheDocument();
    expect(redirect).not.toHaveBeenCalled();
  });

  // A holder scope has no `draftCount` from the API: the page counts it from the loaded rows.
  describe("under a holder scope", () => {
    const holderRows = (rows: { status: string; executedAt: string }[]) => {
      getScopeSelection.mockResolvedValue({ kind: "holder", holderId: "h1" });
      loadHolderTransactions.mockResolvedValue({
        status: "ok",
        rows,
        total: rows.length,
        years: [],
        monthCounts: {},
      });
    };

    it("keeps the filter while the loaded rows hold a draft", async () => {
      holderRows([{ status: "draft", executedAt: "2026-01-01T00:00:00Z" }]);
      render(await page({ status: "draft", scope: "h:h1" }));
      expect(screen.getByTestId("table")).toBeInTheDocument();
      expect(loadHolderTransactions).toHaveBeenCalledWith(
        "h1",
        expect.objectContaining({ status: "draft" }),
      );
      expect(redirect).not.toHaveBeenCalled();
    });

    it("drops the filter when the loaded rows hold no draft", async () => {
      holderRows([]);
      await expect(page({ status: "draft", scope: "h:h1" })).rejects.toThrow("NEXT_REDIRECT");
      expect(redirect).toHaveBeenCalledWith({
        href: { pathname: "/transactions", query: { scope: "h:h1" } },
        locale: "en",
      });
    });
  });

  it("still shows the first-run empty state without a filter", async () => {
    render(await page({}));
    expect(screen.getByText(messages.Empty.noTransactionsTitle)).toBeInTheDocument();
    expect(redirect).not.toHaveBeenCalled();
  });
});

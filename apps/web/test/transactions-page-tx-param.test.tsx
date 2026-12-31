import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import messages from "../messages/en.json";

const { getScopeSelection, loadTransactionsAcrossPortfolios, tablePropsSpy } = vi.hoisted(() => ({
  getScopeSelection: vi.fn(),
  loadTransactionsAcrossPortfolios: vi.fn(),
  tablePropsSpy: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async (ns: string) => {
    const bag = (messages as unknown as Record<string, Record<string, string>>)[ns] ?? {};
    return (key: string) => bag[key] ?? key;
  },
}));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/server-api/_shared", () => ({
  getScopeSelection,
  resolveEffectiveScope: () => getScopeSelection(),
  loadHolderTransactions: vi.fn(),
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
    rows: [
      {
        id: "t1",
        portfolioId: "a",
        portfolioName: "A",
        type: "buy",
        quantity: "1",
        price: "10",
        fees: "0",
        tax: null,
        fxRate: null,
        currency: "EUR",
        executedAt: "2026-01-01T00:00:00Z",
        source: "manual",
        instrumentId: null,
        instrument: null,
      },
    ],
    total: 1,
    years: ["2026"],
    draftCount: 0,
  }),
  loadTransactionsPaginated: vi.fn(),
  loadTransactionsAcrossPortfolios,
  loadMe: async () => ({ isAdmin: false, displayCurrency: "EUR" }),
}));

vi.mock("@/components/add-transaction-menu", () => ({ AddTransactionMenu: () => null }));
vi.mock("@/components/portfolio-form-dialog", () => ({ PortfolioFormDialog: () => null }));
vi.mock("@/components/transactions-table", () => ({
  TransactionsTable: (props: { initialDetailTx?: unknown }) => {
    tablePropsSpy(props);
    return <div data-testid="table" />;
  },
}));
vi.mock("@/components/export-transactions-button", () => ({
  ExportTransactionsButton: () => null,
}));
vi.mock("@/components/export-documents-button", () => ({ ExportDocumentsButton: () => null }));
vi.mock("@/components/recent-imports-section", () => ({ RecentImportsSection: () => null }));
vi.mock("@/components/fx-missing-banner", () => ({ FxMissingBanner: () => null }));
vi.mock("@/components/page-header", () => ({ PageHeader: () => null }));

import TransactionsPage from "../src/app/[locale]/(app)/transactions/page";

const page = (searchParams: Record<string, string | string[]>) =>
  TransactionsPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve(searchParams),
  });

describe("/transactions?tx= page param handling", () => {
  beforeEach(() => {
    getScopeSelection.mockResolvedValue({ kind: "all" });
    loadTransactionsAcrossPortfolios.mockReset();
    loadTransactionsAcrossPortfolios.mockResolvedValue([]);
    tablePropsSpy.mockClear();
  });

  it("handles repeated ?tx= params without throwing and uses the first value", async () => {
    render(await page({ tx: ["a", "b"] }));
    expect(screen.getByTestId("table")).toBeInTheDocument();
    expect(loadTransactionsAcrossPortfolios).toHaveBeenCalledWith("a");
    expect(tablePropsSpy).toHaveBeenCalledWith(expect.objectContaining({ initialDetailTx: null }));
  });

  it("leaves initialDetailTx null for an unknown ?tx= id", async () => {
    render(await page({ tx: "nope" }));
    expect(screen.getByTestId("table")).toBeInTheDocument();
    expect(loadTransactionsAcrossPortfolios).toHaveBeenCalledWith("nope");
    expect(tablePropsSpy).toHaveBeenCalledWith(expect.objectContaining({ initialDetailTx: null }));
  });

  it("skips lookup when ?tx= is whitespace-only", async () => {
    render(await page({ tx: "   " }));
    expect(screen.getByTestId("table")).toBeInTheDocument();
    expect(loadTransactionsAcrossPortfolios).not.toHaveBeenCalled();
    expect(tablePropsSpy).toHaveBeenCalledWith(expect.objectContaining({ initialDetailTx: null }));
  });
});

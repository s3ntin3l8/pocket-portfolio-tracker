import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

/**
 * Heading-order guard for every non-compact page-level EmptyState call site (#1518).
 * EmptyState defaults to <h3>, which skips <h2> when placed directly under a page's <h1>.
 */

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async (ns: string) => {
    const { createTranslator } = await import("next-intl");
    return createTranslator({ locale: "en", messages, namespace: ns as "Empty" });
  },
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

const searchParamsStore = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/en/accounts",
  useSearchParams: () => searchParamsStore,
  redirect: vi.fn(),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  redirect: vi.fn(),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/en",
}));

vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    listDocuments: vi.fn(async () => []),
    uploadDocument: vi.fn(),
    getDocumentUrl: vi.fn(),
    deleteDocument: vi.fn(),
  }),
}));

const portfoliosState = vi.hoisted(() => ({
  list: [] as Array<{
    id: string;
    name: string;
    baseCurrency: string;
    country: string | null;
    accountHolderId: string | null;
  }>,
}));

vi.mock("@/lib/server-api", () => ({
  getSelectedPortfolioId: async () => null,
  loadImports: async () => ({ status: "ok", data: [] }),
  loadPortfoliosList: async () => ({ status: "ok", portfolios: portfoliosState.list }),
  loadPortfolioList: async () => portfoliosState.list,
  loadNetworthTransactionsPaginated: async () => ({
    status: "ok",
    rows: [],
    total: 0,
    summary: null,
    years: [],
  }),
  loadTransactionsPaginated: async () => ({ status: "ok", rows: [], total: 0 }),
  loadAnomalies: async () => [],
  loadNetworthAnomalies: async () => [],
  loadMe: async () => ({ isAdmin: false, displayCurrency: "EUR" }),
  loadPreferences: async () => ({ costBasisMode: "purchase_price", taxRegime: "DE" }),
  loadNetworthTaxResult: async () => ({ status: "ok", holders: [] }),
  loadTaxYearDetail: async () => ({ details: new Map(), failed: new Map() }),
  loadTaxYearSummaries: async () => new Map(),
  loadTaxYearLedgers: async () => new Map(),
  loadTrades: async () => ({
    status: "ok",
    data: {
      displayCurrency: "EUR",
      method: "average",
      trades: [],
      totalRealized: "0",
      totalDividends: "0",
      totalReturn: "0",
      winRate: 0,
      realizedByYear: [],
      dividendsByYear: [],
      bonusesByYear: [],
    },
  }),
}));

vi.mock("@/lib/server-api/_shared", () => ({
  listPortfoliosCached: async () => portfoliosState.list,
  getScopeSelection: async () => ({ kind: "all" as const }),
  resolveEffectiveScope: async () => ({ kind: "all" as const }),
  loadScopeAnomalies: async () => [],
}));

vi.mock("@/components/income/income-data", () => ({
  incomeStatsOnce: async () => ({
    status: "ok",
    data: {
      events: [],
      yields: [],
      upcoming: [],
      interest: null,
      byYear: [],
    },
  }),
}));

vi.mock("@/components/instrument/instrument-data", () => ({
  instrumentOnce: async () => ({ status: "not_found" }),
  meOnce: async () => ({ isAdmin: false }),
  startInstrumentLoads: vi.fn(),
}));

// Keep page-level headings (h1) intact while stubbing heavy client children.
vi.mock("@/components/page-header", () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("@/components/reports/frame/report-frame", () => ({
  ReportFrame: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));
vi.mock("@/components/add-transaction-menu", () => ({ AddTransactionMenu: () => null }));
vi.mock("@/components/portfolio-form-dialog", () => ({ PortfolioFormDialog: () => null }));
vi.mock("@/components/transactions-table", () => ({ TransactionsTable: () => null }));
vi.mock("@/components/export-csv-button", () => ({ ExportCsvButton: () => null }));
vi.mock("@/components/export-transactions-button", () => ({
  ExportTransactionsButton: () => null,
}));
vi.mock("@/components/export-documents-button", () => ({ ExportDocumentsButton: () => null }));
vi.mock("@/components/recent-imports-section", () => ({ RecentImportsSection: () => null }));
vi.mock("@/components/fx-missing-banner", () => ({ FxMissingBanner: () => null }));
vi.mock("@/components/tax/tax-page-commands", () => ({ TaxPageCommands: () => null }));
vi.mock("@/components/tax/regime-indicator", () => ({ RegimeIndicator: () => null }));
vi.mock("@/components/trade-method-toggle", () => ({ TradeMethodToggle: () => null }));
vi.mock("@/components/trades-page-commands", () => ({ TradesPageCommands: () => null }));
vi.mock("@/components/accounts/accounts-dialogs", () => ({
  AddPersonDialog: () => null,
  AddDepotDialog: () => null,
  AssignDepotDialog: () => null,
  AssignOwnerDialog: () => null,
}));
vi.mock("@/components/accounts/portfolio-sync-watcher", () => ({
  PortfolioSyncWatcher: () => null,
}));
vi.mock("@/components/reports/documents/document-overlays", () => ({
  DocumentDetailOverlay: () => null,
  DeleteDocumentOverlay: () => null,
  UploadDocumentOverlay: () => null,
  DocumentsUploadAction: () => null,
}));
vi.mock("@/components/ui/save-toast", () => ({
  useSaveToast: () => ({ done: vi.fn(), saved: vi.fn(), failed: vi.fn() }),
}));
vi.mock("@/components/back-button", () => ({
  BackLink: ({ href }: { href: string }) => <a href={href}>Back</a>,
}));

import TransactionsPage from "../src/app/[locale]/(app)/transactions/page";
import TaxPage from "../src/app/[locale]/(app)/tax/page";
import IncomePage from "../src/app/[locale]/(app)/income/page";
import TradesPage from "../src/app/[locale]/(app)/trades/page";
import InstrumentPage from "../src/app/[locale]/(app)/instruments/[id]/page";
import { AccountsPageView } from "../src/components/accounts/accounts-page-view";
import { DocumentsReport } from "../src/components/reports/documents/documents-report";

function assertHeadingOrder(container: HTMLElement, emptyTitle: string) {
  const headings = Array.from(container.querySelectorAll("h1, h2, h3, h4, h5, h6"));
  const levels = headings.map((h) => Number(h.tagName.slice(1)));
  expect(levels[0]).toBe(1);
  for (let i = 1; i < levels.length; i++) {
    expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);
  }
  expect(screen.getByRole("heading", { level: 2, name: emptyTitle })).toBeInTheDocument();
}

describe("empty state heading order under page h1", () => {
  it("Activity (/transactions) with no portfolios renders h2 under h1", async () => {
    portfoliosState.list = [];
    const ui = await TransactionsPage({ params: Promise.resolve({ locale: "en" }) });
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {ui}
      </NextIntlClientProvider>,
    );
    assertHeadingOrder(container, messages.Empty.noPortfolioTitle);
  });

  it("Activity (/transactions) with no transactions renders h2 under h1", async () => {
    portfoliosState.list = [
      { id: "p1", name: "Depot", baseCurrency: "EUR", country: "DE", accountHolderId: null },
    ];
    const ui = await TransactionsPage({ params: Promise.resolve({ locale: "en" }) });
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {ui}
      </NextIntlClientProvider>,
    );
    assertHeadingOrder(container, messages.Empty.noTransactionsTitle);
  });

  it("Tax (/tax) empty state renders h2 under h1", async () => {
    const ui = await TaxPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {ui}
      </NextIntlClientProvider>,
    );
    assertHeadingOrder(container, messages.Tax.empty.title);
  });

  it("Income (/income) empty state renders h2 under h1", async () => {
    const ui = await IncomePage({ params: Promise.resolve({ locale: "en" }) });
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {ui}
      </NextIntlClientProvider>,
    );
    assertHeadingOrder(container, messages.Income.emptyTitle);
  });

  it("Trades (/trades) empty state renders h2 under h1", async () => {
    const ui = await TradesPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {ui}
      </NextIntlClientProvider>,
    );
    assertHeadingOrder(container, messages.Trades.emptyTitle);
  });

  it("Accounts (/accounts) empty state renders h2 under h1", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AccountsPageView
          model={{
            people: [],
            unassigned: [],
            householdTotal: null,
            attention: [],
            updates: {
              connected: 0,
              expired: 0,
              awaiting: 0,
              importOnly: 0,
              manualOnly: 0,
              mixed: 0,
              notConnected: 0,
            },
          }}
          holders={[]}
          currency="EUR"
          fxMissingCurrencies={[]}
          origin={null}
        />
      </NextIntlClientProvider>,
    );
    assertHeadingOrder(container, messages.Accounts.emptyTitle);
  });

  it("Documents (/reports/documents) empty state renders h2 under h1", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <div>
          <h1>{messages.TaxReports.title}</h1>
          <DocumentsReport
            initialDocuments={[]}
            scopeDepots={[]}
            depots={[]}
            withCodes={false}
            scopedPortfolioIds={[]}
            currentYear={2026}
          />
        </div>
      </NextIntlClientProvider>,
    );
    assertHeadingOrder(container, messages.TaxReports.emptyTitle);
  });

  it("Instrument (/instruments/[id]) not-found empty state renders h2 under h1", async () => {
    const ui = await InstrumentPage({
      params: Promise.resolve({ locale: "en", id: "missing" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {ui}
      </NextIntlClientProvider>,
    );
    assertHeadingOrder(container, messages.Instrument.notFound);
  });
});

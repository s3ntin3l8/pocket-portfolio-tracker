import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import type { ImportDetail } from "@portfolio/api-client";
import type { ImportResult, ImportsResult } from "../src/lib/server-api";

const { redirect, loadImport, loadImports, loadPortfolioList } = vi.hoisted(() => ({
  redirect: vi.fn(),
  loadImport: vi.fn(),
  loadImports: vi.fn(),
  loadPortfolioList: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async (ns: string) => {
    const bag = (messages as unknown as Record<string, Record<string, string>>)[ns] ?? {};
    return (key: string, values?: Record<string, string | number>) => {
      const raw = bag[key] ?? key;
      return values ? raw.replace(/\{(\w+)\}/g, (_m, k: string) => String(values[k] ?? "")) : raw;
    };
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/i18n/navigation", () => ({
  redirect,
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/lib/server-api", () => ({
  loadImport,
  loadImports,
  loadPortfolioList,
}));
vi.mock("@/components/api-health-probe", () => ({ ApiHealthProbe: () => null }));
vi.mock("@/components/draft-review-client", () => ({
  DraftReviewClient: ({ importId }: { importId: string }) => (
    <div data-testid="draft-review" data-import-id={importId} />
  ),
}));
vi.mock("@/components/page-header", () => ({
  PageHeader: ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <header>
      <h1>{title}</h1>
      {subtitle ? <p>{subtitle}</p> : null}
    </header>
  ),
}));

import ImportReviewPage from "../src/app/[locale]/(app)/transactions/import/[importId]/page";
import ImportBatchReviewPage from "../src/app/[locale]/(app)/transactions/import/batch/[batchId]/page";

function renderPage(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const reviewPage = (importId = "imp1") =>
  ImportReviewPage({
    params: Promise.resolve({ locale: "en", importId }),
    searchParams: Promise.resolve({}),
  });

const batchPage = (batchId = "batch1") =>
  ImportBatchReviewPage({ params: Promise.resolve({ locale: "en", batchId }) });

const draftImport: ImportDetail = {
  id: "imp1",
  status: "draft",
  portfolioId: null,
  parser: "csv",
  hasDraft: true,
  drafts: [],
  contracts: [],
  errors: [],
};

describe("import review page — failed load", () => {
  beforeEach(() => {
    redirect.mockClear();
    loadPortfolioList.mockResolvedValue([]);
  });

  it("stays on the review URL and shows the retry state when the load fails", async () => {
    loadImport.mockResolvedValue({ status: "unavailable" } satisfies ImportResult);
    const ui = await reviewPage();
    renderPage(ui);
    expect(redirect).not.toHaveBeenCalled();
    expect(screen.getByText(messages.ImportHistory.reviewTitle)).toBeInTheDocument();
    expect(screen.getByText(messages.DataState.unavailableTitle)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: messages.DataState.retry })).toBeInTheDocument();
    expect(screen.queryByTestId("draft-review")).not.toBeInTheDocument();
  });

  it("shows the rate-limited countdown instead of redirecting", async () => {
    loadImport.mockResolvedValue({
      status: "rate_limited",
      retryAfter: 16,
    } satisfies ImportResult);
    const ui = await reviewPage();
    renderPage(ui);
    expect(redirect).not.toHaveBeenCalled();
    expect(screen.getByText(messages.DataState.rateLimitedTitle)).toBeInTheDocument();
  });

  it("redirects to Activity on a 404", async () => {
    loadImport.mockResolvedValue({ status: "not_found" } satisfies ImportResult);
    const ui = await reviewPage();
    expect(ui).toBeNull();
    expect(redirect).toHaveBeenCalledWith({ href: "/transactions", locale: "en" });
  });

  it("redirects to Activity for a successfully loaded non-draft import", async () => {
    loadImport.mockResolvedValue({
      status: "ok",
      data: { ...draftImport, status: "confirmed" },
    } satisfies ImportResult);
    const ui = await reviewPage();
    expect(ui).toBeNull();
    expect(redirect).toHaveBeenCalledWith({ href: "/transactions", locale: "en" });
  });

  it("renders the review for a loaded draft", async () => {
    loadImport.mockResolvedValue({
      status: "ok",
      data: draftImport,
    } satisfies ImportResult);
    const ui = await reviewPage();
    renderPage(ui);
    expect(redirect).not.toHaveBeenCalled();
    expect(screen.getByTestId("draft-review")).toHaveAttribute("data-import-id", "imp1");
  });
});

describe("import batch review page — failed load", () => {
  beforeEach(() => {
    loadPortfolioList.mockResolvedValue([]);
    loadImport.mockReset();
    loadImports.mockReset();
  });

  it("renders a DataState instead of batchEmpty when the list fails", async () => {
    loadImports.mockResolvedValue({ status: "unavailable" } satisfies ImportsResult);
    const ui = await batchPage();
    renderPage(ui);
    expect(screen.getByText(messages.ImportHistory.batchTitle)).toBeInTheDocument();
    expect(screen.getByText(messages.DataState.unavailableTitle)).toBeInTheDocument();
    expect(screen.queryByText(messages.ImportHistory.batchEmpty)).not.toBeInTheDocument();
  });

  it("renders the section heading with a DataState when one detail load fails", async () => {
    loadImports.mockResolvedValue({
      status: "ok",
      data: [
        {
          id: "imp1",
          portfolioId: null,
          status: "draft",
          parser: "csv",
          confidence: null,
          count: 0,
          batchId: "batch1",
          createdAt: "2026-01-01T00:00:00.000Z",
          originalFilename: "orders.csv",
          document: null,
        },
      ],
    } satisfies ImportsResult);
    loadImport.mockResolvedValue({ status: "unavailable" } satisfies ImportResult);
    const ui = await batchPage();
    renderPage(ui);
    expect(screen.getByRole("heading", { name: "orders.csv" })).toBeInTheDocument();
    expect(screen.getByText(messages.DataState.unavailableTitle)).toBeInTheDocument();
    expect(screen.queryByText(messages.ImportHistory.batchEmpty)).not.toBeInTheDocument();
    expect(screen.queryByTestId("draft-review")).not.toBeInTheDocument();
  });

  it("shows batchEmpty only when the loaded list has no reviewable draft", async () => {
    loadImports.mockResolvedValue({ status: "ok", data: [] } satisfies ImportsResult);
    const ui = await batchPage();
    renderPage(ui);
    expect(screen.getByText(messages.ImportHistory.batchEmpty)).toBeInTheDocument();
  });
});

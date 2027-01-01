import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

const loadDocuments = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-api", () => ({
  loadDocuments: (...args: unknown[]) => loadDocuments(...args),
  resolveInboxScope: async () => ({ portfolios: [], portfolioIds: null }),
}));
vi.mock("@/lib/server-api/_shared", () => ({
  listPortfoliosCached: async () => [],
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async () => (key: string) => key,
}));
// The frame is tested on its own (report-frame.test.tsx); here only the skeleton matters.
vi.mock("@/components/reports/frame/report-frame", () => ({
  ReportFrame: ({ title, children }: { title: string; children?: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

import Loading from "../src/app/[locale]/(app)/reports/documents/loading";
import TaxReportsPage from "../src/app/[locale]/(app)/reports/documents/page";

describe("reports/documents loading skeleton", () => {
  it("renders the frame's title and an aria-hidden placeholder with skeleton blocks", async () => {
    render(await Loading());
    expect(screen.getByRole("heading", { name: "title" })).toBeInTheDocument();
    const root = screen.getByTestId("reports-documents-loading");

    expect(root).toHaveAttribute("aria-hidden", "true");
    // Each Skeleton renders one aria-hidden shimmer overlay; count those, not styling classes.
    expect(root.querySelectorAll("[aria-hidden]").length).toBeGreaterThan(5);
  });
});

describe("reports/documents page", () => {
  it("renders the frame with the failure state instead of the empty inbox", async () => {
    loadDocuments.mockResolvedValue({ status: "rate_limited", retryAfter: 7 });
    const page = await TaxReportsPage({ params: Promise.resolve({ locale: "en" }) });
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {page}
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "title" })).toBeInTheDocument();
    expect(screen.getByText(messages.DataState.rateLimitedTitle)).toBeInTheDocument();
    expect(
      screen.getByText("The server asked us to slow down. You can retry in 7 seconds."),
    ).toBeInTheDocument();
    expect(screen.queryByText(messages.TaxReports.emptyTitle)).not.toBeInTheDocument();
  });
});

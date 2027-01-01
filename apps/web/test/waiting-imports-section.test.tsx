import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { forwardRef } from "react";
import type { ImportRecord } from "@portfolio/api-client";
import messages from "../messages/en.json";
import type { ScopeSelection } from "../src/lib/portfolio-selection";

const discardImportMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    discardImport: discardImportMock,
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: forwardRef<HTMLAnchorElement, React.ComponentPropsWithoutRef<"a">>(function Link(
    { children, ...props },
    ref,
  ) {
    return (
      <a ref={ref} {...props}>
        {children}
      </a>
    );
  }),
  useRouter: () => ({ refresh: refreshMock }),
}));

import {
  WaitingImportsSection,
  filterWaitingImports,
  type WaitingPortfolio,
} from "../src/components/waiting-imports-section";

function record(over: Partial<ImportRecord>): ImportRecord {
  return {
    id: "imp-1",
    portfolioId: null,
    parser: "ai",
    status: "draft",
    confidence: null,
    count: 1,
    batchId: null,
    createdAt: "2026-06-10T10:00:00.000Z",
    document: null,
    originalFilename: null,
    ...over,
  };
}

const PORTFOLIOS: WaitingPortfolio[] = [
  {
    id: "p1",
    name: "Trade Republic",
    brokerage: "Trade Republic",
    accountHolder: "Alex",
    accountHolderId: "h1",
    country: "DE",
  },
  {
    id: "p2",
    name: "IBKR",
    brokerage: "Interactive Brokers",
    accountHolder: "Sam",
    accountHolderId: "h2",
    country: "US",
  },
];

function renderSection(
  items: ImportRecord[],
  scope: ScopeSelection = { kind: "all" },
  portfolios: WaitingPortfolio[] = PORTFOLIOS,
) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <WaitingImportsSection items={items} scope={scope} portfolios={portfolios} />
    </NextIntlClientProvider>,
  );
}

describe("WaitingImportsSection", () => {
  beforeEach(() => {
    discardImportMock.mockReset();
    refreshMock.mockReset();
  });

  it("renders one row for an ai draft import with Assistant pill and Review link, ignoring confirmed imports", () => {
    renderSection([
      record({ id: "ai-draft", parser: "ai", status: "draft", count: 2 }),
      record({ id: "done-imp", parser: "csv", status: "confirmed", originalFilename: "done.csv" }),
    ]);

    expect(screen.getByRole("heading", { name: "Waiting for review" })).toBeInTheDocument();
    expect(screen.getByText("Assistant")).toBeInTheDocument();
    expect(screen.getByText("Draft from the assistant")).toBeInTheDocument();
    expect(screen.getByText("2 drafts")).toBeInTheDocument();
    expect(screen.getByText("Depot chosen in review")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review" })).toHaveAttribute(
      "href",
      "/transactions/import/ai-draft",
    );
    expect(screen.queryByText("done.csv")).not.toBeInTheDocument();
  });

  it("renders nothing when there are no draft imports", () => {
    const { container } = renderSection([record({ status: "confirmed" })]);
    expect(container).toBeEmptyDOMElement();
  });

  it("excludes broker-sync drafts (pytr and ibkr)", () => {
    const { container } = renderSection([
      record({ id: "sync-1", parser: "pytr", status: "draft" }),
      record({ id: "sync-2", parser: "ibkr", status: "draft" }),
    ]);
    expect(container).toBeEmptyDOMElement();
  });

  it("excludes empty draft imports with count 0", () => {
    const { container } = renderSection([
      record({ id: "empty-parse", parser: "csv", status: "draft", count: 0 }),
    ]);
    expect(container).toBeEmptyDOMElement();
  });

  it("filters by scope: keeps depot-less imports under portfolio/holder scope and drops other depots", () => {
    const items = [
      record({ id: "no-depot", portfolioId: null, createdAt: "2026-06-10T12:00:00.000Z" }),
      record({
        id: "p1-imp",
        portfolioId: "p1",
        parser: "csv",
        originalFilename: "p1.csv",
        createdAt: "2026-06-10T11:00:00.000Z",
      }),
      record({
        id: "p2-imp",
        portfolioId: "p2",
        parser: "csv",
        originalFilename: "p2.csv",
        createdAt: "2026-06-10T10:00:00.000Z",
      }),
    ];

    expect(
      filterWaitingImports(items, { kind: "portfolio", portfolioId: "p1" }, PORTFOLIOS).map(
        (i) => i.id,
      ),
    ).toEqual(["no-depot", "p1-imp"]);

    expect(
      filterWaitingImports(items, { kind: "holder", holderId: "h2" }, PORTFOLIOS).map((i) => i.id),
    ).toEqual(["no-depot", "p2-imp"]);

    renderSection(items, { kind: "portfolio", portfolioId: "p1" });
    expect(screen.getByText("Draft from the assistant")).toBeInTheDocument();
    expect(screen.getByText("p1.csv")).toBeInTheDocument();
    expect(screen.queryByText("p2.csv")).not.toBeInTheDocument();
  });

  it("shows 3 rows initially and toggles all rows when more than 3 exist", () => {
    const items = [1, 2, 3, 4].map((n) =>
      record({
        id: `imp-${n}`,
        parser: "csv",
        originalFilename: `file-${n}.csv`,
        createdAt: `2026-06-1${n}T10:00:00.000Z`,
      }),
    );

    const { container } = renderSection(items);

    // Newest first: 4, 3, 2 shown; 1 hidden behind toggle.
    expect(screen.getByText("file-4.csv")).toBeInTheDocument();
    expect(screen.getByText("file-2.csv")).toBeInTheDocument();
    expect(screen.queryByText("file-1.csv")).not.toBeInTheDocument();
    const collapsible = container.querySelector(".collapsible")!;
    expect(collapsible).toHaveAttribute("hidden");
    expect(collapsible).toHaveAttribute("data-open", "false");

    const toggle = screen.getByRole("button", { name: "Show all 4" });
    fireEvent.click(toggle);

    expect(collapsible).not.toHaveAttribute("hidden");
    expect(collapsible).toHaveAttribute("data-open", "true");
    expect(screen.getByText("file-1.csv")).toBeInTheDocument();
    const fewer = screen.getByRole("button", { name: "Show fewer" });
    expect(fewer).toHaveAttribute("aria-expanded", "true");

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(fewer);
      expect(fewer).toHaveAttribute("aria-expanded", "false");
      expect(collapsible).toHaveAttribute("hidden");
      expect(collapsible).toHaveAttribute("data-open", "false");
      expect(screen.queryByText("file-1.csv")).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });

  it("uses two-step confirm before discarding an import", async () => {
    discardImportMock.mockResolvedValue({});
    renderSection([record({ id: "ai-draft" })]);

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(discardImportMock).not.toHaveBeenCalled();

    // Confirm step shows Cancel and destructive Discard.
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));

    await waitFor(() => expect(discardImportMock).toHaveBeenCalledWith("ai-draft"));
    expect(refreshMock).toHaveBeenCalled();
  });
});

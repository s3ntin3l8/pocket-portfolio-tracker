import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { InboxDocument } from "@portfolio/api-client";
import messages from "../messages/en.json";

// A search-params store that follows the real history, as Next's patched history does.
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

const refresh = vi.fn();
const listDocuments = vi.fn(
  async (_category?: string, _portfolioId?: string): Promise<InboxDocument[]> => [],
);
const uploadDocument = vi.fn(async (..._args: unknown[]) => ({ id: "new", duplicate: false }));
const getDocumentUrl = vi.fn(async () => ({ url: "https://x/doc.pdf" }));
const deleteDocument = vi.fn(async (_id: string) => undefined);
const toastDone = vi.fn();
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ listDocuments, uploadDocument, getDocumentUrl, deleteDocument }),
}));
vi.mock("@/components/ui/save-toast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/components/ui/save-toast")>()),
  useSaveToast: () => ({ done: toastDone, saved: vi.fn(), failed: vi.fn() }),
  showSaveToast: vi.fn(),
}));

import { DocumentsReport } from "../src/components/reports/documents/documents-report";
import type { DocumentsDepot } from "../src/components/reports/documents/depots";

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

beforeEach(() => {
  realReplace(null, "", "/en/reports/documents");
  vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
    realPush(...args);
    notify();
  });
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    realReplace(...args);
    notify();
  });
  window.addEventListener("popstate", notify);
  for (const f of [
    refresh,
    listDocuments,
    uploadDocument,
    getDocumentUrl,
    deleteDocument,
    toastDone,
  ])
    f.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  window.removeEventListener("popstate", notify);
});

const depot = (id: string, name: string): DocumentsDepot => ({
  id,
  name,
  accountHolderId: "h1",
  accountHolder: "Sample Investor",
  country: "DE",
});
const A = depot("a", "Broker A");
const B = depot("b", "Bank B");

function doc(p: Partial<InboxDocument>): InboxDocument {
  return {
    id: "x",
    category: "tax_report",
    taxYear: 2025,
    source: "upload",
    originalFilename: "report.pdf",
    mimeType: "application/pdf",
    sizeBytes: 2048,
    portfolioId: "a",
    portfolioLabel: "Broker A",
    storedAt: "2026-02-10T10:00:00Z",
    ...p,
  };
}

const DOCS = [
  doc({ id: "a24", taxYear: 2024, originalFilename: "Steuerbericht_2024.pdf", source: "pytr" }),
  doc({ id: "a25", taxYear: 2025, originalFilename: "Steuerbericht_2025.pdf", source: "pytr" }),
  doc({
    id: "b24",
    taxYear: 2024,
    portfolioId: "b",
    portfolioLabel: "Bank B",
    originalFilename: "bank_2024.pdf",
  }),
];

function renderReport(props: Partial<React.ComponentProps<typeof DocumentsReport>> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DocumentsReport
        initialDocuments={DOCS}
        scopeDepots={[A, B]}
        depots={[A, B]}
        scopedPortfolioIds={null}
        currentYear={2026}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

describe("DocumentsReport", () => {
  it("draws the strip from the documents and the coverage of the last completed year", () => {
    renderReport();
    const strip = screen.getByRole("region", { name: "Documents at a glance" });
    expect(within(strip).getByText("3")).toBeInTheDocument();
    expect(within(strip).getByText("1 of 2")).toBeInTheDocument();
    expect(within(strip).getByText("2025 coverage")).toBeInTheDocument();
  });

  it("grids depots by tax year: a report, a missing upload, nothing missing before it", () => {
    renderReport();
    const grid = screen.getByTestId("coverage-grid");
    expect(
      within(grid).getByRole("link", { name: /^Broker A 2024: open the report/ }),
    ).toHaveAttribute("href", "/en/reports/documents?doc=a24");
    expect(
      within(grid).getByRole("link", { name: "Upload the Bank B report for 2025" }),
    ).toHaveAttribute("href", "/en/reports/documents?upload=b%7E2025");
    expect(
      within(grid)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toContain("2024");
  });

  it("drops the grid for a one-depot scope", () => {
    renderReport({ scopeDepots: [A], initialDocuments: DOCS.filter((d) => d.portfolioId === "a") });
    expect(screen.queryByTestId("coverage-grid")).not.toBeInTheDocument();
    expect(screen.getByTestId("documents-ledger")).toBeInTheDocument();
  });

  it("lists what is missing for the last completed year with an upload link", () => {
    renderReport();
    const list = screen.getByTestId("missing-list");
    expect(within(list).getByRole("link")).toHaveAttribute(
      "href",
      "/en/reports/documents?upload=b%7E2025",
    );
  });

  it("opens a document's details from the list and downloads it", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    renderReport();
    const ledger = screen.getByTestId("documents-ledger");
    fireEvent.click(within(ledger).getAllByRole("link", { name: "Steuerbericht_2025.pdf" })[0]!);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Trade Republic sync")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Download" }));
    await waitFor(() => expect(getDocumentUrl).toHaveBeenCalledWith("a25"));
    expect(open).toHaveBeenCalledWith("https://x/doc.pdf", "_blank", "noopener,noreferrer");
  });

  it("filters the list by year through the URL", () => {
    renderReport();
    fireEvent.change(screen.getByRole("combobox", { name: "Year" }), { target: { value: "2025" } });
    expect(window.location.search).toBe("?dyear=2025");
    const ledger = screen.getByTestId("documents-ledger");
    expect(within(ledger).queryAllByText("bank_2024.pdf")).toHaveLength(0);
  });

  it("searches the list", () => {
    renderReport();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search documents" }), {
      target: { value: "nothing-like-this" },
    });
    expect(screen.getByText("No document matches these filters.")).toBeInTheDocument();
  });

  it("deletes after the confirm sheet, not on the first click", async () => {
    renderReport();
    const ledger = screen.getByTestId("documents-ledger");
    fireEvent.click(within(ledger).getAllByRole("link", { name: "Delete bank_2024.pdf" })[0]!);
    expect(deleteDocument).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog", { name: "Delete this document?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deleteDocument).toHaveBeenCalledWith("b24"));
    await waitFor(() => expect(toastDone).toHaveBeenCalledWith("Document deleted"));
    expect(within(ledger).queryAllByText("bank_2024.pdf")).toHaveLength(0);
  });

  it("uploads into the preset depot and year from a missing cell, then refreshes the scope", async () => {
    listDocuments.mockResolvedValueOnce([]);
    renderReport({ scopedPortfolioIds: ["a", "b"] });
    fireEvent.click(screen.getByRole("link", { name: "Upload the Bank B report for 2025" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    expect(within(dialog).getByRole("combobox", { name: "Portfolio" })).toHaveValue("b");
    expect(within(dialog).getByRole("combobox", { name: "Tax year" })).toHaveValue("2025");
    const upload = within(dialog).getByRole("button", { name: "Upload" });
    expect(upload).toBeDisabled();
    const file = new File([new Uint8Array([1])], "bank_2025.pdf", { type: "application/pdf" });
    fireEvent.change(within(dialog).getByLabelText("Choose a PDF"), { target: { files: [file] } });
    expect(within(dialog).getByText("Chosen: bank_2025.pdf")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(upload);
    });
    expect(uploadDocument).toHaveBeenCalledWith(file, {
      category: "tax_report",
      portfolioId: "b",
      taxYear: 2025,
    });
    expect(toastDone).toHaveBeenCalledWith("Document uploaded");
    // A holder scope asks per depot instead of downloading the whole inbox (#1155).
    expect(listDocuments).toHaveBeenCalledWith("tax_report", "a");
    expect(listDocuments).toHaveBeenCalledWith("tax_report", "b");
    expect(refresh).toHaveBeenCalled();
  });

  it("says so when the PDF is already in Pocket instead of reporting an upload", async () => {
    uploadDocument.mockResolvedValueOnce({ id: "b24", duplicate: true });
    renderReport();
    fireEvent.click(screen.getByRole("link", { name: "Upload the Bank B report for 2025" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    const file = new File([new Uint8Array([1])], "bank_2024.pdf", { type: "application/pdf" });
    fireEvent.change(within(dialog).getByLabelText("Choose a PDF"), { target: { files: [file] } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    });
    expect(toastDone).toHaveBeenCalledWith(
      "This PDF is already in Pocket, filed under Bank B · 2024. Nothing was changed.",
    );
    expect(toastDone).not.toHaveBeenCalledWith("Document uploaded");
  });

  it("starts the upload sheet empty again after it closed", async () => {
    renderReport();
    const open = () =>
      fireEvent.click(screen.getByRole("link", { name: "Upload the Bank B report for 2025" }));
    open();
    let dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    const file = new File([new Uint8Array([1])], "a.pdf", { type: "application/pdf" });
    fireEvent.change(within(dialog).getByLabelText("Choose a PDF"), { target: { files: [file] } });
    expect(within(dialog).getByText("Chosen: a.pdf")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    open();
    dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    expect(within(dialog).queryByText("Chosen: a.pdf")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Upload" })).toBeDisabled();
  });

  it("drops a preset depot outside the scope instead of filing under another one", async () => {
    realReplace(null, "", "/en/reports/documents?upload=elsewhere~2025");
    renderReport();
    const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    expect(within(dialog).getByRole("combobox", { name: "Portfolio" })).toHaveValue("");
    const file = new File([new Uint8Array([1])], "a.pdf", { type: "application/pdf" });
    fireEvent.change(within(dialog).getByLabelText("Choose a PDF"), { target: { files: [file] } });
    expect(within(dialog).getByRole("button", { name: "Upload" })).toBeDisabled();
  });

  it("refuses a file that is not a PDF before it reaches the API", async () => {
    realReplace(null, "", "/en/reports/documents?upload=1");
    renderReport();
    const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    const file = new File([new Uint8Array([1])], "photo.png", { type: "image/png" });
    fireEvent.change(within(dialog).getByLabelText("Choose a PDF"), { target: { files: [file] } });
    expect(within(dialog).getByRole("alert")).toHaveTextContent("This file is not a PDF.");
    expect(within(dialog).getByRole("button", { name: "Upload" })).toBeDisabled();
  });

  it("drops a stale filter from the URL", async () => {
    realReplace(null, "", "/en/reports/documents?depot=gone&dyear=1999");
    renderReport();
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(screen.getByRole("combobox", { name: "Depot" })).toHaveValue("");
  });

  it("names the owner beside each depot in the pickers", async () => {
    renderReport();
    expect(
      within(screen.getByRole("combobox", { name: "Depot" })).getByRole("option", {
        name: "Bank B · Sample Investor",
      }),
    ).toBeInTheDocument();
  });

  it("shows the empty state with Upload, or guidance without a depot", () => {
    const { unmount } = renderReport({ initialDocuments: [] });
    expect(screen.getByText("No tax reports yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Upload" })).toBeInTheDocument();
    unmount();
    renderReport({ initialDocuments: [], scopeDepots: [] });
    expect(screen.getByText("Create a portfolio first to upload a document.")).toBeInTheDocument();
  });
});

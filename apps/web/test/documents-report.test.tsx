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
const uploadDocument = vi.fn(async (..._args: unknown[]) => ({
  id: "new",
  duplicate: false,
  portfolioId: "a" as string | null,
  taxYear: null as number | null,
}));
const getDocumentUrl = vi.fn(async () => ({ url: "https://x/doc.pdf" }));
const deleteDocument = vi.fn(async (_id: string) => undefined);
const toastDone = vi.fn();
const toastSaved = vi.fn();
const showToast = vi.fn();
const updateDocument = vi.fn(
  async (id: string, patch: Record<string, unknown>) => ({ id, ...patch }) as InboxDocument,
);
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    listDocuments,
    uploadDocument,
    getDocumentUrl,
    deleteDocument,
    updateDocument,
  }),
}));
vi.mock("@/components/ui/save-toast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/components/ui/save-toast")>()),
  useSaveToast: () => ({ done: toastDone, saved: toastSaved, failed: vi.fn() }),
  showSaveToast: (...args: unknown[]) => showToast(...args),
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
    toastSaved,
    showToast,
    updateDocument,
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
  firstTransactionDate: "2024-03-01",
  annualTaxReportExpected: true,
});
const A = depot("a", "Broker A");
const B = depot("b", "Bank B");

function doc(p: Partial<InboxDocument>): InboxDocument {
  return {
    id: "x",
    category: "tax_report",
    kind: "annual_tax_report",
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

  it("claims neither a complete nor a missing year when no depot has a report due", () => {
    const gold = { ...A, annualTaxReportExpected: false };
    renderReport({ scopeDepots: [gold] });
    const strip = screen.getByRole("region", { name: "Documents at a glance" });
    // Coverage and Missing both read "—", never a zero that looks like a complete year.
    expect(within(strip).getAllByText("no report due")).toHaveLength(2);
    expect(within(strip).getAllByText("—")).toHaveLength(2);
    expect(within(strip).queryByText("0 of 0")).not.toBeInTheDocument();
    expect(within(strip).queryByText("for 2025")).not.toBeInTheDocument();
    expect(screen.getByText("No depot has a 2025 report due.")).toBeInTheDocument();
    expect(screen.queryByText("Every depot's 2025 report is in.")).not.toBeInTheDocument();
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
      kind: "annual_tax_report",
      portfolioId: "b",
      taxYear: 2025,
    });
    expect(toastDone).toHaveBeenCalledWith("Document uploaded");
    // A holder scope asks per depot instead of downloading the whole inbox (#1155).
    expect(listDocuments).toHaveBeenCalledWith("tax_report", "a");
    expect(listDocuments).toHaveBeenCalledWith("tax_report", "b");
    expect(refresh).toHaveBeenCalled();
  });

  it("sends the picked kind, and starts on the annual report again after closing", async () => {
    listDocuments.mockResolvedValueOnce(DOCS);
    renderReport();
    const open = () =>
      fireEvent.click(screen.getByRole("link", { name: "Upload the Bank B report for 2025" }));
    open();
    let dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    const kind = within(dialog).getByRole("combobox", { name: "Kind" });
    expect(kind).toHaveValue("annual_tax_report");
    fireEvent.change(kind, { target: { value: "other" } });
    const file = new File([new Uint8Array([1])], "statement.pdf", { type: "application/pdf" });
    fireEvent.change(within(dialog).getByLabelText("Choose a PDF"), { target: { files: [file] } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    });
    expect(uploadDocument).toHaveBeenCalledWith(file, expect.objectContaining({ kind: "other" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    open();
    dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    expect(within(dialog).getByRole("combobox", { name: "Kind" })).toHaveValue("annual_tax_report");
  });

  it("keeps a year-end statement's cell missing and counts it as another document", () => {
    const statement = doc({
      id: "s25",
      kind: "other",
      portfolioId: "b",
      originalFilename: "statement.pdf",
    });
    renderReport({ initialDocuments: [...DOCS, statement] });
    const strip = screen.getByRole("region", { name: "Documents at a glance" });
    expect(within(strip).getByText(/1 other document/)).toBeInTheDocument();
    expect(
      within(screen.getByTestId("coverage-grid")).getByRole("link", {
        name: "Upload the Bank B report for 2025",
      }),
    ).toBeInTheDocument();
  });

  it("leaves a depot that issues no annual report out of the grid and the missing list", () => {
    const gold = { ...depot("g", "Gold vault"), annualTaxReportExpected: false };
    renderReport({ scopeDepots: [A, B, gold], depots: [A, B, gold] });
    expect(
      within(screen.getByTestId("coverage-grid")).queryByText("Gold vault"),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId("missing-list")).queryByText("Gold vault"),
    ).not.toBeInTheDocument();
    const strip = screen.getByRole("region", { name: "Documents at a glance" });
    expect(within(strip).getByText("1 of 2")).toBeInTheDocument();
  });

  it("says so when the PDF is already in Pocket instead of reporting an upload", async () => {
    uploadDocument.mockResolvedValueOnce({
      id: "b24",
      duplicate: true,
      portfolioId: "b",
      taxYear: 2024,
    });
    renderReport();
    fireEvent.click(screen.getByRole("link", { name: "Upload the Bank B report for 2025" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    const file = new File([new Uint8Array([1])], "bank_2024.pdf", { type: "application/pdf" });
    fireEvent.change(within(dialog).getByLabelText("Choose a PDF"), { target: { files: [file] } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    });
    // The year differs from the stored copy's, so the toast offers to re-file it.
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "This PDF is already in Pocket, filed under Bank B · 2024. Nothing was changed.",
        action: expect.objectContaining({ label: "File it under Bank B · 2025" }),
      }),
    );
    expect(toastDone).not.toHaveBeenCalledWith("Document uploaded");
  });

  it("offers to file a duplicate under the sheet's depot and year, and does so on click", async () => {
    const noYear = doc({ id: "n1", taxYear: null, originalFilename: "old.pdf" });
    uploadDocument.mockResolvedValueOnce({
      id: "n1",
      duplicate: true,
      portfolioId: "a",
      taxYear: null,
    });
    updateDocument.mockResolvedValueOnce({ ...noYear, taxYear: 2025, portfolioId: "b" });
    renderReport({ initialDocuments: [noYear, ...DOCS] });
    fireEvent.click(screen.getByRole("link", { name: "Upload the Bank B report for 2025" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    const file = new File([new Uint8Array([1])], "old.pdf", { type: "application/pdf" });
    fireEvent.change(within(dialog).getByLabelText("Choose a PDF"), { target: { files: [file] } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    });
    const offer = showToast.mock.calls[0][0];
    expect(offer.message).toContain("filed under Broker A · No year");
    expect(offer.action.label).toBe("File it under Bank B · 2025");
    await act(async () => offer.action.onAction());
    expect(updateDocument).toHaveBeenCalledWith("n1", { portfolioId: "b", taxYear: 2025 });
    expect(toastSaved).toHaveBeenCalledWith(expect.any(Function));
  });

  it("does not offer anything when the duplicate is already filed where the sheet pointed", async () => {
    uploadDocument.mockResolvedValueOnce({
      id: "b24",
      duplicate: true,
      portfolioId: "b",
      taxYear: 2024,
    });
    realReplace(null, "", "/en/reports/documents?upload=b~2024");
    renderReport();
    const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    const file = new File([new Uint8Array([1])], "bank_2024.pdf", { type: "application/pdf" });
    fireEvent.change(within(dialog).getByLabelText("Choose a PDF"), { target: { files: [file] } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    });
    expect(showToast).not.toHaveBeenCalled();
    expect(toastDone).toHaveBeenCalledWith(expect.stringContaining("filed under Bank B · 2024"));
  });

  it("edits a document's depot and year from its details, with Undo", async () => {
    const noYear = doc({ id: "n1", taxYear: null, originalFilename: "old.pdf" });
    updateDocument.mockResolvedValueOnce({ ...noYear, taxYear: 2025, portfolioId: "b" });
    realReplace(null, "", "/en/reports/documents?doc=n1");
    renderReport({ initialDocuments: [noYear, ...DOCS] });
    const dialog = await screen.findByRole("dialog", { name: "old.pdf" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Edit" }));
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Portfolio" }), {
      target: { value: "b" },
    });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Tax year" }), {
      target: { value: "2025" },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(updateDocument).toHaveBeenCalledWith("n1", {
      portfolioId: "b",
      taxYear: 2025,
      kind: "annual_tax_report",
    });
    expect(toastSaved).toHaveBeenCalledTimes(1);
    // The details now read the new filing, and the grid's cell is in without a reload.
    expect(within(dialog).getByText("2025")).toBeInTheDocument();
    // (the open dialog hides the page behind it from the accessibility tree)
    expect(
      within(screen.getByTestId("coverage-grid")).getByRole("link", {
        name: /^Bank B 2025: open the report/,
        hidden: true,
      }),
    ).toBeInTheDocument();

    // Undo files it back where it was.
    updateDocument.mockResolvedValueOnce({ ...noYear });
    await act(async () => toastSaved.mock.calls[0][0]());
    expect(updateDocument).toHaveBeenLastCalledWith("n1", {
      portfolioId: "a",
      taxYear: null,
      kind: "annual_tax_report",
    });
    expect(within(dialog).getByText("No year")).toBeInTheDocument();
  });

  it("files a document without a depot under a year alone, with Undo", async () => {
    const legacy = doc({
      id: "l1",
      taxYear: null,
      portfolioId: null,
      portfolioLabel: null,
      originalFilename: "legacy.pdf",
    });
    updateDocument.mockResolvedValueOnce({ ...legacy, taxYear: 2025 });
    realReplace(null, "", "/en/reports/documents?doc=l1");
    renderReport({ initialDocuments: [legacy, ...DOCS] });
    const dialog = await screen.findByRole("dialog", { name: "legacy.pdf" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Edit" }));
    // Nothing changed yet, so there is nothing to save.
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Tax year" }), {
      target: { value: "2025" },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(updateDocument).toHaveBeenCalledWith("l1", {
      portfolioId: undefined,
      taxYear: 2025,
      kind: "annual_tax_report",
    });
    expect(toastSaved).toHaveBeenCalledTimes(1);
    expect(toastSaved.mock.calls[0][0]).toBeTypeOf("function");

    updateDocument.mockResolvedValueOnce({ ...legacy });
    await act(async () => toastSaved.mock.calls[0][0]());
    expect(updateDocument).toHaveBeenLastCalledWith("l1", {
      portfolioId: undefined,
      taxYear: null,
      kind: "annual_tax_report",
    });
  });

  it("shows an other document's kind and edits it into the coverage without a reload", async () => {
    const statement = doc({
      id: "b25",
      kind: "other",
      portfolioId: "b",
      portfolioLabel: "Bank B",
      taxYear: 2025,
      originalFilename: "statement_2025.pdf",
    });
    updateDocument.mockResolvedValueOnce({ ...statement, kind: "annual_tax_report" });
    realReplace(null, "", "/en/reports/documents?doc=b25");
    renderReport({ initialDocuments: [...DOCS, statement] });
    const dialog = await screen.findByRole("dialog", { name: "statement_2025.pdf" });
    expect(within(dialog).getByText("Kind")).toBeInTheDocument();
    expect(within(dialog).getByText("Other document")).toBeInTheDocument();
    const strip = screen.getByRole("region", {
      name: "Documents at a glance",
      hidden: true,
    });
    expect(within(strip).getByText(/1 other document/)).toBeInTheDocument();
    expect(within(strip).getByText("1 of 2")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Edit" }));
    const kind = within(dialog).getByRole("combobox", { name: "Kind" });
    expect(kind).toHaveValue("other");
    fireEvent.change(kind, { target: { value: "annual_tax_report" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(updateDocument).toHaveBeenCalledWith("b25", {
      portfolioId: "b",
      taxYear: 2025,
      kind: "annual_tax_report",
    });
    // The details, the grid's cell and the strip's other-document count all follow the update.
    expect(within(dialog).getByText("Annual tax report")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("coverage-grid")).getByRole("link", {
        name: /^Bank B 2025: open the report/,
        hidden: true,
      }),
    ).toBeInTheDocument();
    expect(within(strip).queryByText(/other document/)).not.toBeInTheDocument();
    expect(within(strip).getByText("2 of 2")).toBeInTheDocument();

    // Undo restores the kind it had before.
    updateDocument.mockResolvedValueOnce({ ...statement });
    await act(async () => toastSaved.mock.calls[0][0]());
    expect(updateDocument).toHaveBeenLastCalledWith("b25", {
      portfolioId: "b",
      taxYear: 2025,
      kind: "other",
    });
  });

  it("hides the kind row and picker for a document without a kind and saves no kind", async () => {
    const receipt = doc({
      id: "r1",
      kind: null,
      taxYear: null,
      originalFilename: "receipt.pdf",
    });
    updateDocument.mockResolvedValueOnce({ ...receipt, taxYear: 2025 });
    realReplace(null, "", "/en/reports/documents?doc=r1");
    renderReport({ initialDocuments: [receipt, ...DOCS] });
    const dialog = await screen.findByRole("dialog", { name: "receipt.pdf" });
    expect(within(dialog).queryByText("Kind")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Edit" }));
    expect(within(dialog).queryByRole("combobox", { name: "Kind" })).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Tax year" }), {
      target: { value: "2025" },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    const patch = updateDocument.mock.calls[0]![1] as Record<string, unknown>;
    expect(patch).toEqual({ portfolioId: "a", taxYear: 2025 });
    expect(patch).not.toHaveProperty("kind");
  });

  it("keeps the edit open and says so when saving fails", async () => {
    updateDocument.mockRejectedValueOnce(new Error("boom"));
    realReplace(null, "", "/en/reports/documents?doc=a24");
    renderReport();
    const dialog = await screen.findByRole("dialog", { name: "Steuerbericht_2024.pdf" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Edit" }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Could not file the document", tone: "failure" }),
    );
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeInTheDocument();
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

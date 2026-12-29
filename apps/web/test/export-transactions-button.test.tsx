import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import { ExportTransactionsButton } from "../src/components/export-transactions-button";

const exportTransactionsCsv = vi.fn();
const showSaveToast = vi.fn();

vi.mock("@/lib/api", () => ({ useApiClient: () => ({ exportTransactionsCsv }) }));
vi.mock("@/components/ui/save-toast", () => ({
  showSaveToast: (options: unknown) => showSaveToast(options),
}));

const filters = { holderId: "h1", type: "sell", year: "2025", q: "vt", status: "draft" as const };

function renderButton(disabled = false) {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ExportTransactionsButton filters={filters} label="Export CSV" disabled={disabled} iconOnly />
    </NextIntlClientProvider>,
  );
  return screen.getByRole("button", { name: "Export CSV" });
}

describe("ExportTransactionsButton", () => {
  beforeEach(() => {
    exportTransactionsCsv.mockReset();
    showSaveToast.mockReset();
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.restoreAllMocks());

  it("asks for the export with the given filters and saves it under a dated name", async () => {
    exportTransactionsCsv.mockResolvedValue(new Blob(["date\r\n"]));
    let filename = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download;
    });
    fireEvent.click(renderButton());
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:x"));
    expect(exportTransactionsCsv).toHaveBeenCalledWith(filters);
    expect(filename).toMatch(/^transactions-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(showSaveToast).not.toHaveBeenCalled();
  });

  it("shows the failure message when the export is rejected, and can be retried", async () => {
    exportTransactionsCsv.mockRejectedValue(new Error("429"));
    const button = renderButton();
    fireEvent.click(button);
    await waitFor(() =>
      expect(showSaveToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: en.Transactions.exportCsvFailed, tone: "failure" }),
      ),
    );
    await waitFor(() => expect(button).toBeEnabled());
    showSaveToast.mock.calls[0]![0].action.onAction();
    await waitFor(() => expect(exportTransactionsCsv).toHaveBeenCalledTimes(2));
  });

  it("is disabled for an empty list", () => {
    expect(renderButton(true)).toBeDisabled();
  });
});

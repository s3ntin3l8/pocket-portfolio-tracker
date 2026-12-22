import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import {
  refresh,
  push,
  bulkDeleteTransactions,
  reassignTransactions,
  previewMergeTransactions,
  mergeTransactions,
  PORTFOLIOS,
  ROWS,
  tb,
  enterSelectionMode,
  MERGE_ROWS,
  renderTable,
  selectRowCheckbox,
  detailButton,
  setMockPathname,
} from "./transactions-table-helpers";
import { TransactionsTable } from "../src/components/transactions-table";

describe("TransactionsTable", () => {
  beforeEach(() => {
    refresh.mockClear();
    bulkDeleteTransactions.mockClear();
    reassignTransactions.mockClear();
    push.mockClear();
    setMockPathname("/transactions");
  });

  it("reassigns a single row to another portfolio", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={ROWS} showPortfolio portfolios={PORTFOLIOS} />
      </NextIntlClientProvider>,
    );
    // Single-row actions live in the detail sheet, opened via a per-row keyboard-reachable
    // button (whole-row onClick is gone for WCAG #684 batch-4 review).
    fireEvent.click(detailButton("Bank Central Asia")); // t1 (portfolio p1)
    // Secondary actions live in the header "⋯" overflow menu now.
    fireEvent.keyDown(screen.getByRole("button", { name: messages.Manage.actions }), {
      key: "Enter",
    });
    fireEvent.click(screen.getByRole("menuitem", { name: messages.Manage.reassign }));

    // The dialog shows; p1 is excluded so the only target is DKB (p2) — confirm the move.
    fireEvent.click(screen.getByRole("button", { name: messages.Transactions.reassign.confirm }));
    await waitFor(() => expect(reassignTransactions).toHaveBeenCalledWith("p1", ["t1"], "p2"));
  });

  it("shows the select-all checkbox as mixed for a partial selection and selects all on click", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={MERGE_ROWS} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
    const selectAll = screen.getByLabelText(tb.selectAll);
    expect(selectAll).toHaveAttribute("aria-checked", "false");
    fireEvent.click(selectRowCheckbox("Bank Central Asia"));
    expect(selectAll).toHaveAttribute("aria-checked", "mixed");
    fireEvent.click(selectAll);
    expect(selectAll).toHaveAttribute("aria-checked", "true");
    // Fully selected: the next click clears the selection.
    fireEvent.click(selectAll);
    expect(selectAll).toHaveAttribute("aria-checked", "false");
  });

  it("offers Merge only when exactly two selected rows share a portfolio", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={MERGE_ROWS} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
    fireEvent.click(selectRowCheckbox("Bank Central Asia"));
    // Only one row selected so far — Merge isn't offered yet.
    expect(screen.queryByRole("button", { name: new RegExp(tb.merge) })).toBeNull();

    fireEvent.click(selectRowCheckbox("Telkom")); // both rows now selected, both in p1
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.merge) }));

    // The merge dialog opens and previews the merged result; the confirm button stays
    // disabled until the (async, mocked) preview resolves.
    await waitFor(() => expect(previewMergeTransactions).toHaveBeenCalledWith("p1", "m1", "m2"));
    const confirmButton = await screen.findByRole("button", {
      name: messages.Transactions.merge.confirm,
    });
    await waitFor(() => expect(confirmButton).not.toBeDisabled());
    fireEvent.click(confirmButton);
    await waitFor(() => expect(mergeTransactions).toHaveBeenCalledWith("p1", "m1", "m2"));
    expect(refresh).toHaveBeenCalled();
  });

  it("hides Merge when the two selected rows belong to different portfolios", () => {
    renderTable(true); // t1 in p1, t2 in p2
    fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
    fireEvent.click(selectRowCheckbox("Bank Central Asia"));
    fireEvent.click(selectRowCheckbox("Apple"));
    expect(screen.queryByRole("button", { name: new RegExp(tb.merge) })).toBeNull();
  });

  it("opens the edit sheet in place when Edit is clicked in the detail sheet", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={ROWS} showPortfolio portfolios={PORTFOLIOS} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(detailButton("Bank Central Asia")); // open the detail sheet
    fireEvent.click(screen.getByRole("button", { name: messages.Manage.edit }));
    // The edit sheet opens in place (no navigation) with its "Edit transaction" title.
    // Two copies legitimately exist (mobile header + desktop DialogTitle, CSS-hidden
    // per viewport, not conditionally mounted — see edit-transaction-sheet.test.tsx).
    expect(screen.getAllByText(messages.Manage.tx.editTitle).length).toBeGreaterThan(0);
  });

  it("hides the reassign action when only one portfolio exists", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={ROWS} portfolios={[PORTFOLIOS[0]]} />
      </NextIntlClientProvider>,
    );
    // Open the detail sheet — with a single portfolio there's nowhere to reassign to.
    fireEvent.click(detailButton("Bank Central Asia"));
    // The overflow menu still opens (status control), but Reassign isn't offered.
    fireEvent.keyDown(screen.getByRole("button", { name: messages.Manage.actions }), {
      key: "Enter",
    });
    expect(screen.queryByRole("menuitem", { name: messages.Manage.reassign })).toBeNull();
  });

  it("shows the portfolio column only in the aggregate view", () => {
    const { rerender } = renderTable(false);
    expect(screen.queryByText("Main")).toBeNull();
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TransactionsTable rows={ROWS} showPortfolio />
      </NextIntlClientProvider>,
    );
    // Named in the table's Portfolio column and on the phone list's second line.
    const table = screen.getByRole("table");
    expect(within(table).getByText("Main")).toBeInTheDocument();
    expect(within(table).getByText("DKB")).toBeInTheDocument();
  });

  it("batch-deletes selected rows grouped by portfolio", async () => {
    renderTable(true);
    // Long-press to enter selection mode, then select all and delete (two-step confirm).
    enterSelectionMode();
    fireEvent.click(screen.getByLabelText(tb.selectAll));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.delete) }));
    fireEvent.click(screen.getByRole("button", { name: tb.confirm }));

    await waitFor(() => expect(bulkDeleteTransactions).toHaveBeenCalledTimes(2));
    expect(bulkDeleteTransactions).toHaveBeenCalledWith("p1", ["t1"]);
    expect(bulkDeleteTransactions).toHaveBeenCalledWith("p2", ["t2"]);
    expect(refresh).toHaveBeenCalled();
  });

  it("hides the batch toolbar when nothing is selected", () => {
    renderTable();
    expect(screen.queryByRole("button", { name: new RegExp(tb.delete) })).toBeNull();
  });

  it("hides desktop checkboxes by default and reveals them via the select-rows toggle", () => {
    renderTable();
    expect(screen.queryByLabelText(tb.selectAll)).toBeNull();
    expect(screen.queryByLabelText(tb.selectRow)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));

    expect(screen.getByLabelText(tb.selectAll)).toBeInTheDocument();
    // Entering selection mode with nothing picked yet shows the prompt, not "0 selected".
    expect(screen.getByText(tb.selectPrompt)).toBeInTheDocument();
  });

  it("cancel (X) exits selection mode and clears the selection", () => {
    renderTable();
    fireEvent.click(screen.getByRole("button", { name: tb.selectRows }));
    fireEvent.click(screen.getByLabelText(tb.selectAll));
    // Selection mode is active: the toggle is replaced by the select-all checkbox.
    expect(screen.queryByRole("button", { name: tb.selectRows })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: tb.cancel }));

    expect(screen.queryByLabelText(tb.selectAll)).toBeNull();
    expect(screen.getByRole("button", { name: tb.selectRows })).toBeInTheDocument();
  });
});

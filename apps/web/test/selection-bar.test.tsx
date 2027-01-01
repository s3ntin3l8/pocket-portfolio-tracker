import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { SelectionBar } from "../src/components/transactions-table/selection-bar";

afterEach(cleanup);
const tb = messages.Transactions.batch;

function renderBar(over: Partial<React.ComponentProps<typeof SelectionBar>> = {}) {
  const props: React.ComponentProps<typeof SelectionBar> = {
    selectionMode: true,
    selectedCount: 0,
    selectedDraftCount: 0,
    canReassign: false,
    canMerge: false,
    busy: false,
    confirming: false,
    onClearSelection: vi.fn(),
    allSelected: false,
    onToggleAll: vi.fn(),
    matchingTotal: null,
    matchingLoading: false,
    onSelectMatching: vi.fn(),
    onBatchConfirmDrafts: vi.fn(),
    onBatchDiscardDrafts: vi.fn(),
    onReassign: vi.fn(),
    onMerge: vi.fn(),
    onRequestDelete: vi.fn(),
    onConfirmDelete: vi.fn(),
    onCancelDelete: vi.fn(),
    ...over,
  };
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SelectionBar {...props} />
    </NextIntlClientProvider>,
  );
  return props;
}

describe("SelectionBar select-all", () => {
  it("offers Select all even with nothing selected (the only entry point on mobile)", () => {
    const p = renderBar();
    fireEvent.click(screen.getByRole("button", { name: tb.selectAllLoaded }));
    expect(p.onToggleAll).toHaveBeenCalled();
  });

  it("flips to Deselect all once every loaded row is selected", () => {
    renderBar({ allSelected: true, selectedCount: 25 });
    expect(screen.getByRole("button", { name: tb.clearAll })).toBeInTheDocument();
  });

  it("shows 'Select all N matching' only when offered, and fires the handler", () => {
    const p = renderBar({ allSelected: true, selectedCount: 25, matchingTotal: 1083 });
    fireEvent.click(screen.getByRole("button", { name: "Select all 1083 matching" }));
    expect(p.onSelectMatching).toHaveBeenCalled();
  });

  it("hides the matching link when not offered", () => {
    renderBar({ allSelected: true, selectedCount: 25 });
    expect(screen.queryByRole("button", { name: /matching/ })).toBeNull();
  });

  it("keeps the Delete starter neutral (icon + label); the confirm step is red", () => {
    renderBar({ selectedCount: 3 });
    const del = screen.getByRole("button", { name: tb.delete });
    expect(del.className).not.toMatch(/destructive/);
    expect(del.querySelector("svg.lucide-trash-2")).not.toBeNull();
    cleanup();
    renderBar({ confirming: true, selectedCount: 3 });
    expect(screen.getByRole("button", { name: tb.confirm })).toHaveClass("bg-destructive-fill");
  });

  it("hides select-all while confirming a delete", () => {
    renderBar({ confirming: true, selectedCount: 3 });
    expect(screen.queryByRole("button", { name: tb.selectAllLoaded })).toBeNull();
  });
});

describe("SelectionBar phone layout", () => {
  it("renders every action without any horizontal scroller and keeps the dismiss named", () => {
    renderBar({
      selectedCount: 3,
      selectedDraftCount: 3,
      canReassign: true,
      canMerge: true,
      allSelected: true,
      matchingTotal: 30,
    });
    for (const name of [
      tb.clearAll,
      "Select all 30 matching",
      tb.confirmDrafts,
      tb.discardDrafts,
      tb.reassign,
      tb.merge,
      tb.delete,
    ]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(document.querySelector(".overflow-x-auto")).toBeNull();
    const dismiss = screen.getByRole("button", { name: tb.cancel });
    expect(dismiss).toHaveAttribute("aria-label", tb.cancel);
    expect(dismiss.textContent).toBe("");
  });

  it("uses short labels below sm and keeps the full accessible names", () => {
    renderBar({ selectedCount: 3, selectedDraftCount: 3 });
    const confirm = screen.getByRole("button", { name: tb.confirmDrafts });
    expect(within(confirm).getByText(tb.confirmDraftsShort)).toHaveClass("sm:hidden");
    expect(within(confirm).getByText(tb.confirmDrafts)).toHaveClass("hidden", "sm:inline");
    const discard = screen.getByRole("button", { name: tb.discardDrafts });
    expect(within(discard).getByText(tb.discardDraftsShort)).toHaveClass("sm:hidden");
    expect(within(discard).getByText(tb.discardDrafts)).toHaveClass("hidden", "sm:inline");
  });

  it("shows a spinner in the select-all control while matching drafts load", () => {
    renderBar({ selectAllLoading: true });
    const button = screen.getByRole("button", { name: tb.selectAllLoaded });
    expect(button).toBeDisabled();
    expect(within(button).getByRole("status")).toBeInTheDocument();
  });
});

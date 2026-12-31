import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import { choose, openPicker, pickerTrigger } from "./picker-helpers";
import { FilterBar } from "../src/components/transactions-table/filter-bar";

const t = messages.Transactions;
const b = messages.Transactions.banners;

function renderBar(
  over: Partial<React.ComponentProps<typeof FilterBar>> = {},
  locale: "en" | "id" = "en",
) {
  const props: React.ComponentProps<typeof FilterBar> = {
    showFlagged: false,
    flaggedCount: 0,
    onToggleFlagged: vi.fn(),
    yearOptions: ["2026", "2025"],
    onNavigateWithParam: vi.fn(),
    draftCount: 0,
    draftFilter: "all",
    onDraftFilterChange: vi.fn(),
    onSearchChange: vi.fn(),
    ...over,
  };
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? messages : idMessages}>
      <FilterBar {...props} />
    </NextIntlClientProvider>,
  );
  return props;
}

describe("Activity FilterBar", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("offers the type as a segmented switch and, on phones, as a picker", () => {
    const props = renderBar({ typeFilter: "sell" });
    const group = screen.getByRole("group", { name: t.filterType });
    expect(group.className).toContain("@2xl:inline-flex");
    const sells = screen.getByRole("button", { name: b.chipSells });
    expect(sells.getAttribute("aria-pressed")).toBe("true");
    expect(sells.getAttribute("data-state")).toBe("on");

    fireEvent.click(screen.getByRole("button", { name: t.filterAll }));
    expect(props.onNavigateWithParam).toHaveBeenCalledWith("type", undefined);

    expect(pickerTrigger(t.filterType)).toHaveTextContent(b.chipSells);
    choose(t.filterType, b.chipIncome);
    expect(props.onNavigateWithParam).toHaveBeenCalledWith("type", "income");
  });

  it("renders no native select, so a phone shows the app's own menu", () => {
    renderBar({ draftCount: 2 });
    expect(document.querySelector("select")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("treats an unknown type as All types", () => {
    renderBar({ typeFilter: "investments" });
    expect(pickerTrigger(t.filterType)).toHaveTextContent(t.filterAllTypes);
  });

  it("picks a year, and clears it with All years", () => {
    const props = renderBar({ yearFilterProp: "2025" });
    expect(pickerTrigger(t.filterYear)).toHaveTextContent("2025");
    choose(t.filterYear, t.allYears);
    expect(props.onNavigateWithParam).toHaveBeenCalledWith("year", undefined);
    choose(t.filterYear, "2026");
    expect(props.onNavigateWithParam).toHaveBeenCalledWith("year", "2026");
  });

  it("hides the year picker for a single year and the draft toggle without drafts", () => {
    renderBar({ yearOptions: ["2026"] });
    expect(screen.queryByRole("button", { name: new RegExp(`^${t.filterYear}: `) })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Drafts \(/ })).toBeNull();
  });

  it.each([
    ["en", t, "All types", "All years"],
    ["id", idMessages.Transactions, "Semua jenis", "Semua tahun"],
  ] as const)("names the neutral picker options in %s", (locale, labels, allTypes, allYears) => {
    renderBar({}, locale);
    expect(pickerTrigger(labels.filterType)).toHaveTextContent(allTypes);
    openPicker(labels.filterType);
    expect(screen.getByRole("menuitemradio", { name: allTypes })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(pickerTrigger(labels.filterYear)).toHaveTextContent(allYears);
    openPicker(labels.filterYear);
    expect(screen.getByRole("menuitemradio", { name: allYears })).toBeInTheDocument();
  });

  it.each([0, 3])("keeps two filter rows with %i drafts", (draftCount) => {
    renderBar({ draftCount });
    const firstRow = pickerTrigger(t.filterType).parentElement;
    const search = screen.getByRole("searchbox", { name: t.searchPlaceholder });
    const toggle = screen.queryByRole("button", { name: /^Drafts \(/ });

    expect(firstRow?.parentElement?.children).toHaveLength(2);
    expect(firstRow).toContainElement(pickerTrigger(t.filterYear));
    expect(firstRow?.nextElementSibling).toContainElement(search);
    if (draftCount > 0) {
      expect(firstRow).toContainElement(toggle);
      expect(firstRow).toHaveClass("grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]");
      expect(toggle).toHaveClass("h-hit");
    } else {
      expect(firstRow).toHaveClass("grid-cols-2");
      expect(toggle).toBeNull();
    }
  });

  it("toggles needs review, naming it in full while showing only the count on phones", () => {
    const props = renderBar({ flaggedCount: 3 });
    const btn = screen.getByRole("button", { name: "Needs review · 3" });
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(props.onToggleFlagged).toHaveBeenCalledTimes(1);
  });

  it("debounces the search and clears it with a 44px button", () => {
    const props = renderBar({ searchQuery: "" });
    const input = screen.getByRole("searchbox", { name: t.searchPlaceholder });
    fireEvent.change(input, { target: { value: "bbca" } });
    expect(props.onSearchChange).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(props.onSearchChange).toHaveBeenCalledWith("bbca");

    const clear = screen.getByRole("button", { name: t.searchClear });
    expect(clear.className).toContain("size-hit");
    fireEvent.click(clear);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(props.onSearchChange).toHaveBeenLastCalledWith(undefined);
  });

  it("offers select rows only when a handler is given", () => {
    const onEnterSelectionMode = vi.fn();
    renderBar({ onEnterSelectionMode });
    fireEvent.click(screen.getByRole("button", { name: messages.Transactions.batch.selectRows }));
    expect(onEnterSelectionMode).toHaveBeenCalledTimes(1);
  });
});

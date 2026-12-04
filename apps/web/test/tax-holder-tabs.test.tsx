import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  TaxHolderPane,
  TaxHolderSwitch,
  TaxHolderTabs,
} from "../src/components/tax/tax-holder-tabs";

const holders = [
  { id: "h1", name: "First" },
  { id: "h2", name: "Second" },
];

function renderTabs(list = holders) {
  return render(
    <TaxHolderTabs holders={list}>
      <TaxHolderSwitch holders={list} label="Account holder" />
      {list.map((h) => (
        <TaxHolderPane key={h.id} holderId={h.id} className="grid">
          <input aria-label={`field ${h.id}`} />
        </TaxHolderPane>
      ))}
    </TaxHolderTabs>,
  );
}

const pane = (id: string) => document.querySelector(`[data-holder-pane="${id}"]`)!;

describe("TaxHolderTabs", () => {
  it("shows the first holder, and switches with the segmented switch", () => {
    renderTabs();
    expect(pane("h1")).not.toHaveAttribute("hidden");
    expect(pane("h2")).toHaveAttribute("hidden");
    fireEvent.click(screen.getByRole("button", { name: "Second" }));
    expect(pane("h1")).toHaveAttribute("hidden");
    expect(pane("h2")).not.toHaveAttribute("hidden");
    expect(screen.getByRole("button", { name: "Second" })).toHaveAttribute("aria-pressed", "true");
  });

  it("switches with the phone picker too, and keeps a hidden pane's input", () => {
    renderTabs();
    fireEvent.change(screen.getByLabelText("field h1"), { target: { value: "120" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Account holder" }), {
      target: { value: "h2" },
    });
    expect(pane("h2")).not.toHaveAttribute("hidden");
    // Hidden, not unmounted: what was typed is still there.
    expect(screen.getByLabelText("field h1", { selector: "input" })).toHaveValue("120");
  });

  it("has no switch for a single holder", () => {
    renderTabs([holders[0]!]);
    expect(screen.queryByRole("group", { name: "Account holder" })).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(pane("h1")).not.toHaveAttribute("hidden");
  });

  it("falls back to the first holder when a scope change replaces the list", () => {
    const { rerender } = renderTabs();
    fireEvent.click(screen.getByRole("button", { name: "First" }));
    const next = [{ id: "h3", name: "Third" }];
    rerender(
      <TaxHolderTabs holders={next}>
        <TaxHolderSwitch holders={next} label="Account holder" />
        <TaxHolderPane holderId="h3" className="grid">
          <span>third</span>
        </TaxHolderPane>
      </TaxHolderTabs>,
    );
    expect(pane("h3")).not.toHaveAttribute("hidden");
  });
});

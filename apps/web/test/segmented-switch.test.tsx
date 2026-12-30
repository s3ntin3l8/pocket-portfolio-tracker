import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SegmentedSwitch } from "../src/components/ui/segmented-switch";
import { openPicker, pickerTrigger } from "./picker-helpers";

const OPTIONS = [
  { value: "day", label: "Day" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
] as const;

function setup(value = "month") {
  const onChange = vi.fn();
  render(<SegmentedSwitch label="Period" value={value} onChange={onChange} options={OPTIONS} />);
  return onChange;
}

describe("SegmentedSwitch", () => {
  it("renders a named group of radios and a picker named by the selected option", () => {
    setup();
    const group = screen.getByRole("radiogroup", { name: "Period" });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
    expect(within(group).getByRole("radio", { name: "Month" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const trigger = pickerTrigger("Period");
    expect(trigger).toHaveAccessibleName("Period: Month");
    expect(trigger).toHaveTextContent(/^Month$/);
    expect(trigger.className).toContain("h-hit");
    expect(document.querySelector("select")).toBeNull();
  });

  it("swaps the two variants with CSS at the tab breakpoint", () => {
    setup();
    const group = screen.getByRole("radiogroup", { name: "Period" });
    expect(group.parentElement).toHaveClass("max-tab:hidden");
    expect(pickerTrigger("Period").parentElement).toHaveClass("tab:hidden");
  });

  it("calls onChange once when another option is chosen through the picker", async () => {
    const onChange = setup();
    openPicker("Period");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Year" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("year");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("does not call onChange when the selected option is chosen through the picker", async () => {
    const onChange = setup();
    openPicker("Period");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Month" }));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("calls onChange when a segmented item is clicked", () => {
    const onChange = setup();
    fireEvent.click(screen.getByRole("radio", { name: "Year" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("year");
  });

  it("keeps the chips variant as radios above 760px with the same picker below", () => {
    render(
      <SegmentedSwitch
        label="Expires"
        value="never"
        onChange={vi.fn()}
        options={[
          { value: "30", label: "30 days" },
          { value: "never", label: "No expiry" },
        ]}
        variant="chips"
      />,
    );
    const group = screen.getByRole("radiogroup", { name: "Expires" });
    expect(group).toHaveClass("flex-wrap");
    expect(within(group).getByRole("radio", { name: "No expiry" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(pickerTrigger("Expires")).toHaveAccessibleName("Expires: No expiry");
    expect(group.parentElement).toHaveClass("max-tab:hidden");
    expect(pickerTrigger("Expires").parentElement).toHaveClass("tab:hidden");
  });
});

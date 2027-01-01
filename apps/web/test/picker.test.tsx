import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Picker } from "../src/components/ui/picker";
import { openPicker, pickerTrigger } from "./picker-helpers";

const OPTIONS = [
  { value: "all", label: "All years" },
  { value: "2025", label: "2025" },
  { value: "2024", label: "2024" },
] as const;

function setup(value = "2025") {
  const onChange = vi.fn();
  render(<Picker label="Year" value={value} onChange={onChange} options={OPTIONS} />);
  return onChange;
}

describe("Picker", () => {
  it("is a button named by its label and showing the selected option", () => {
    setup();
    const trigger = pickerTrigger("Year");
    expect(trigger).toHaveAccessibleName("Year: 2025");
    expect(trigger).toHaveTextContent(/^2025$/);
    expect(trigger.className).toContain("h-hit");
    expect(document.querySelector("select")).toBeNull();
  });

  it("lists every option with the selected one checked", () => {
    setup();
    openPicker("Year");
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual(["All years", "2025", "2024"]);
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
  });

  it("calls onChange once with the chosen value and closes", async () => {
    const onChange = setup();
    openPicker("Year");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "2024" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("2024");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("does not call onChange when the checked option is chosen again", async () => {
    const onChange = setup();
    openPicker("Year");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "2025" }));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("closes on Escape without a change and returns focus to the trigger", async () => {
    const onChange = setup();
    const trigger = openPicker("Year");
    const menu = await screen.findByRole("menu");
    fireEvent.keyDown(menu, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it("leaves the rest of the page exposed to assistive technology while open", () => {
    const { container } = render(
      <Picker label="Year" value="2025" onChange={vi.fn()} options={OPTIONS} />,
    );
    openPicker("Year");
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(container).not.toHaveAttribute("aria-hidden");
    expect(document.querySelector("[data-aria-hidden]")).toBeNull();
  });

  it("portals the open menu inside the main landmark", () => {
    render(
      <main>
        <h1>Activity</h1>
        <Picker label="Year" value="2025" onChange={vi.fn()} options={OPTIONS} />
      </main>,
    );
    openPicker("Year");
    const menu = screen.getByRole("menu");
    const main = screen.getByRole("main");
    expect(main).toContainElement(menu);
    const wrapper = menu.closest("[data-radix-popper-content-wrapper]");
    expect(wrapper).not.toBeNull();
    expect(main).toContainElement(wrapper as HTMLElement);
  });

  it("does not activate the element underneath when tapping outside dismisses it", async () => {
    const onRowClick = vi.fn();
    render(
      <main>
        <Picker label="Year" value="2025" onChange={vi.fn()} options={OPTIONS} />
        <button type="button" onClick={onRowClick}>
          Row
        </button>
      </main>,
    );
    openPicker("Year");
    // DismissableLayer attaches its outside pointerdown listener one tick after opening.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
    const row = screen.getByRole("button", { name: "Row" });
    fireEvent.pointerDown(row, { button: 0, pointerType: "mouse" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    fireEvent.click(row);
    expect(onRowClick).not.toHaveBeenCalled();
    fireEvent.click(row);
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it("lets a keyboard click through after an aborted outside press", async () => {
    const onRowClick = vi.fn();
    render(
      <main>
        <Picker label="Year" value="2025" onChange={vi.fn()} options={OPTIONS} />
        <button type="button" onClick={onRowClick}>
          Row
        </button>
      </main>,
    );
    openPicker("Year");
    // DismissableLayer attaches its outside pointerdown listener one tick after opening.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
    const row = screen.getByRole("button", { name: "Row" });
    // A press that never produces a click (drag/selection/right-click) leaves the guard armed.
    fireEvent.pointerDown(row, { button: 0, pointerType: "mouse" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    fireEvent.keyDown(row, { key: "Shift" });
    // Keyboard Enter produces a pointer-less click (detail 0); it must reach the row.
    fireEvent.click(row, { detail: 0 });
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it("stays open when reopened before the previous menu's focus restore fires", async () => {
    setup();
    const trigger = openPicker("Year");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "2024" }));
    expect(screen.queryByRole("menu")).toBeNull();
    openPicker("Year");
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(trigger).not.toHaveFocus();
  });

  it("falls back to the raw value when it is not an option", () => {
    setup("1999");
    expect(pickerTrigger("Year")).toHaveTextContent(/^1999$/);
  });
});

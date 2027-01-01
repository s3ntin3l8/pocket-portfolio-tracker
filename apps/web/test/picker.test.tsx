import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("falls back to the raw value when it is not an option", () => {
    setup("1999");
    expect(pickerTrigger("Year")).toHaveTextContent(/^1999$/);
  });
});

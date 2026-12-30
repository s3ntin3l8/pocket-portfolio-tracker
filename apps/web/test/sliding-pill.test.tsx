// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "../src/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "../src/components/ui/toggle-group";

// jsdom has no layout: give each option a 100px slot with the 3px inset, by its label.
const SLOT: Record<string, number> = { A: 0, B: 1, C: 2 };

beforeEach(() => {
  const stub = (name: string, value: (el: HTMLElement) => number) =>
    vi.spyOn(HTMLElement.prototype, name as "offsetLeft", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return value(this);
    });
  stub("offsetLeft", (el) => (SLOT[el.textContent ?? ""] ?? 0) * 100);
  stub("offsetTop", () => 0);
  vi.spyOn(Element.prototype, "clientLeft", "get").mockReturnValue(3);
  vi.spyOn(Element.prototype, "clientTop", "get").mockReturnValue(3);
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(94);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(38);
  document.documentElement.style.setProperty("--transition-segment-slide", "transform 220ms");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("style");
});

function Toggle() {
  const [value, setValue] = useState("A");
  return (
    <ToggleGroup value={value} onValueChange={setValue} aria-label="Pick">
      {["A", "B", "C"].map((v) => (
        <ToggleGroupItem key={v} value={v}>
          {v}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function TabSwitch() {
  return (
    <Tabs defaultValue="A">
      <TabsList aria-label="Pick">
        {["A", "B", "C"].map((v) => (
          <TabsTrigger key={v} value={v}>
            {v}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

const pills = () => document.querySelectorAll<HTMLElement>('[data-slot="segment-pill"]');

describe.each([
  { name: "ToggleGroup", Switch: Toggle, role: "radio", list: "radiogroup" },
  { name: "Tabs", Switch: TabSwitch, role: "tab", list: "tablist" },
])("$name sliding pill", ({ Switch, role, list }) => {
  // Radix selects a tab on mousedown and a toggle item on click.
  async function select(name: string) {
    const item = screen.getByRole(role, { name });
    await act(async () => {
      fireEvent.mouseDown(item);
      fireEvent.click(item);
    });
  }

  it("shows no moving element on first paint", () => {
    render(<Switch />);
    expect(pills()).toHaveLength(0);
    expect(screen.getByRole(list)).not.toHaveAttribute("data-sliding");
  });

  it("follows the selected value, retargets mid-slide and leaves no trace", async () => {
    render(<Switch />);
    await select("B");
    expect(pills()).toHaveLength(1);
    const pill = pills()[0]!;
    expect(pill).toHaveAttribute("aria-hidden", "true");
    expect(pill.style.transform).toBe("translate(103px, 3px) scale(1)");
    expect(pill.style.width).toBe("94px");
    expect(screen.getByRole(list)).toHaveAttribute("data-sliding", "on");

    await select("C");
    expect(pills()).toHaveLength(1);
    expect(pills()[0]).toBe(pill);
    expect(pill.style.transform).toBe("translate(203px, 3px) scale(1)");

    fireEvent.transitionEnd(pill);
    expect(pills()).toHaveLength(0);
    expect(screen.getByRole(list)).not.toHaveAttribute("data-sliding");
    expect(screen.getByRole(list).style.isolation).toBe("");
  });

  it("jumps when the motion token is none (reduced motion)", async () => {
    document.documentElement.style.setProperty("--transition-segment-slide", "none");
    render(<Switch />);
    await select("B");
    expect(pills()).toHaveLength(0);
    expect(screen.getByRole(list)).not.toHaveAttribute("data-sliding");
  });
});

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

  it("retargets from where a mid-slide pill shows", async () => {
    render(<Switch />);
    await select("B");
    const pill = pills()[0]!;

    // jsdom runs no transitions: report a pill caught half way, at half width.
    const computed = globalThis.getComputedStyle.bind(globalThis);
    vi.spyOn(globalThis, "getComputedStyle").mockImplementation((el, pseudo) =>
      el === pill
        ? ({ transform: "matrix(0.5, 0, 0, 1, 150, 3)" } as CSSStyleDeclaration)
        : computed(el, pseudo),
    );
    // The hook reads the pill's width to flush the start position before moving it.
    const starts: string[] = [];
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this === pill) starts.push(pill.style.transform);
      return 0;
    });

    await select("C");
    expect(starts).toEqual(["translate(150px, 3px) scale(0.5, 1)"]);
    expect(pill.style.transform).toBe("translate(203px, 3px) scale(1)");
  });

  it("jumps when the motion token is none (reduced motion)", async () => {
    document.documentElement.style.setProperty("--transition-segment-slide", "none");
    render(<Switch />);
    await select("B");
    expect(pills()).toHaveLength(0);
    expect(screen.getByRole(list)).not.toHaveAttribute("data-sliding");
    // jsdom applies no CSS: pin the class that stops the items' own fill from cross-fading.
    for (const item of screen.getAllByRole(role)) {
      expect(item).toHaveClass("motion-reduce:transition-none");
    }
  });
});

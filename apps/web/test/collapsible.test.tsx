import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Collapsible, collapsibleMotionAllowed } from "../src/components/ui/collapsible";
import { AdvancedFields } from "../src/components/add-transaction-form/advanced-fields";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty("--transition-collapsible");
});

function allowMotion(token = "height 220ms ease, content-visibility 220ms ease allow-discrete") {
  vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
  document.documentElement.style.setProperty("--transition-collapsible", token);
}

describe("Collapsible", () => {
  it("keeps closed content out of the DOM while its root id stays mounted", () => {
    const { container } = render(
      <Collapsible open={false} id="panel">
        <p>Body</p>
      </Collapsible>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.id).toBe("panel");
    expect(root).toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "false");
    expect(screen.queryByText("Body")).toBeNull();
  });

  it("opens with the panel exposed and accessible", () => {
    const { container, rerender } = render(
      <Collapsible open={false} id="panel">
        <p>Body</p>
      </Collapsible>,
    );
    rerender(
      <Collapsible open id="panel">
        <p>Body</p>
      </Collapsible>,
    );
    const root = container.querySelector("#panel")!;
    const panel = screen.getByText("Body").closest("[data-collapsible-panel]")!;
    expect(root).not.toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "true");
    expect(panel).not.toHaveAttribute("inert");
    expect(panel).not.toHaveAttribute("aria-hidden");
  });

  it("keeps closing content mounted, inert and hidden until the height finishes", () => {
    allowMotion();
    const { container, rerender } = render(
      <Collapsible open id="panel">
        <p>Body</p>
      </Collapsible>,
    );
    rerender(
      <Collapsible open={false} id="panel">
        <p>Body</p>
      </Collapsible>,
    );
    const root = container.querySelector("#panel")!;
    const panel = root.querySelector("[data-collapsible-panel]") as HTMLElement;
    expect(root).not.toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "false");
    expect(panel).toHaveAttribute("inert");
    expect(panel).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("Body")).toBeInTheDocument();

    fireEvent.transitionEnd(panel, { propertyName: "height" });
    expect(screen.queryByText("Body")).toBeNull();
    expect(root).toHaveAttribute("hidden");
  });

  it("reverses a close mid-transition without unmounting", () => {
    allowMotion();
    const { container, rerender } = render(
      <Collapsible open id="panel">
        <p>Body</p>
      </Collapsible>,
    );
    rerender(
      <Collapsible open={false} id="panel">
        <p>Body</p>
      </Collapsible>,
    );
    const panel = container.querySelector("[data-collapsible-panel]") as HTMLElement;
    rerender(
      <Collapsible open id="panel">
        <p>Body</p>
      </Collapsible>,
    );
    expect(panel.closest("#panel")).not.toHaveAttribute("hidden");
    expect(panel).not.toHaveAttribute("inert");
    expect(panel).not.toHaveAttribute("aria-hidden");
    fireEvent.transitionEnd(panel, { propertyName: "height" });
    expect(screen.getByText("Body")).toBeInTheDocument();
  });

  it("unmounts closed content at once when reduced motion zeroes the token", () => {
    allowMotion("none");
    expect(collapsibleMotionAllowed()).toBe(false);
    const { rerender } = render(
      <Collapsible open id="panel">
        <p>Body</p>
      </Collapsible>,
    );
    rerender(
      <Collapsible open={false} id="panel">
        <p>Body</p>
      </Collapsible>,
    );
    expect(screen.queryByText("Body")).toBeNull();
  });

  it("requires interpolate-size support as well as a live token", () => {
    vi.stubGlobal("CSS", { supports: vi.fn(() => false) });
    document.documentElement.style.setProperty("--transition-collapsible", "height 220ms ease");
    expect(collapsibleMotionAllowed()).toBe(false);

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    expect(collapsibleMotionAllowed()).toBe(true);

    document.documentElement.style.setProperty("--transition-collapsible", "none");
    expect(collapsibleMotionAllowed()).toBe(false);
  });
});

describe("AdvancedFields collapsible", () => {
  const props = {
    type: "buy",
    fxRate: "",
    setFxRate: vi.fn(),
    kind: "",
    setKind: vi.fn(),
    shares: "",
    setShares: vi.fn(),
    perShare: "",
    setPerShare: vi.fn(),
    nativeCurrency: "",
    setNativeCurrency: vi.fn(),
    grossNative: "",
    setGrossNative: vi.fn(),
    onToggle: vi.fn(),
    t: (key: string) => key,
  };

  it("keeps the fields unmounted when closed and shows them with the panel open", () => {
    const { container, rerender } = render(<AdvancedFields {...props} open={false} />, {
      wrapper: ({ children }) => (
        <NextIntlClientProvider locale="en" timeZone="UTC">
          {children}
        </NextIntlClientProvider>
      ),
    });
    const toggle = screen.getByRole("button", { name: "advanced" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(container.querySelector(".collapsible")).toHaveAttribute("hidden");
    expect(document.getElementById("tx-fx-rate")).toBeNull();

    rerender(<AdvancedFields {...props} open />);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(container.querySelector(".collapsible")).not.toHaveAttribute("hidden");
    expect(container.querySelector(".collapsible")).toHaveAttribute("data-open", "true");
    expect(document.getElementById("tx-fx-rate")).not.toBeNull();
  });
});

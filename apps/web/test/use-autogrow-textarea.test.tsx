import { useRef } from "react";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAutogrowTextarea } from "@/lib/use-autogrow-textarea";

function Harness({ value }: { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutogrowTextarea(ref, value);
  return <textarea ref={ref} aria-label="Message" value={value} onChange={() => {}} />;
}

function mockBox(el: HTMLTextAreaElement, scrollHeight: number, clientHeight?: number) {
  Object.defineProperty(el, "scrollHeight", {
    configurable: true,
    get: () => scrollHeight,
  });
  if (clientHeight !== undefined) {
    Object.defineProperty(el, "clientHeight", {
      configurable: true,
      get: () => clientHeight,
    });
  }
}

describe("useAutogrowTextarea", () => {
  const originalGetComputedStyle = window.getComputedStyle;
  const originalMatchMedia = window.matchMedia;
  const originalInnerHeight = window.innerHeight;
  const originalCSS = globalThis.CSS;
  const originalVisualViewport = window.visualViewport;

  let isDesktop = false;
  let lineHeight = 24;
  let paddingY = 20;
  let fieldSizingSupported = false;
  let vvHeight = 844;
  const vvListeners = new Map<string, Set<EventListener>>();

  beforeEach(() => {
    isDesktop = false;
    lineHeight = 24;
    paddingY = 20;
    fieldSizingSupported = false;
    vvHeight = 844;
    vvListeners.clear();

    window.getComputedStyle = vi.fn().mockImplementation(
      () =>
        ({
          fontSize: "16px",
          lineHeight: `${lineHeight}px`,
          paddingTop: `${paddingY / 2}px`,
          paddingBottom: `${paddingY / 2}px`,
          borderTopWidth: "0px",
          borderBottomWidth: "0px",
        }) as CSSStyleDeclaration,
    );

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("min-width: 768px") ? isDesktop : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });

    Object.defineProperty(globalThis, "CSS", {
      configurable: true,
      value: {
        supports: (prop: string, val?: string) =>
          fieldSizingSupported && prop === "field-sizing" && val === "content",
      },
    });

    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: {
        get height() {
          return vvHeight;
        },
        addEventListener: (event: string, cb: EventListener) => {
          if (!vvListeners.has(event)) vvListeners.set(event, new Set());
          vvListeners.get(event)!.add(cb);
        },
        removeEventListener: (event: string, cb: EventListener) => {
          vvListeners.get(event)?.delete(cb);
        },
      },
    });
  });

  afterEach(() => {
    window.getComputedStyle = originalGetComputedStyle;
    window.matchMedia = originalMatchMedia;
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: originalInnerHeight,
    });
    Object.defineProperty(globalThis, "CSS", { configurable: true, value: originalCSS });
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: originalVisualViewport,
    });
  });

  it("grows to three lines, caps at 8 lines on phones with overflow auto, and shrinks to one line", () => {
    const { rerender } = render(<Harness value="" />);
    const el = screen.getByLabelText("Message") as HTMLTextAreaElement;

    // 3 lines: 3 * 24 + 20 = 92px
    mockBox(el, 3 * 24 + 20);
    rerender(<Harness value={"line 1\nline 2\nline 3"} />);
    expect(el.style.height).toBe("92px");
    expect(el.style.overflowY).toBe("hidden");

    // 30 lines: capped at 8 lines on phones (8 * 24 + 20 = 212px)
    mockBox(el, 30 * 24 + 20);
    rerender(<Harness value={Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n")} />);
    expect(el.style.height).toBe("212px");
    expect(el.style.maxHeight).toBe("212px");
    expect(el.style.overflowY).toBe("auto");

    // Cleared: shrinks back to 1 line (1 * 24 + 20 = 44px)
    mockBox(el, 1 * 24 + 20);
    rerender(<Harness value="" />);
    expect(el.style.height).toBe("44px");
    expect(el.style.overflowY).toBe("hidden");
  });

  it("caps at 10 lines on desktop (md and up)", () => {
    isDesktop = true;
    lineHeight = 22;
    vvHeight = 900;
    const { rerender } = render(<Harness value="" />);
    const el = screen.getByLabelText("Message") as HTMLTextAreaElement;

    mockBox(el, 30 * 22 + 20);
    rerender(<Harness value={Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n")} />);
    // 10 * 22 + 20 = 240px
    expect(el.style.height).toBe("240px");
    expect(el.style.maxHeight).toBe("240px");
    expect(el.style.overflowY).toBe("auto");
  });

  it("never exceeds 40% of the visual viewport height when the keyboard shrinks it", () => {
    vvHeight = 500; // 40% = 200px → floor((200 - 20) / 24) = 7 lines → 188px
    const { rerender } = render(<Harness value="" />);
    const el = screen.getByLabelText("Message") as HTMLTextAreaElement;

    mockBox(el, 30 * 24 + 20);
    rerender(<Harness value={Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n")} />);
    expect(el.style.height).toBe("188px");
    expect(el.style.maxHeight).toBe("188px");
    expect(el.style.overflowY).toBe("auto");

    // Keyboard shrinks visual viewport further: 300px → 40% = 120px → 4 lines → 116px
    act(() => {
      vvHeight = 300;
      for (const cb of vvListeners.get("resize") ?? []) cb(new Event("resize"));
    });
    expect(el.style.height).toBe("116px");
    expect(el.style.maxHeight).toBe("116px");
  });

  it("uses native field-sizing: content when the browser supports it", () => {
    fieldSizingSupported = true;
    const { rerender } = render(<Harness value="" />);
    const el = screen.getByLabelText("Message") as HTMLTextAreaElement;

    mockBox(el, 92, 92);
    rerender(<Harness value={"line 1\nline 2\nline 3"} />);
    expect(el.style.getPropertyValue("field-sizing")).toBe("content");
    expect(el.style.height).toBe("");
    expect(el.style.maxHeight).toBe("212px");
    expect(el.style.overflowY).toBe("hidden");

    mockBox(el, 740, 212);
    rerender(<Harness value={Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n")} />);
    expect(el.style.overflowY).toBe("auto");
  });
});

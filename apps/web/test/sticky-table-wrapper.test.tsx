import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { StickyTableWrapper } from "../src/components/ui/sticky-table-wrapper";

/** jsdom has no layout: give the wrapper and its table the widths a real page would have. */
function renderAt(tableWidth: number, wrapperWidth: number) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(wrapperWidth);
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(tableWidth);
  const { container } = render(
    <StickyTableWrapper>
      <table>
        <thead>
          <tr>
            <th>Head</th>
          </tr>
        </thead>
      </table>
    </StickyTableWrapper>,
  );
  vi.restoreAllMocks();
  return container.firstElementChild as HTMLElement;
}

describe("StickyTableWrapper", () => {
  it("clips and keeps the header sticky while the table fits", () => {
    const wrapper = renderAt(800, 1000);
    expect(wrapper.className).toContain("overflow-x-clip");
    expect(wrapper.className).not.toContain("[&_thead_th]:static!");
  });

  // Inside a scroll container `top: var(--topbar-h)` would push the header down into the table,
  // leaving an empty band above it (the Trades table on desktop).
  it("unsticks the header while the table scrolls sideways", () => {
    const wrapper = renderAt(1200, 1000);
    expect(wrapper.className).toContain("scroll-shadow-x");
    expect(wrapper.className).toContain("[&_thead_th]:static!");
  });
});

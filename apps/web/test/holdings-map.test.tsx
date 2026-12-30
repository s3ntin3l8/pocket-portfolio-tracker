import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { pickerTrigger } from "./picker-helpers";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import type { MapData, MapPosition } from "../src/components/holdings-map/model";

const media = vi.hoisted(() => ({ desktop: true }));
const search = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("@/lib/use-media-query", () => ({ useMediaQuery: () => media.desktop }));
vi.mock("next/navigation", () => ({ useSearchParams: () => search.params }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

import { HoldingsMap } from "../src/components/holdings-map/holdings-map";

const code = { owner: "code-yellow", country: "ink", depot: "code-green" } as const;

const pos = (
  id: string,
  portfolioId: string,
  weight: number,
  extra: Partial<MapPosition> = {},
): MapPosition => ({
  id: `${portfolioId}:${id}`,
  portfolioId,
  instrumentId: id,
  ticker: id.toUpperCase(),
  name: `${id.toUpperCase()} Corp`,
  assetClass: "equity",
  weight,
  value: String(weight),
  quantity: "2",
  unit: "shares",
  price: String(weight / 2),
  priceCurrency: "EUR",
  cash: false,
  shade: {
    unrealizedPnLDisplay: String(weight * 0.1),
    costBasisDisplay: String(weight * 0.9),
    dayChangePct: "-1.2",
    ytdChangePct: null,
  },
  ...extra,
});

const DATA: MapData = {
  currency: "EUR",
  depots: [
    { id: "p1", name: "Big Broker", accountHolderId: "h1", holderName: "Ada", country: "DE", code },
    {
      id: "p2",
      name: "Small Bank",
      accountHolderId: "h2",
      holderName: "Ben",
      country: "ID",
      code: { ...code, owner: "code-blue", country: "code-red" },
    },
  ],
  positions: [
    pos("aaa", "p1", 5000),
    pos("bbb", "p1", 3000),
    pos("ccc", "p1", 2000, { shade: { valuedAtCost: true } }),
    pos("ddd", "p2", 1500),
    {
      ...pos("cash", "p2", 800),
      id: "p2:cash:EUR",
      instrumentId: null,
      ticker: "",
      name: "EUR",
      assetClass: "cash",
      cash: true,
      shade: { cash: true },
    },
  ],
  codePortfolios: [
    { id: "p1", accountHolderId: "h1", country: "DE", accountHolder: "Ada" },
    { id: "p2", accountHolderId: "h2", country: "ID", accountHolder: "Ben" },
  ],
  omitted: 1,
};

function renderMap(data = DATA) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <HoldingsMap data={data} initialSize={{ width: 800, height: 480 }} />
    </NextIntlClientProvider>,
  );
}

const cell = (id: string) => document.querySelector<HTMLButtonElement>(`[data-cell-id="${id}"]`)!;

beforeEach(() => {
  media.desktop = true;
  search.params = new URLSearchParams();
  window.history.replaceState(null, "", "/en/holdings");
});

describe("HoldingsMap", () => {
  it("draws every position as its own cell, named with value and gain on its basis", () => {
    renderMap();
    expect(document.querySelectorAll("[data-cell-id]")).toHaveLength(5);
    expect(cell("p1:aaa")).toHaveAccessibleName("AAA, AAA Corp, €5.0k, +11.1% vs cost");
    expect(cell("p1:ccc")).toHaveAccessibleName(/at cost, no measured gain/);
    expect(cell("p1:ccc").dataset.shade).toBe("unmeasured");
    expect(cell("p2:cash:EUR")).toHaveAccessibleName("Cash, €800, EUR, Small Bank · Ben");
    expect(cell("p2:cash:EUR").dataset.shade).toBe("cash");
    expect(
      screen.getByText(/1 position without an exchange rate is not on the map/),
    ).toBeInTheDocument();
  });

  it("zooms into a group from its name row and back out with Escape", () => {
    renderMap();
    const label = screen.getByRole("button", { name: /^Small Bank, €2.3k, zoom in$/ });
    fireEvent.click(label);
    expect(document.querySelectorAll("[data-group-id]")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /^All, Small Bank, €2.3k, zoom out$/ })).toBe(label);
    expect(screen.getByText("All")).toBeInTheDocument();
    const zoomed = document.querySelector<HTMLElement>("[data-group-id]")!;
    expect([zoomed.style.width, zoomed.style.height]).toEqual(["800px", "480px"]);

    fireEvent.keyDown(label, { key: "Escape" });
    expect(document.querySelectorAll("[data-group-id]")).toHaveLength(2);
  });

  it("resets the zoom when the grouping changes and writes the switches to the URL", () => {
    renderMap();
    fireEvent.click(screen.getByRole("button", { name: /^Big Broker, .*zoom in$/ }));
    const groupBy = document.querySelector('[data-slot="toggle-group"][aria-label="Group by"]');
    expect(groupBy).not.toBeNull();
    expect(pickerTrigger("Group by")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Person" }));
    expect(window.location.search).toBe("?view=person");
    const groups = [...document.querySelectorAll<HTMLElement>("[data-group-id]")].map(
      (g) => g.dataset.groupId,
    );
    expect(groups).toEqual(["person:h1", "person:h2"]);
    // Grouped by person, cells show the depot code; the name row has none.
    expect(cell("p1:aaa").querySelector("[data-token]")).not.toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Today" }));
    expect(window.location.search).toBe("?view=person&basis=day");
    expect(cell("p1:aaa")).toHaveAccessibleName(/−1.2% today/);
    expect(cell("p1:aaa").dataset.shade).toBe("loss-2");
    expect(screen.getByText("Gain today, up to +3.0% and more")).toBeInTheDocument();
  });

  it("starts from the switches in the URL", () => {
    search.params = new URLSearchParams("view=type&basis=ytd");
    renderMap();
    expect(document.querySelector("[data-group-id]")?.getAttribute("data-group-id")).toBe(
      "type:equity",
    );
    expect(cell("p1:aaa")).toHaveAccessibleName(/no figure this year/);
  });

  it("previews on focus, pins on click and announces only the pin and release", () => {
    renderMap();
    const strip = () => screen.getByTestId("map-strip");
    const live = screen.getByTestId("map-announce");
    expect(strip()).toHaveTextContent("Select a position on the map");

    act(() => cell("p1:bbb").focus());
    expect(strip()).toHaveTextContent("BBB · BBB Corp");
    expect(live).toHaveTextContent("");

    fireEvent.click(cell("p1:bbb"));
    expect(cell("p1:bbb")).toHaveAttribute("aria-pressed", "true");
    expect(live).toHaveTextContent("Pinned: BBB, BBB Corp");
    expect(within(strip()).getByRole("link", { name: "Open position" })).toHaveAttribute(
      "href",
      "/instruments/bbb",
    );

    // Pinned: hovering another cell does not replace it.
    fireEvent.pointerEnter(cell("p1:aaa"), { pointerType: "mouse" });
    expect(strip()).toHaveTextContent("BBB · BBB Corp");

    fireEvent.click(cell("p1:bbb"));
    expect(live).toHaveTextContent("Released: BBB, BBB Corp");
    expect(cell("p1:bbb")).toHaveAttribute("aria-pressed", "false");
  });

  it("releases a pin with Escape", () => {
    renderMap();
    fireEvent.click(cell("p1:aaa"));
    fireEvent.keyDown(cell("p1:aaa"), { key: "Escape" });
    expect(cell("p1:aaa")).toHaveAttribute("aria-pressed", "false");
  });

  it("moves between the cells of a group with the arrow keys, one tab stop per group", () => {
    renderMap();
    const tabbable = [...document.querySelectorAll<HTMLElement>("[data-cell-id]")].filter(
      (c) => c.tabIndex === 0,
    );
    expect(tabbable.map((c) => c.dataset.cellId)).toEqual(["p1:aaa", "p2:ddd"]);
    act(() => cell("p1:aaa").focus());
    fireEvent.keyDown(cell("p1:aaa"), { key: "End" });
    expect(document.activeElement).toBe(cell("p1:ccc"));
    expect(cell("p1:ccc").tabIndex).toBe(0);
    expect(cell("p1:aaa").tabIndex).toBe(-1);
    fireEvent.keyDown(cell("p1:ccc"), { key: "Home" });
    expect(document.activeElement).toBe(cell("p1:aaa"));
  });

  it("zooms when a group is a sliver and the click comes from a pointer", () => {
    const sliver: MapData = {
      ...DATA,
      positions: [...DATA.positions.slice(0, 4), { ...pos("tiny", "p2", 40) }],
    };
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <HoldingsMap data={sliver} initialSize={{ width: 300, height: 480 }} />
      </NextIntlClientProvider>,
    );
    const small = [...document.querySelectorAll<HTMLElement>("[data-group-id]")].find(
      (g) => g.dataset.groupId === "depot:p2",
    )!;
    const target = small.querySelector<HTMLButtonElement>("[data-cell-id]")!;
    if (Math.min(parseFloat(small.style.width), parseFloat(small.style.height)) < 88) {
      fireEvent.click(target, { detail: 1 });
      expect(document.querySelectorAll("[data-group-id]")).toHaveLength(1);
    } else {
      fireEvent.click(target, { detail: 1 });
      expect(target).toHaveAttribute("aria-pressed", "true");
    }
  });

  it("opens a card beside a tapped cell on a phone, closed by Escape", () => {
    media.desktop = false;
    renderMap();
    fireEvent.click(cell("p1:aaa"));
    const card = screen.getByTestId("map-card");
    expect(card).toHaveTextContent("AAA · AAA Corp");
    expect(within(card).getByRole("link", { name: "Open position" })).toBeInTheDocument();
    fireEvent.keyDown(cell("p1:aaa"), { key: "Escape" });
    expect(screen.queryByTestId("map-card")).toBeNull();

    fireEvent.click(cell("p2:cash:EUR"));
    const cashCard = screen.getByTestId("map-card");
    // Said once, beside the value; a cash card has no quantity line.
    expect(cashCard.textContent!.match(/Cash balance/g)).toHaveLength(1);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId("map-card")).toBeNull();
  });

  it("says 'not to scale' on a small group drawn larger than its share", () => {
    const tiny: MapData = {
      ...DATA,
      positions: [...DATA.positions.slice(0, 3), pos("ddd", "p2", 5)],
    };
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <HoldingsMap data={tiny} initialSize={{ width: 300, height: 480 }} />
      </NextIntlClientProvider>,
    );
    const group = document.querySelector<HTMLElement>('[data-group-id="depot:p2"]')!;
    expect(group.dataset.approximate).toBe("true");
    const label = screen.getByRole("button", { name: /^Small Bank, .*zoom in, not to scale/ });
    expect(label).toHaveAttribute("title", expect.stringContaining("not to scale"));
    // An own row is shorter than 88px, so a pointer click anywhere in it zooms.
    fireEvent.click(group.querySelector("[data-cell-id]")!, { detail: 1 });
    expect(document.querySelectorAll("[data-group-id]")).toHaveLength(1);
  });

  it("shows an unpriced position's quantity and the At cost tag, never 'Cash balance'", () => {
    const atCost: MapData = {
      ...DATA,
      positions: DATA.positions.map((p) =>
        p.id === "p1:ccc" ? { ...p, price: null, shade: { valuedAtCost: true } } : p,
      ),
    };
    const { unmount } = renderMap(atCost);
    act(() => cell("p1:ccc").focus());
    const strip = screen.getByTestId("map-strip");
    expect(strip).toHaveTextContent("Quantity × price2At cost");
    expect(strip).not.toHaveTextContent("Cash balance");
    unmount();

    media.desktop = false;
    renderMap(atCost);
    fireEvent.click(cell("p1:ccc"));
    const card = screen.getByTestId("map-card");
    expect(card).toHaveTextContent("At cost");
    expect(card).not.toHaveTextContent("Cash balance");
  });

  it("shows the missing-value dash when an unpriced position has no quantity either", () => {
    renderMap({
      ...DATA,
      positions: DATA.positions.map((p) =>
        p.id === "p1:ccc"
          ? { ...p, price: null, quantity: null, shade: { valuedAtCost: true } }
          : p,
      ),
    });
    act(() => cell("p1:ccc").focus());
    expect(screen.getByTestId("map-strip")).toHaveTextContent("Quantity × price—At cost");
  });

  it("moves focus into the phone card and back to the cell when it closes", () => {
    media.desktop = false;
    renderMap();
    fireEvent.click(cell("p1:aaa"));
    const close = within(screen.getByTestId("map-card")).getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);

    fireEvent.keyDown(close, { key: "Escape" });
    expect(screen.queryByTestId("map-card")).toBeNull();
    expect(document.activeElement).toBe(cell("p1:aaa"));

    fireEvent.click(cell("p1:bbb"));
    fireEvent.click(within(screen.getByTestId("map-card")).getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("map-card")).toBeNull();
    expect(document.activeElement).toBe(cell("p1:bbb"));
  });

  it("is a slim band with one or two positions and renders nothing without any", () => {
    const { unmount } = renderMap({ ...DATA, positions: DATA.positions.slice(0, 1), omitted: 0 });
    expect(screen.getByTestId("holdings-map-box").className).toContain("h-40");
    unmount();
    const { container } = renderMap({ ...DATA, positions: [], omitted: 0 });
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ["scope=h%3AX", "/instruments/aaa?scope=h%3AX"],
    ["", "/instruments/aaa"],
  ])("keeps the URL scope on the Open link (query '%s')", (query, href) => {
    search.params = new URLSearchParams(query);
    renderMap();
    act(() => cell("p1:aaa").focus());
    expect(
      within(screen.getByTestId("map-strip")).getByRole("link", { name: "Open position" }),
    ).toHaveAttribute("href", href);
    search.params = new URLSearchParams();
  });
});

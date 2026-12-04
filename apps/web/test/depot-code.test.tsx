import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import { DepotCode, DepotCodeLegend, DepotOwnerLine } from "../src/components/depot-code";
import { depotCode } from "../src/lib/holdings-map/depot-code";

const PORTFOLIOS = [
  { id: "p1", accountHolderId: "h1", accountHolder: "Alex", country: "DE" },
  { id: "p2", accountHolderId: "h2", accountHolder: "Sam", country: "ID" },
  { id: "p3", accountHolderId: null, accountHolder: null, country: null },
];

const wrap = (node: React.ReactNode, locale: "en" | "id" = "en") => (
  <NextIntlClientProvider locale={locale} messages={locale === "en" ? messages : idMessages}>
    {node}
  </NextIntlClientProvider>
);

const tokens = (el: Element) =>
  [...el.querySelectorAll("[data-token]")].map((b) => b.getAttribute("data-token"));

describe("DepotCode", () => {
  it("renders the owner, country and depot blocks in order, hidden from assistive tech", () => {
    const code = depotCode(PORTFOLIOS[1]!, PORTFOLIOS);
    const { container } = render(<DepotCode code={code} />);
    const root = container.firstElementChild!;
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(tokens(root)).toEqual([code.owner, code.country, code.depot]);
    expect(root.querySelector('[data-token="code-blue"]')!.className).toContain("bg-code-blue");
    expect(root.querySelector('[data-token="code-red"]')!.className).toContain("bg-code-red");
    expect(root.className).toContain("w-[25px]");
  });

  it("draws the ink block with the foreground and has a small size", () => {
    const { container } = render(
      <DepotCode code={{ owner: "code-yellow", country: "ink", depot: "code-grey" }} size="sm" />,
    );
    const root = container.firstElementChild!;
    expect(root.querySelector('[data-token="ink"]')!.className).toContain("bg-foreground");
    expect(root.className).toContain("w-[14px]");
  });
});

describe("DepotCodeLegend", () => {
  it("lists every owner and country with its own block lit and the others unlit", () => {
    render(wrap(<DepotCodeLegend portfolios={PORTFOLIOS} />));
    const list = screen.getByRole("list", { name: "Depot code" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "Alex",
      "Sam",
      "No owner",
      "Germany",
      "Indonesia",
      "No country",
    ]);
    expect(tokens(items[0]!)).toEqual(["code-yellow", "unlit", "unlit"]);
    expect(tokens(items[1]!)).toEqual(["code-blue", "unlit", "unlit"]);
    expect(tokens(items[2]!)).toEqual(["code-orange", "unlit", "unlit"]);
    expect(tokens(items[3]!)).toEqual(["unlit", "ink", "unlit"]);
    expect(tokens(items[4]!)).toEqual(["unlit", "code-red", "unlit"]);
    expect(tokens(items[5]!)).toEqual(["unlit", "code-blue", "unlit"]);
  });

  it("matches the blocks depotCode gives each depot", () => {
    render(wrap(<DepotCodeLegend portfolios={PORTFOLIOS} />));
    const items = screen.getAllByRole("listitem");
    const code = depotCode(PORTFOLIOS[0]!, PORTFOLIOS);
    expect(tokens(items[0]!)[0]).toBe(code.owner);
    expect(tokens(items[3]!)[1]).toBe(code.country);
  });

  it("speaks Indonesian", () => {
    render(wrap(<DepotCodeLegend portfolios={PORTFOLIOS} />, "id"));
    const list = screen.getByRole("list", { name: "Kode depot" });
    expect(within(list).getByText("Tanpa pemilik")).toBeTruthy();
    expect(within(list).getByText("Tanpa negara")).toBeTruthy();
    expect(within(list).getByText("Jerman")).toBeTruthy();
  });

  it("falls back to 'No owner' for a holder without a name", () => {
    render(
      wrap(
        <DepotCodeLegend
          portfolios={[{ id: "p1", accountHolderId: "h1", accountHolder: null, country: "DE" }]}
        />,
      ),
    );
    expect(screen.getAllByRole("listitem")[0]!.textContent).toBe("No owner");
  });
});

describe("DepotCodeLegend in a narrower scope", () => {
  it("lists only the owners and countries in view, each with its block from the full list", () => {
    // One person's scope: only Sam's depot is shown. Over the full list Sam is the second owner
    // (blue) and Indonesia the second country (red), as on Sam's depot code; computed over the
    // shown depot alone both would be the first block (yellow, ink).
    render(wrap(<DepotCodeLegend portfolios={PORTFOLIOS} shown={["p2"]} />));
    const items = within(screen.getByRole("list", { name: "Depot code" })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["Sam", "Indonesia"]);
    const code = depotCode(PORTFOLIOS[1]!, PORTFOLIOS);
    expect(tokens(items[0]!)).toEqual([code.owner, "unlit", "unlit"]);
    expect(tokens(items[1]!)).toEqual(["unlit", code.country, "unlit"]);
    expect(code.owner).toBe("code-blue");
  });
});

describe("DepotOwnerLine", () => {
  it("prints owner and country, with fallbacks when either is missing", () => {
    const { container, rerender } = render(
      wrap(<DepotOwnerLine depot={{ accountHolder: "Alex", country: "DE" }} />),
    );
    expect(container.textContent).toBe("Alex · Germany");
    rerender(wrap(<DepotOwnerLine depot={{ accountHolder: null, country: null }} />));
    expect(container.textContent).toBe(
      `${messages.DepotCode.noOwner} · ${messages.DepotCode.noCountry}`,
    );
  });
});

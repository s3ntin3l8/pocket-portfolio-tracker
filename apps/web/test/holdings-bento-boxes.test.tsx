import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import type { NetWorth } from "@portfolio/api-client";
import type { DepotGroup, PersonSummary } from "../src/lib/holdings-bento";

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    className,
  }: {
    href: string | { pathname: string; query: Record<string, string> };
    children: React.ReactNode;
    className?: string;
  }) => (
    <a
      href={typeof href === "string" ? href : `${href.pathname}?${new URLSearchParams(href.query)}`}
      className={className}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/components/scope-link", () => ({
  ScopeLink: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { HouseholdTotalBox } from "../src/components/holdings/household-total-box";
import { PeopleBox } from "../src/components/holdings/people-box";
import { RankedDepotsBox } from "../src/components/holdings/ranked-depots-box";
import { ShareListBox } from "../src/components/holdings/share-list-box";
import { AttentionRow } from "../src/components/holdings/needs-attention";

const wrap = (node: React.ReactNode, locale: "en" | "id" = "en") =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? messages : idMessages}>
      {node}
    </NextIntlClientProvider>,
  );

const SUMMARY = {
  netWorth: "29872.54",
  displayCurrency: "EUR",
  totalCost: "20000",
  totalMarketValue: "25000",
  totalUnrealizedPnL: "3918.20",
  totalDayChange: "-250",
  holdings: [],
  gain: {
    displayCurrency: "EUR",
    boundary: "outside",
    value: "29872.54",
    costOfOpen: "20000",
    netContributed: "21000",
    unrealized: "3918.20",
    realized: "120",
    income: "75.5",
  },
} as unknown as NetWorth;

describe("HouseholdTotalBox", () => {
  it("prints the hero total, the gain with its basis, today's move, the counts and the country split", () => {
    wrap(
      <HouseholdTotalBox
        summary={SUMMARY}
        title="Household total"
        counts={{ people: 2, depots: 5, positions: 14 }}
        countries={[
          { country: "DE", value: "21339.54", share: 71.4 },
          { country: "ID", value: "8533", share: 28.6 },
        ]}
      />,
    );
    const box = screen.getByRole("region", { name: "Household total" });
    expect(box).toHaveTextContent("€29,872.54");
    expect(box).toHaveTextContent("+€3,918.20");
    expect(box).toHaveTextContent("+19.59%");
    expect(box).toHaveTextContent("vs cost of holdings");
    expect(
      screen.getByRole("button", { name: "How is this gain calculated?" }),
    ).toBeInTheDocument();
    // -250 over the prior close's book value (25,000 + 250).
    expect(box).toHaveTextContent("-€250.00-0.99%today");
    expect(box).toHaveTextContent("2 people · 5 depots · 14 positions");
    expect(box).toHaveTextContent("Germany€21,339.5471.4%");
    expect(box).toHaveTextContent("Indonesia€8,533.0028.6%");
    expect(screen.getByTestId("share-bar").children).toHaveLength(2);
  });

  it("omits the percentages without a base, the counts off the household and a one-country split", () => {
    wrap(
      <HouseholdTotalBox
        summary={{
          ...SUMMARY,
          totalCost: "0",
          totalMarketValue: "0",
          totalDayChange: "0",
          gain: undefined,
        }}
        title="Total"
        countries={[{ country: "DE", value: "1", share: 100 }]}
      />,
    );
    const box = screen.getByRole("region", { name: "Total" });
    expect(box).not.toHaveTextContent("%");
    expect(box).not.toHaveTextContent("depots");
    expect(screen.queryByTestId("share-bar")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("opens the explainer from one button beside the basis label, an icon on phones", () => {
    wrap(<HouseholdTotalBox summary={SUMMARY} title="Household total" countries={[]} />);
    const button = screen.getByRole("button", { name: "How is this gain calculated?" });
    expect(button).toHaveAttribute("aria-label", "How is this gain calculated?");
    expect(button).toHaveClass("max-tab:size-hit");
    expect(screen.getByText("How is this gain calculated?")).toHaveClass("max-tab:hidden");
    expect(button.previousElementSibling).toHaveTextContent(/^vs cost of holdings$/);
    fireEvent.click(button);
    expect(
      screen.getByRole("dialog", { name: "How the gain figures are calculated" }),
    ).toBeInTheDocument();
  });

  it.each(["Depot total", "Person total", "Household total"])(
    "hides the heading on phones but still names the region %s",
    (title) => {
      wrap(<HouseholdTotalBox summary={SUMMARY} title={title} countries={[]} />);
      const box = screen.getByRole("region", { name: title });
      expect(within(box).getByRole("heading", { level: 2, name: title })).toHaveClass(
        "max-tab:sr-only",
      );
    },
  );
});

const PEOPLE: PersonSummary[] = [
  {
    accountHolderId: "h1",
    name: "Alex",
    value: "25863.47",
    share: 86.6,
    depotCount: 5,
    onlyPortfolioId: null,
    countries: [
      { country: "DE", value: "19792.97", share: 76.5 },
      { country: "ID", value: "6070.50", share: 23.5 },
    ],
  },
  {
    accountHolderId: "h2",
    name: "Sam",
    value: "4009.07",
    share: 13.4,
    depotCount: 1,
    onlyPortfolioId: "kid",
    countries: [{ country: "DE", value: "4009.07", share: 100 }],
  },
  {
    accountHolderId: null,
    name: null,
    value: "10",
    share: null,
    depotCount: 1,
    onlyPortfolioId: null,
    countries: [],
  },
];

describe("PeopleBox", () => {
  it("lists each person with total, depots, share and country split, linking to their scope", () => {
    wrap(<PeopleBox people={PEOPLE} currency="EUR" />);
    const links = screen.getAllByRole("link");
    expect(links[0]).toHaveAttribute("href", "/holdings?scope=h%3Ah1");
    expect(links[0]).toHaveTextContent("Alex€25,863.475 depots86.6%");
    expect(links[0]).toHaveTextContent("Germany €19,792.97");
    // A holder with one depot opens that depot: a holder scope needs two.
    expect(links[1]).toHaveAttribute("href", "/holdings?scope=p%3Akid");
    expect(links).toHaveLength(2);
    expect(screen.getByText("No owner")).toBeInTheDocument();
  });
});

const DEPOTS: DepotGroup[] = [
  {
    portfolioId: "tr",
    name: "Trade Republic",
    accountHolderId: "h1",
    accountHolder: "Alex",
    country: "DE",
    code: { owner: "code-yellow", country: "ink", depot: "code-green" },
    value: "8000",
    share: 80,
    rows: [],
    positionCount: 3,
  },
  {
    portfolioId: "sb",
    name: "Stockbit",
    accountHolderId: "h1",
    accountHolder: "Alex",
    country: "ID",
    code: { owner: "code-yellow", country: "code-red", depot: "code-green" },
    value: "2000",
    share: null,
    rows: [],
    positionCount: 1,
  },
];

describe("RankedDepotsBox", () => {
  it("ranks depots with code, owner and country, value, share and a bar against the largest", () => {
    const { container } = wrap(
      <RankedDepotsBox depots={DEPOTS} currency="EUR" needsRenewPortfolioId="tr" />,
    );
    const box = screen.getByRole("region", { name: "Depots by value" });
    expect(box).toHaveTextContent("2 depots");
    const items = within(box).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent(
      "1Trade RepublicAlex · GermanyLogin expired, syncing paused€8,000.0080.0%",
    );
    expect(items[1]).toHaveTextContent("2StockbitAlex · Indonesia1 position€2,000.00—");
    expect(within(items[0]!).getByRole("link")).toHaveAttribute("href", "#depot-tr");
    expect(items).toHaveLength(2);
    const bars = container.querySelectorAll<HTMLElement>("li a > span:last-child i");
    expect([...bars].map((b) => b.style.width)).toEqual(["100%", "25%"]);
  });
});

describe("RankedDepotsBox notes", () => {
  it("still says when a depot has no country", () => {
    wrap(<RankedDepotsBox currency="EUR" depots={[{ ...DEPOTS[0]!, country: null }]} />);
    expect(screen.getByText(/Alex · No country/)).toBeInTheDocument();
  });

  it("calls a depot holding only cash 'Cash only', not '0 positions'", () => {
    wrap(
      <RankedDepotsBox
        currency="EUR"
        depots={[
          {
            ...DEPOTS[0]!,
            positionCount: 0,
            rows: [{ kind: "cash", key: "tr:cash:EUR", currency: "EUR", value: "1", share: 1 }],
          },
        ]}
      />,
    );
    expect(screen.getByText("Cash only")).toBeInTheDocument();
  });
});

describe("ShareListBox", () => {
  it("prints each entry's value and share under an ink bar", () => {
    wrap(
      <ShareListBox
        title="Currencies"
        currency="EUR"
        rows={[
          { key: "EUR", label: "EUR", value: "18225.39", pct: 61 },
          { key: "IDR", label: "IDR", value: 8533, pct: 28.6 },
        ]}
      />,
    );
    const box = screen.getByRole("region", { name: "Currencies" });
    expect(
      within(box)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["EUR€18,225.3961.0%", "IDR€8,533.0028.6%"]);
    expect(box).not.toHaveTextContent("at cost");
    const segments = [...screen.getByTestId("share-bar").children] as HTMLElement[];
    expect(segments.map((s) => s.style.opacity)).toEqual(["1", "0.75"]);
  });
});

describe("ShareListBox at cost", () => {
  it("says how much of an entry is valued at cost", () => {
    wrap(
      <ShareListBox
        title="Asset types"
        currency="EUR"
        rows={[
          { key: "bond", label: "Bonds", value: "600", pct: 60, atCost: "500" },
          { key: "equity", label: "Stocks", value: "400", pct: 40 },
        ]}
      />,
    );
    expect(screen.getByText("€500.00 of it valued at cost")).toBeInTheDocument();
    expect(screen.getAllByText(/valued at cost/)).toHaveLength(1);
  });
});

describe("AttentionRow", () => {
  it("has a title, a detail and exactly one action", () => {
    wrap(
      <AttentionRow
        title="1 holding at cost"
        detail="No market price"
        action={{ href: "/holdings?filter=at-cost#positions", label: "Show" }}
      />,
    );
    expect(screen.getByText("No market price")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Show" })).toHaveAttribute(
      "href",
      "/holdings?filter=at-cost#positions",
    );
  });

  // Phone: the title has the whole row; the controls sit under the text, not beside it.
  it("is a flex row only from tab:, so the controls wrap under the title on a phone", () => {
    wrap(
      <AttentionRow
        title="Cash doesn't reconcile"
        action={{ href: "/settings", label: "Review" }}
        dismiss={<button type="button">Hide</button>}
      />,
    );
    const title = screen.getByText("Cash doesn't reconcile");
    const controls = screen.getByRole("button", { name: "Hide" }).parentElement!;
    const row = controls.parentElement!;
    expect(title.parentElement!.parentElement).toBe(row);
    const classes = row.className.split(" ");
    expect(classes).toContain("tab:flex");
    expect(classes).not.toContain("flex");
    expect(title.parentElement!.className.split(" ")).toContain("block");
    expect(controls).toContainElement(screen.getByRole("link", { name: "Review" }));
  });
});

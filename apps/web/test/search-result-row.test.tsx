import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { KNOWN_MARKETS } from "@portfolio/market-data";
import type { Instrument, InstrumentSearchResult } from "@portfolio/api-client";
import { ResultRow } from "../src/components/add-transaction-form/result-row";
import {
  RecordCorporateActionForm,
  type RecordCorpActionClient,
} from "../src/components/record-corporate-action-form";
import en from "../messages/en.json";
import id from "../messages/id.json";

const wrap = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="en" messages={en}>
    {ui}
  </NextIntlClientProvider>
);

const item = {
  symbol: "VWCE",
  name: "Vanguard FTSE All-World",
  market: "MIL",
  assetClass: "etf" as const,
  currency: "EUR",
};
const code = { owner: "ink", country: "code-blue", depot: "code-red" } as const;
const depot = (depotId: string, name: string, holder: string, coded = true) => ({
  id: depotId,
  name,
  brokerage: null,
  accountHolder: holder,
  ...(coded ? { depotCode: code } : {}),
});

function renderRow(options: ReturnType<typeof depot>[], market = item.market) {
  render(
    wrap(
      <ul>
        <ResultRow
          item={{ ...item, market }}
          isin="IE00BK5BQT80"
          depots={options.map((o) => ({ id: o.id, name: o.name }))}
          depotOptions={options}
          onPick={() => {}}
        />
      </ul>,
    ),
  );
  return screen.getByRole("button");
}

describe("ResultRow depots", () => {
  const long = depot("p1", "Long Term Savings Depot", "Sample Investor");

  it("gives the first depot's name room and shows a further one as its mark only", () => {
    const row = renderRow([long, depot("p2", "Second Brokerage Depot", "Sample Child")]);
    const first = within(row).getByText("Long Term Savings Depot");
    expect(first.style.minWidth).toBe("13ch");
    expect(first).toHaveClass("truncate");
    // The second name is for screen readers only; its mark stands for it.
    expect(within(row).getByText("Second Brokerage Depot Sample Child")).toHaveClass("sr-only");
    expect(row.querySelectorAll('[data-token="ink"]')).toHaveLength(2);
    expect(row).not.toHaveTextContent("+1");
    expect(row).toHaveAccessibleName(
      /Long Term Savings Depot Sample Investor Second Brokerage Depot Sample Child .*Milan · IE00BK5BQT80 EUR/u,
    );
  });

  it("never truncates a short first name", () => {
    const row = renderRow([depot("p1", "Main", "Sample Investor")]);
    expect(within(row).getByText("Main")).toHaveClass("shrink-0");
  });

  it("counts further depots when there are more than two", () => {
    const row = renderRow([
      long,
      depot("p2", "Two", "A"),
      depot("p3", "Three", "B"),
      depot("p4", "Four", "C"),
    ]);
    expect(row).toHaveTextContent("+3");
    expect(row.querySelectorAll('[data-token="ink"]')).toHaveLength(1);
    expect(row).toHaveAccessibleName(/Two A Three B Four C/u);
  });

  it("counts a further depot that has no mark", () => {
    const row = renderRow([long, depot("p2", "Two", "A", false)]);
    expect(row).toHaveTextContent("+1");
  });

  it("leaves no dot behind for a listing without a market", () => {
    const row = renderRow([], "");
    expect(row).toHaveTextContent("IE00BK5BQT80");
    expect(row).not.toHaveTextContent("·");
  });

  it("shows a code without a label as it is", () => {
    expect(renderRow([long], "NEWEX")).toHaveTextContent("NEWEX · IE00BK5BQT80");
  });
});

describe("market labels", () => {
  it.each([
    ["en", en.Market],
    ["id", id.Market],
  ])("%s names every internal market, each differently", (_, labels) => {
    for (const market of KNOWN_MARKETS) expect(labels).toHaveProperty(market);
    const names = Object.values(labels);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("the event form's instrument search", () => {
  const saved = (instrumentId: string, market: string): Instrument => ({
    id: instrumentId,
    isin: "IE00BK5BQT80",
    wkn: null,
    symbol: "VWCE",
    market,
    assetClass: "etf",
    unit: "shares",
    currency: "EUR",
    name: "Vanguard FTSE All-World",
  });
  const found = (market: string, source: string): InstrumentSearchResult => ({
    symbol: "VWCE",
    name: "Vanguard FTSE All-World",
    market,
    assetClass: "etf",
    currency: "EUR",
    isin: "IE00BK5BQT80",
    source,
  });

  const client = (over: Partial<RecordCorpActionClient>) =>
    ({
      searchInstruments: vi.fn(async () => []),
      lookupInstruments: vi.fn(async () => []),
      createCorporateAction: vi.fn(),
      createMerger: vi.fn(),
      ...over,
    }) as unknown as RecordCorpActionClient;

  const search = (c: RecordCorpActionClient) => {
    render(wrap(<RecordCorporateActionForm client={c} onPortfolioChange={() => {}} isAdmin />));
    fireEvent.change(screen.getByRole("textbox", { name: en.CorpAction.search }), {
      target: { value: "vwce" },
    });
  };

  it("tells two listings of a symbol apart and shows an exact duplicate once", async () => {
    search(
      client({
        searchInstruments: vi.fn(async () => [saved("i1", "XETRA")]),
        lookupInstruments: vi.fn(async () => [
          found("XETRA", "eodhd"),
          found("MIL", "yahoo"),
          found("MIL", "justetf"),
        ]),
      }),
    );
    const group = await screen.findByRole(
      "group",
      { name: en.CorpAction.discoveredResults },
      { timeout: 3000 },
    );
    expect(within(group).getAllByRole("button")).toHaveLength(1);
    expect(within(group).getByRole("button")).toHaveTextContent("Milan · IE00BK5BQT80");
    const savedGroup = screen.getByRole("group", { name: en.CorpAction.savedResults });
    expect(within(savedGroup).getByRole("button")).toHaveTextContent("Xetra · IE00BK5BQT80");
    expect(screen.getAllByRole("button", { name: /VWCE/u })).toHaveLength(2);
  });

  it("takes the saved listing on the picked row's market", async () => {
    search(
      client({
        // The first search finds nothing; resolving the picked ISIN finds both listings.
        searchInstruments: vi.fn(async (q?: string) =>
          q === "vwce" ? [] : [saved("i1", "XETRA"), saved("i2", "MIL")],
        ),
        lookupInstruments: vi.fn(async () => [found("MIL", "yahoo")]),
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /Milan/u }, { timeout: 3000 }));
    expect(await screen.findByText("Milan · IE00BK5BQT80 · EUR")).toBeInTheDocument();
  });
});

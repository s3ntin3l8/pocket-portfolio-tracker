import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { TaxYearSummary, Transaction, YearLedger } from "@portfolio/api-client";
import messages from "../messages/en.json";
import { followHistory } from "./url-search-params-utils";

vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  ...(await import("./url-search-params-utils")).navigationHooks,
}));

const listNetworthTransactionsByIds = vi.fn();
const apiClient = { listNetworthTransactionsByIds };
vi.mock("@/lib/api", () => ({ useApiClient: () => apiClient }));

import {
  ForeignTaxByCountry,
  WithheldByKind,
  countryName,
  ownValue,
} from "../src/components/reports/tax/tax-withheld";
import {
  IDS_BATCH,
  TaxTransactionsList,
  idBatches,
} from "../src/components/reports/tax/tax-transactions-list";
import { TaxByYear } from "../src/components/reports/tax/tax-by-year";

const d = messages.Tax.drill;

function wrap(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const tx = (id: string, over: Partial<Transaction> = {}): Transaction =>
  ({
    id,
    portfolioId: "p1",
    instrumentId: "i1",
    type: "dividend",
    quantity: "0",
    price: "10",
    tax: "1.50",
    currency: "EUR",
    executedAt: "2026-03-14T09:00:00.000Z",
    description: null,
    instrument: { symbol: `SYM-${id}` },
    ...over,
  }) as unknown as Transaction;

let stopFollowing: () => void;
beforeEach(() => {
  stopFollowing = followHistory("/en/tax");
  listNetworthTransactionsByIds.mockReset();
  listNetworthTransactionsByIds.mockImplementation(async (ids: string[]) =>
    ids.map((id) => tx(id)),
  );
});
afterEach(() => stopFollowing());

const withheld: TaxYearSummary["withheld"] = {
  kapitalertragsteuer: "9.86",
  solidaritaetszuschlag: "0.54",
  kirchensteuer: "0.00",
  quellensteuer: "4.04",
  notItemised: "19.50",
  total: "33.94",
  transactions: { itemised: 9, notItemised: 6 },
  transactionIds: {
    kapitalertragsteuer: ["k1", "k2"],
    solidaritaetszuschlag: ["k1"],
    kirchensteuer: [],
    quellensteuer: ["q1"],
    notItemised: ["n1", "n2", "n3", "n4", "n5", "n6"],
  },
};

describe("WithheldByKind", () => {
  it("lists every kind with its amount and the total; kinds without payments aren't links", () => {
    wrap(<WithheldByKind withheld={withheld} currency="EUR" year={2025} holderKey="h1" />);
    const box = screen.getByRole("region", { name: d.withheldTitle });
    expect(within(box).getByText("€9.86")).toBeInTheDocument();
    expect(within(box).getByText("€33.94")).toBeInTheDocument();
    expect(within(box).getByRole("link", { name: /Kapitalertragsteuer/ })).toBeInTheDocument();
    expect(within(box).queryByRole("link", { name: /Kirchensteuer/ })).toBeNull();
    expect(within(box).getByText("Kirchensteuer")).toBeInTheDocument();
    expect(within(box).getByRole("note")).toHaveTextContent(
      "6 transactions have no tax breakdown, only one withheld amount. 9 have one from a broker document.",
    );
  });

  it("opens a kind's payments in the overlay, read by id from the transaction list", async () => {
    wrap(<WithheldByKind withheld={withheld} currency="EUR" year={2025} holderKey="h1" />);
    fireEvent.click(screen.getByRole("link", { name: /Kapitalertragsteuer/ }));
    expect(new URLSearchParams(window.location.search).get("wh")).toBe("h1~kapitalertragsteuer");
    const dialog = await screen.findByRole("dialog", { name: "Kapitalertragsteuer" });
    await waitFor(() => expect(within(dialog).getByText("SYM-k1")).toBeInTheDocument());
    expect(within(dialog).getByText("SYM-k2")).toBeInTheDocument();
    expect(within(dialog).getByText("2 payments")).toBeInTheDocument();
    expect(within(dialog).getAllByText("€1.50")).toHaveLength(2);
    expect(listNetworthTransactionsByIds).toHaveBeenCalledWith(["k1", "k2"]);
  });

  it("keeps another holder's kind, or an unknown kind, closed", () => {
    window.history.replaceState(null, "", "/en/tax?wh=h2~kapitalertragsteuer");
    wrap(<WithheldByKind withheld={withheld} currency="EUR" year={2025} holderKey="h1" />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says so when every transaction has a breakdown", () => {
    wrap(
      <WithheldByKind
        withheld={{
          ...withheld,
          notItemised: "0.00",
          transactions: { itemised: 2, notItemised: 0 },
        }}
        currency="EUR"
        year={2025}
        holderKey="h1"
      />,
    );
    expect(screen.queryByRole("note")).toBeNull();
    expect(
      screen.getByText("All 2 transactions have a tax breakdown from a broker document."),
    ).toBeInTheDocument();
  });
});

const zero = {
  withheld: "0.00",
  creditableBeforeCap: "0.00",
  credited: "0.00",
  notCreditable: "0.00",
};
const foreignTax: TaxYearSummary["foreignTax"] = {
  withheld: "20.42",
  creditableBeforeCap: "20.42",
  credited: "0.00",
  notCreditable: "20.42",
  byCountry: [
    {
      ...zero,
      country: "US",
      withheld: "2.84",
      creditableBeforeCap: "2.84",
      notCreditable: "2.84",
      transactionIds: ["u1"],
    },
    {
      ...zero,
      country: null,
      withheld: "1.20",
      creditableBeforeCap: "1.20",
      notCreditable: "1.20",
      transactionIds: ["x1"],
    },
  ],
  bankCredited: { status: "unavailable", reason: "not_in_source_documents" },
};

describe("ForeignTaxByCountry", () => {
  it("names each country, the unknown bucket last, and says the bank's credit is not known", () => {
    wrap(<ForeignTaxByCountry foreignTax={foreignTax} currency="EUR" year={2025} holderKey="h1" />);
    const links = screen.getAllByRole("link");
    expect(links[0]).toHaveTextContent("United States");
    expect(links[1]).toHaveTextContent("Country unknown");
    expect(screen.getByTestId("bank-credited")).toHaveTextContent(`${d.bankCredited}${d.notKnown}`);
    expect(screen.getByText(d.bankCreditedWhy)).toBeInTheDocument();
  });

  it("opens a country's figures and payments in the overlay (?cty=)", async () => {
    wrap(<ForeignTaxByCountry foreignTax={foreignTax} currency="EUR" year={2025} holderKey="h1" />);
    fireEvent.click(screen.getByRole("link", { name: /Country unknown/ }));
    expect(new URLSearchParams(window.location.search).get("cty")).toBe("h1~unknown");
    const dialog = await screen.findByRole("dialog", { name: "Country unknown" });
    expect(within(dialog).getByText(d.countryUnknownWhy)).toBeInTheDocument();
    expect(within(dialog).getByText(d.notCredited)).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByText("SYM-x1")).toBeInTheDocument());
  });

  it("says when no foreign tax was withheld, and still says the bank credit is not known", () => {
    wrap(
      <ForeignTaxByCountry
        foreignTax={{ ...foreignTax, ...zero, byCountry: [] }}
        currency="EUR"
        year={2025}
        holderKey="h1"
      />,
    );
    expect(screen.getByText("No foreign tax withheld in 2025.")).toBeInTheDocument();
    expect(screen.getByTestId("bank-credited")).toHaveTextContent(d.notKnown);
  });
});

describe("drill-down helpers", () => {
  it("cuts ids into request-sized batches", () => {
    const ids = Array.from({ length: 450 }, (_, i) => `t${i}`);
    expect(idBatches(ids).map((b) => b.length)).toEqual([IDS_BATCH, IDS_BATCH, 50]);
    expect(idBatches([])).toEqual([]);
  });

  it("reads only this holder's values, and names countries", () => {
    expect(ownValue("h1~US", "h1")).toBe("US");
    expect(ownValue("h2~US", "h1")).toBeNull();
    expect(countryName("DE", "en")).toBe("Germany");
    expect(countryName("DE", "id")).toBe("Jerman");
  });
});

describe("TaxTransactionsList", () => {
  it("loads one batch at a time and the next on Show more", async () => {
    const ids = Array.from({ length: IDS_BATCH + 3 }, (_, i) => `t${i}`);
    wrap(<TaxTransactionsList ids={ids} label="Payments" />);
    await waitFor(() => expect(screen.getByText("SYM-t0")).toBeInTheDocument());
    expect(listNetworthTransactionsByIds).toHaveBeenCalledTimes(1);
    expect(listNetworthTransactionsByIds.mock.calls[0]![0]).toHaveLength(IDS_BATCH);
    fireEvent.click(screen.getByRole("button", { name: "Show 3 more" }));
    await waitFor(() => expect(screen.getByText(`SYM-t${IDS_BATCH + 2}`)).toBeInTheDocument());
    expect(listNetworthTransactionsByIds.mock.calls[1]![0]).toEqual(ids.slice(IDS_BATCH));
    expect(screen.queryByRole("button", { name: /more/ })).toBeNull();
  });

  it("keeps the ids' order, and shows a missing tax as a dash", async () => {
    listNetworthTransactionsByIds.mockImplementation(async () => [tx("b", { tax: null }), tx("a")]);
    wrap(<TaxTransactionsList ids={["a", "b"]} label="Payments" />);
    await waitFor(() => expect(screen.getByText("SYM-a")).toBeInTheDocument());
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("SYM-a");
    expect(items[1]).toHaveTextContent("SYM-b");
    expect(items[1]).toHaveTextContent("—");
    expect(items[0]).toHaveTextContent("Mar 14, 2026 · Dividend");
  });

  it("says so on a failed load and retries", async () => {
    listNetworthTransactionsByIds.mockRejectedValueOnce(new Error("down"));
    wrap(<TaxTransactionsList ids={["a"]} label="Payments" />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(d.loadError);
    fireEvent.click(within(alert).getByRole("button", { name: d.retry }));
    await waitFor(() => expect(screen.getByText("SYM-a")).toBeInTheDocument());
  });
});

const year = (over: Partial<YearLedger["years"][number]>): YearLedger["years"][number] => ({
  year: 2025,
  ytd: false,
  netContributed: "0",
  income: {
    net: "200",
    taxWithheld: "21.2",
    gross: "221.20",
    payments: 4,
    cashInterest: "0",
    expectedRestOfYear: null,
  },
  realizedGains: "612.40",
  fees: { order: "0", savingsPlan: "0", account: "0", financing: "0", other: "0", total: "0" },
  tax: { estimated: "0.00", allowanceUsed: "833.60", unavailable: null, partial: false },
  netWorthYearEnd: null,
  netWorthYearStart: null,
  gain: null,
  twr: null,
  xirr: null,
  ...over,
});

const ledger = (years: YearLedger["years"]): YearLedger => ({
  currency: "EUR",
  regime: "DE",
  years,
  basis: { costBasisMode: "purchase_price", realizedMethod: "average", currentSettings: true },
  fxMissingCurrencies: [],
});

describe("TaxByYear", () => {
  it("lists the ledger newest first with the allowance used, and the today's-settings note", () => {
    wrap(
      <TaxByYear
        holderName="Sample"
        ledger={ledger([
          year({ year: 2024, realizedGains: "-210.60" }),
          year({ year: 2026, ytd: true, realizedGains: "0" }),
          year({}),
        ])}
      />,
    );
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((r) => r.querySelector("[role=rowheader]")?.textContent)).toEqual([
      "2026YTD",
      "2025",
      "2024",
    ]);
    expect(rows[1]).toHaveTextContent("+€612.40");
    expect(rows[1]).toHaveTextContent("€833.60");
    expect(rows[2]).toHaveTextContent("−€210.60".replace("−", "-"));
    expect(screen.getByText("Sample, every depot.")).toBeInTheDocument();
    expect(screen.getByText(messages.Tax.ledger.basis)).toBeInTheDocument();
    // No rough-estimate footnote any more.
    expect(screen.queryByText(/rough estimate/i)).toBeNull();
  });

  it("shows a dash with the reason for a year without an estimate, and the partial note", () => {
    wrap(
      <TaxByYear
        ledger={ledger([
          year({
            tax: {
              estimated: null,
              allowanceUsed: null,
              unavailable: "holder_level",
              partial: true,
            },
          }),
        ])}
      />,
    );
    const row = screen.getAllByRole("row")[1]!;
    expect(within(row).getAllByText("—").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(messages.Tax.ledger.unavailable.holder_level)).toBeInTheDocument();
    expect(screen.getByText(messages.Tax.ledger.partial)).toBeInTheDocument();
  });

  it("shows a quiet year's income as a dash, like its other empty figures", () => {
    wrap(
      <TaxByYear
        ledger={ledger([
          year({
            realizedGains: "0",
            income: {
              net: "0",
              taxWithheld: "0",
              gross: "0",
              payments: 0,
              cashInterest: "0",
              expectedRestOfYear: null,
            },
          }),
        ])}
      />,
    );
    const row = screen.getAllByRole("row")[1]!;
    expect(row).not.toHaveTextContent("€0.00 €");
    expect(within(row).getAllByText("—").length).toBeGreaterThanOrEqual(2);
  });

  it("renders nothing for an empty ledger", () => {
    const { container } = wrap(<TaxByYear ledger={ledger([])} />);
    expect(container).toBeEmptyDOMElement();
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { ApiError, type ImportDetail, type Instrument } from "@portfolio/api-client";
import { onImportChanged } from "../src/lib/import-events";
import { formatDate } from "../src/lib/utils";
import messages from "../messages/en.json";
import { AddShellProvider } from "../src/components/add-flow/slots";
import {
  AddTransactionForm,
  type AddTransactionClient,
} from "../src/components/add-transaction-form";
import { fitCoreTypes } from "../src/components/add-transaction-form/type-row";
import { loadDraftPrefill } from "../src/components/add-transaction-form/draft-prefill";
import { resetShallowUrlHealForTests } from "../src/lib/url-state";

const search = vi.hoisted(() => ({ value: new URLSearchParams() }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const api = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("next/navigation", () => ({ useSearchParams: () => search.value }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => router,
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({ useApiClient: () => api.current }));

import { AddTransaction } from "../src/components/add-transaction";
import { EditTransaction } from "../src/components/edit-transaction";
import { EditTransactionSheet } from "../src/components/edit-transaction-sheet";
import type { TxRow } from "../src/components/transactions-table";

const tb = messages.ByHand;
const m = messages.Manage.tx;

const BBCA: Instrument = {
  id: "i1",
  isin: "ID1000109507",
  wkn: null,
  symbol: "BBCA",
  market: "IDX",
  assetClass: "equity",
  unit: "shares",
  currency: "IDR",
  name: "Bank Central Asia",
};

function makeClient(over: Partial<AddTransactionClient> = {}): AddTransactionClient {
  return {
    searchInstruments: vi.fn(async () => [BBCA]),
    lookupInstruments: vi.fn(async () => []),
    createInstrument: vi.fn(async () => BBCA),
    createTransaction: vi.fn(async () => ({}) as never),
    updateTransaction: vi.fn(async () => ({}) as never),
    getGoldSources: vi.fn(async () => []),
    listLoans: vi.fn(async () => []),
    ...over,
  };
}

const shell = {
  flow: "manual" as const,
  switchFlow: vi.fn(),
  close: vi.fn(),
  sideEl: null,
  footerEl: null,
  lineEl: null,
  registerSide: () => () => {},
};

function wrap(ui: React.ReactNode, inShell = false) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      {inShell ? <AddShellProvider value={shell}>{ui}</AddShellProvider> : ui}
    </NextIntlClientProvider>
  );
}

function draftImport(over: Partial<ImportDetail> = {}): ImportDetail {
  return {
    id: "imp-1",
    portfolioId: "p2",
    parser: "ai",
    status: "draft",
    drafts: [
      {
        action: "buy",
        ticker: "BBCA",
        isin: "ID1000109507",
        name: "Bank Central Asia",
        quantity: "10",
        price: "9500",
        fees: "0",
        currency: "IDR",
        executedAt: "2026-02-03T00:00:00.000Z",
      },
    ],
    contracts: [],
    errors: [],
    ...over,
  } as unknown as ImportDetail;
}

beforeEach(() => {
  search.value = new URLSearchParams();
  router.push.mockClear();
  router.refresh.mockClear();
  resetShallowUrlHealForTests();
  window.history.replaceState(null, "", "/en/transactions");
});

describe("fitCoreTypes", () => {
  const widths = { buy: 50, sell: 50, savings_plan: 100, dividend: 80, interest: 70 };

  it("keeps every pill that fits", () => {
    expect([...fitCoreTypes(widths, 60, 1000, "buy")]).toHaveLength(5);
  });

  it("hides interest, then dividend, then savings plan, then sell", () => {
    // 50+50+100+80+60 (More) + 5 gaps of 6 = 370: interest goes.
    expect([...fitCoreTypes(widths, 60, 370, "buy")].sort()).toEqual(
      ["buy", "dividend", "savings_plan", "sell"].sort(),
    );
    expect([...fitCoreTypes(widths, 60, 200, "buy")].sort()).toEqual(["buy", "sell"]);
  });

  it("never hides the selected type", () => {
    expect(fitCoreTypes(widths, 60, 200, "interest").has("interest")).toBe(true);
  });
});

describe("the type row", () => {
  it("offers instrument events from the tray inside the add dialog only", () => {
    const { unmount } = render(
      wrap(<AddTransactionForm client={makeClient()} portfolioId="p1" />, true),
    );
    fireEvent.click(screen.getByRole("button", { name: tb.more }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tb.eventLink) }));
    expect(shell.switchFlow).toHaveBeenCalledWith("event");
    unmount();

    render(wrap(<AddTransactionForm client={makeClient()} portfolioId="p1" />));
    fireEvent.click(screen.getByRole("button", { name: tb.more }));
    expect(screen.queryByRole("button", { name: new RegExp(tb.eventLink) })).toBeNull();
  });

  it("puts a tray type in place of the word More", () => {
    render(wrap(<AddTransactionForm client={makeClient()} portfolioId="p1" />));
    fireEvent.click(screen.getByRole("button", { name: tb.more }));
    const tray = screen.getByRole("group", { name: tb.group.cash });
    fireEvent.click(within(tray).getByRole("button", { name: messages.TxType.deposit }));
    const more = screen.getByRole("button", { name: messages.TxType.deposit });
    expect(more).toHaveAttribute("aria-pressed", "true");
    expect(more).toHaveAttribute("aria-expanded", "false");
    // A cash type has no instrument.
    expect(screen.queryByLabelText(m.instrument)).toBeNull();
  });
});

describe("quantity × price = total", () => {
  it("works the price out from a typed total, and marks it", () => {
    render(wrap(<AddTransactionForm client={makeClient()} portfolioId="p1" />));
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText(tb.total), { target: { value: "100" } });
    expect(screen.getByLabelText(m.price)).toHaveValue("33.33333333");
    expect(screen.getByText(tb.workedOut)).toBeInTheDocument();
  });

  it("works the total out from quantity and price, and shows it on the receipt", () => {
    render(wrap(<AddTransactionForm client={makeClient()} portfolioId="p1" />));
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "128.44" } });
    fireEvent.change(screen.getByLabelText(m.fees), { target: { value: "1" } });
    expect(screen.getByLabelText(tb.total)).toHaveValue("1,284.4");
    const receipt = screen.getByRole("region", { name: tb.receipt.title });
    expect(receipt).toHaveTextContent("IDR 1,285");
  });
});

describe("instrument search results", () => {
  const VWCE: Instrument = {
    id: "i9",
    isin: "IE00BK5BQT80",
    wkn: null,
    symbol: "VWCE",
    market: "XETRA",
    assetClass: "etf",
    unit: "shares",
    currency: "EUR",
    name: "Vanguard FTSE All-World UCITS ETF (USD) Accumulating",
  };
  const listing = (market: string, source: string, currency = "EUR") => ({
    symbol: "VWCE",
    name: VWCE.name,
    market,
    assetClass: "etf",
    currency,
    isin: "IE00BK5BQT80",
    source,
  });

  it("tells listings apart by market and ISIN, once each", async () => {
    const client = makeClient({
      searchInstruments: vi.fn(async () => []),
      lookupInstruments: vi.fn(async () => [
        listing("XETRA", "eodhd"),
        listing("XETRA", "yahoo"),
        listing("MIL", "yahoo"),
        listing("AMS", "justetf", "USD"),
      ]),
    });
    render(wrap(<AddTransactionForm client={client} portfolioId="p1" />));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "vwce" } });
    const group = await screen.findByRole("group", { name: tb.fromMarketData });
    const rows = within(group).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/VWCE Vanguard.*Xetra · IE00BK5BQT80.*EUR$/u),
      expect.stringMatching(/Milan · IE00BK5BQT80.*EUR$/u),
      expect.stringMatching(/Amsterdam · IE00BK5BQT80.*USD$/u),
    ]);
    // The accessible name carries symbol, name and market.
    expect(within(group).getByRole("button", { name: /VWCE .*Vanguard.*Milan/u })).toBeVisible();
  });

  it("lists a match held in another depot under In your depots, naming the depot", async () => {
    const getNetWorth = vi.fn();
    const client = makeClient({
      searchInstruments: vi.fn(async () => [VWCE]),
      getSummary: vi.fn(async () => ({ displayCurrency: "EUR", holdings: [] })) as never,
      getHoldingsIndex: vi.fn(async () => ({
        byInstrument: { i9: ["p2"] },
      })),
      getNetWorth,
    } as Partial<AddTransactionClient>);
    render(
      wrap(
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          portfolios={[
            { id: "p1", name: "Main", brokerage: null, accountHolder: null },
            { id: "p2", name: "Kids depot", brokerage: null, accountHolder: "Sample Child" },
          ]}
          onPortfolioChange={() => {}}
        />,
      ),
    );
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "vwce" } });
    const held = await screen.findByRole("group", { name: tb.inYourDepots });
    expect(within(held).getByRole("button")).toHaveTextContent(
      /VWCE.*Kids depot.*Xetra · IE00BK5BQT80.*EUR/u,
    );
    // Whose depot it is reaches a screen reader too.
    expect(
      within(held).getByRole("button", { name: /Kids depot Sample Child Xetra/u }),
    ).toBeVisible();

    // Picking clears the search; the next search asks no second time, and never calls /networth.
    fireEvent.click(within(held).getByRole("button"));
    fireEvent.click(screen.getByRole("button", { name: /Change instrument/u }));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "vw" } });
    await screen.findByRole("group", { name: tb.inYourDepots });
    expect(client.getHoldingsIndex).toHaveBeenCalledTimes(1);
    expect(getNetWorth).not.toHaveBeenCalled();
  });

  it("names the current depot first when it and another hold the match", async () => {
    const client = makeClient({
      searchInstruments: vi.fn(async () => [VWCE]),
      getSummary: vi.fn(async () => ({
        displayCurrency: "EUR",
        holdings: [{ instrumentId: "i9", quantity: "1" }],
      })) as never,
      getHoldingsIndex: vi.fn(async () => ({
        byInstrument: { i9: ["p2", "p1"] },
      })),
    });
    render(
      wrap(
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          portfolios={[
            { id: "p1", name: "Main", brokerage: null, accountHolder: null },
            { id: "p2", name: "Kids", brokerage: null, accountHolder: null },
          ]}
          onPortfolioChange={() => {}}
        />,
      ),
    );
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "vwce" } });
    const held = await screen.findByRole("group", { name: tb.inYourDepots });
    await waitFor(() =>
      expect(within(held).getByRole("button")).toHaveTextContent(/Main.*Kids.*\+1.*·.*Xetra/u),
    );
  });

  it("falls back to the current depot when the holdings index fails", async () => {
    const client = makeClient({
      getSummary: vi.fn(async () => ({
        displayCurrency: "EUR",
        holdings: [{ instrumentId: "i1", quantity: "2" }],
      })) as never,
      getHoldingsIndex: vi.fn(async () => {
        throw new Error("down");
      }),
    });
    render(wrap(<AddTransactionForm client={client} portfolioId="p1" />));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "bbca" } });
    const held = await screen.findByRole("group", { name: tb.inYourDepots });
    expect(within(held).getByRole("button")).toHaveTextContent(
      new RegExp(`BBCA.*${tb.thisDepot}.*Jakarta`, "u"),
    );
  });

  it("never labels a foreign depot as This depot when portfolios is omitted", async () => {
    const client = makeClient({
      searchInstruments: vi.fn(async () => [VWCE]),
      getSummary: vi.fn(async () => ({ displayCurrency: "EUR", holdings: [] })) as never,
      getHoldingsIndex: vi.fn(async () => ({
        byInstrument: { i9: ["p2"] },
      })),
    });
    render(wrap(<AddTransactionForm client={client} portfolioId="p1" />));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "vwce" } });
    const held = await screen.findByRole("group", { name: tb.inYourDepots });
    expect(within(held).getByRole("button")).not.toHaveTextContent(tb.thisDepot);
    expect(within(held).getByRole("button")).not.toHaveTextContent(/·\s*Xetra/u);
  });

  it("EditTransaction forwards portfolios so held rows name foreign depots", async () => {
    api.current = makeClient({
      searchInstruments: vi.fn(async () => [VWCE]),
      getSummary: vi.fn(async () => ({ displayCurrency: "EUR", holdings: [] })) as never,
      getHoldingsIndex: vi.fn(async () => ({
        byInstrument: { i9: ["p2"] },
      })),
    });
    render(
      wrap(
        <EditTransaction
          portfolioId="p1"
          txId="tx-1"
          portfolios={[
            { id: "p1", name: "Main", brokerage: null, accountHolder: null },
            { id: "p2", name: "Kids depot", brokerage: null, accountHolder: null },
          ]}
          initial={{
            type: "buy",
            instrumentId: "i1",
            instrument: {
              symbol: "BBCA",
              name: "Bank Central Asia",
              assetClass: "equity",
              unit: "shares",
            },
            quantity: "1",
            price: "100",
            fees: "0",
            tax: "0",
            fxRate: null,
            currency: "IDR",
            executedAt: "2026-02-01T00:00:00.000Z",
          }}
        />,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Change instrument/u }));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "vwce" } });
    const held = await screen.findByRole("group", { name: tb.inYourDepots });
    expect(within(held).getByRole("button")).toHaveTextContent(/VWCE.*Kids depot.*Xetra/u);
  });

  it("EditTransactionSheet forwards portfolios so held rows name foreign depots", async () => {
    api.current = makeClient({
      searchInstruments: vi.fn(async () => [VWCE]),
      getSummary: vi.fn(async () => ({ displayCurrency: "EUR", holdings: [] })) as never,
      getHoldingsIndex: vi.fn(async () => ({
        byInstrument: { i9: ["p2"] },
      })),
    });
    const tx: TxRow = {
      id: "tx-1",
      portfolioId: "p1",
      type: "buy",
      quantity: "1",
      price: "100",
      fees: "0",
      tax: "0",
      fxRate: null,
      currency: "IDR",
      executedAt: "2026-02-01T00:00:00.000Z",
      source: "manual",
      instrumentId: "i1",
      instrument: {
        symbol: "BBCA",
        name: "Bank Central Asia",
        assetClass: "equity",
        unit: "shares",
      },
    };
    render(
      wrap(
        <EditTransactionSheet
          tx={tx}
          open
          onOpenChange={() => {}}
          portfolios={[
            { id: "p1", name: "Main", brokerage: null, accountHolder: null },
            { id: "p2", name: "Kids depot", brokerage: null, accountHolder: null },
          ]}
        />,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Change instrument/u }));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "vwce" } });
    const held = await screen.findByRole("group", { name: tb.inYourDepots });
    expect(within(held).getByRole("button")).toHaveTextContent(/VWCE.*Kids depot.*Xetra/u);
  });

  it("names a foreign depot on edit when portfolios is passed", async () => {
    const client = makeClient({
      searchInstruments: vi.fn(async () => [VWCE]),
      getSummary: vi.fn(async () => ({ displayCurrency: "EUR", holdings: [] })) as never,
      getHoldingsIndex: vi.fn(async () => ({
        byInstrument: { i9: ["p2"] },
      })),
    });
    render(
      wrap(
        <AddTransactionForm
          client={client}
          portfolioId="p1"
          transactionId="tx-1"
          portfolios={[
            { id: "p1", name: "Main", brokerage: null, accountHolder: null },
            { id: "p2", name: "Kids depot", brokerage: null, accountHolder: null },
          ]}
          initial={{
            type: "buy",
            instrumentId: "i1",
            instrument: {
              symbol: "BBCA",
              name: "Bank Central Asia",
              assetClass: "equity",
              unit: "shares",
            },
            quantity: "1",
            price: "100",
            fees: "0",
            tax: "0",
            fxRate: null,
            currency: "IDR",
            executedAt: "2026-02-01T00:00:00.000Z",
          }}
        />,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Change instrument/u }));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "vwce" } });
    const held = await screen.findByRole("group", { name: tb.inYourDepots });
    expect(within(held).getByRole("button")).toHaveTextContent(/VWCE.*Kids depot.*Xetra/u);
    expect(within(held).getByRole("button")).not.toHaveTextContent(tb.thisDepot);
  });
});

describe("the form's context", () => {
  it("says what the depot holds and the last price, and what it will hold after", async () => {
    const client = makeClient({
      getSummary: vi.fn(async () => ({
        displayCurrency: "EUR",
        holdings: [{ instrumentId: "i1", quantity: "46" }],
      })) as never,
      getQuote: vi.fn(async () => ({
        price: "9500",
        asOf: "2026-02-02T00:00:00Z",
        currency: "IDR",
      })) as never,
      getFxRate: vi.fn(async () => ({ rate: "0.0001" })) as never,
    });
    render(wrap(<AddTransactionForm client={client} portfolioId="p1" />));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "bbca" } });
    const held = await screen.findByRole("group", { name: tb.inYourDepots });
    fireEvent.click(within(held).getByRole("button", { name: /BBCA/u }));
    expect(await screen.findByText(/You hold 46 in this depot · last price/u)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "10000" } });
    const receipt = screen.getByRole("region", { name: tb.receipt.title });
    expect(receipt).toHaveTextContent("You will hold 50 in this depot");
    // The total in the display currency, with the rate it used (never a 1:1 guess).
    await waitFor(() => expect(receipt).toHaveTextContent("€4.00"));
  });

  it("takes a held instrument's price from the depot's own valuation, without a quote", async () => {
    const getQuote = vi.fn();
    const client = makeClient({
      getSummary: vi.fn(async () => ({
        displayCurrency: "IDR",
        holdings: [{ instrumentId: "i1", quantity: "46", price: "10150", currency: "IDR" }],
      })) as never,
      getQuote: getQuote as never,
    });
    render(wrap(<AddTransactionForm client={client} portfolioId="p1" />));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "bbca" } });
    const held = await screen.findByRole("group", { name: tb.inYourDepots });
    fireEvent.click(within(held).getByRole("button", { name: /BBCA/u }));
    expect(
      await screen.findByText("You hold 46 in this depot · last price IDR 10,150"),
    ).toBeInTheDocument();
    expect(getQuote).not.toHaveBeenCalled();
  });

  it("dates a held instrument's last price from the summary's priceAsOf, without a quote", async () => {
    const getQuote = vi.fn();
    const client = makeClient({
      getSummary: vi.fn(async () => ({
        displayCurrency: "IDR",
        holdings: [
          {
            instrumentId: "i1",
            quantity: "46",
            price: "10150",
            currency: "IDR",
            priceAsOf: "2026-12-17",
          },
        ],
      })) as never,
      getQuote: getQuote as never,
    });
    render(wrap(<AddTransactionForm client={client} portfolioId="p1" />));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "bbca" } });
    const held = await screen.findByRole("group", { name: tb.inYourDepots });
    fireEvent.click(within(held).getByRole("button", { name: /BBCA/u }));
    expect(
      await screen.findByText(
        `You hold 46 in this depot · last price IDR 10,150 on ${formatDate("2026-12-17", "en")}`,
      ),
    ).toBeInTheDocument();
    expect(getQuote).not.toHaveBeenCalled();
  });

  it("shows no converted total when no rate is known", async () => {
    const client = makeClient({
      getSummary: vi.fn(async () => ({ displayCurrency: "EUR", holdings: [] })) as never,
      getFxRate: vi.fn(async () => ({ rate: null })) as never,
    });
    render(wrap(<AddTransactionForm client={client} portfolioId="p1" />));
    fireEvent.click(screen.getByRole("button", { name: tb.more }));
    fireEvent.click(screen.getByRole("button", { name: messages.TxType.deposit }));
    fireEvent.change(screen.getByLabelText(m.amount), { target: { value: "100" } });
    await waitFor(() => expect(client.getFxRate).toHaveBeenCalled());
    expect(screen.getByRole("region", { name: tb.receipt.title })).not.toHaveTextContent("≈");
  });
});

describe("amounts keep their currency", () => {
  it("does not relabel a typed price when an instrument in another currency is picked", async () => {
    render(wrap(<AddTransactionForm client={makeClient()} portfolioId="p1" />));
    const currency = document.querySelector<HTMLSelectElement>("#tx-currency")!;
    fireEvent.change(currency, { target: { value: "EUR" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "bbca" } });
    fireEvent.click(await screen.findByRole("button", { name: /BBCA/u }));
    expect(currency.value).toBe("EUR");
  });

  it("follows the instrument while nothing is typed", async () => {
    render(wrap(<AddTransactionForm client={makeClient()} portfolioId="p1" />));
    const currency = document.querySelector<HTMLSelectElement>("#tx-currency")!;
    fireEvent.change(currency, { target: { value: "EUR" } });
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "bbca" } });
    fireEvent.click(await screen.findByRole("button", { name: /BBCA/u }));
    expect(currency.value).toBe("IDR");
  });

  it("adds net and tax for the gross hint without float error", () => {
    render(wrap(<AddTransactionForm client={makeClient()} portfolioId="p1" />));
    fireEvent.click(screen.getByRole("button", { name: tb.more }));
    const income = screen.getByRole("group", { name: tb.group.income });
    fireEvent.click(within(income).getByRole("button", { name: messages.TxType.dividend }));
    fireEvent.change(screen.getByLabelText(m.tax), { target: { value: "0.07" } });
    const net = document.querySelector<HTMLInputElement>("#tx-price")!;
    fireEvent.change(net, { target: { value: "99999999.99" } });
    expect(screen.getByText(/100,000,000\.06/u)).toBeInTheDocument();
  });
});

describe("errors", () => {
  it("counts the fields that need a look, in ink", async () => {
    render(wrap(<AddTransactionForm client={makeClient()} portfolioId="p1" />));
    fireEvent.click(screen.getByRole("button", { name: tb.submit }));
    expect(await screen.findByText("3 fields need a look")).toBeInTheDocument();
    expect(screen.getByText(tb.invalid.quantity)).toHaveClass("text-foreground");
  });
});

describe("add and enter another", () => {
  it("adds, then keeps depot, date and type and clears the rest", async () => {
    const client = makeClient();
    const onSuccess = vi.fn();
    render(
      wrap(<AddTransactionForm client={client} portfolioId="p1" onSuccess={onSuccess} />, true),
    );
    fireEvent.click(screen.getByRole("button", { name: messages.TxType.sell }));
    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "bbca" } });
    fireEvent.click(await screen.findByRole("button", { name: /BBCA/u }));
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(m.date, { selector: "input" }), {
      target: { value: "2026-02-03" },
    });
    // Outside a real footer the buttons render in place.
    fireEvent.click(screen.getByRole("button", { name: tb.another }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith({ another: true }));
    expect(client.createTransaction).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ type: "sell", quantity: "2", price: "10" }),
    );
    expect(await screen.findByText(/^Added\./u)).toBeInTheDocument();
    expect(screen.getByLabelText(m.quantity)).toHaveValue("");
    expect(screen.getByLabelText(m.instrument)).toHaveValue("");
    expect(screen.getByRole("button", { name: messages.TxType.sell })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText(m.date, { selector: "input" })).toHaveValue("2026-02-03");
  });
});

describe("loadDraftPrefill", () => {
  it("prefills one draft, matching the saved instrument by ISIN", async () => {
    const client = {
      getImport: vi.fn(async () => draftImport()),
      searchInstruments: vi.fn(async () => [BBCA]),
    };
    const result = await loadDraftPrefill(client as never, "imp-1");
    expect(result).toMatchObject({
      kind: "prefill",
      portfolioId: "p2",
      query: null,
      initial: { type: "buy", instrumentId: "i1", quantity: "10", price: "9500", fees: "" },
    });
  });

  it("prefills only an assistant draft with nothing to review", async () => {
    const client = { getImport: vi.fn(), searchInstruments: vi.fn(async () => [BBCA]) };
    client.getImport
      .mockResolvedValueOnce(draftImport({ parser: "pdf" }))
      .mockResolvedValueOnce(draftImport({ errors: [{ message: "x" }] as never }));
    for (let i = 0; i < 2; i++)
      expect(await loadDraftPrefill(client as never, "imp-1")).toEqual({
        kind: "review",
        importId: "imp-1",
        count: 1,
        needsReview: true,
      });
  });

  it("searches for an instrument it cannot match", async () => {
    const client = {
      getImport: vi.fn(async () => draftImport()),
      searchInstruments: vi.fn(async () => []),
    };
    const result = await loadDraftPrefill(client as never, "imp-1");
    expect(result).toMatchObject({ kind: "prefill", query: "ID1000109507" });
  });

  it("sends more than one draft to the review, and reads closed and missing imports", async () => {
    const two = draftImport();
    two.drafts = [...two.drafts, ...two.drafts];
    const client = {
      getImport: vi
        .fn()
        .mockResolvedValueOnce(two)
        .mockResolvedValueOnce(draftImport({ status: "confirmed" }))
        .mockRejectedValueOnce(new Error("404")),
      searchInstruments: vi.fn(async () => []),
    };
    expect(await loadDraftPrefill(client as never, "imp-1")).toEqual({
      kind: "review",
      importId: "imp-1",
      count: 2,
    });
    expect(await loadDraftPrefill(client as never, "imp-1")).toEqual({ kind: "closed" });
    expect(await loadDraftPrefill(client as never, "imp-1")).toEqual({ kind: "gone" });
  });
});

describe("AddTransaction with ?draft=", () => {
  const portfolios = [
    { id: "p1", name: "Main", brokerage: null, accountHolder: null },
    { id: "p2", name: "Savings", brokerage: null, accountHolder: null },
  ];

  /** By hand opened on a draft, with the client's two ways of closing it. */
  function openDraft(over: Record<string, unknown> = {}) {
    search.value = new URLSearchParams("add=manual&draft=imp-1");
    window.history.replaceState(null, "", "/en/transactions?add=manual&draft=imp-1");
    const calls = {
      createTransaction: vi.fn(async () => ({ id: "tx-1" }) as never),
      resolveImportManually: vi.fn(async () => ({}) as never),
      discardImport: vi.fn(async () => {}),
      ...over,
    };
    api.current = { ...makeClient(), getImport: vi.fn(async () => draftImport()), ...calls };
    return calls;
  }

  async function addIt() {
    expect(await screen.findByText(tb.draftNote)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: tb.submit }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/transactions"));
  }

  it("prefills from the draft, then marks it added once the transaction is written", async () => {
    const { createTransaction, resolveImportManually, discardImport } = openDraft();
    const announced = vi.fn();
    const stop = onImportChanged(announced);
    const onPortfolioChange = vi.fn();
    render(
      wrap(
        <AddTransaction
          portfolioId="p2"
          portfolios={portfolios}
          onPortfolioChange={onPortfolioChange}
        />,
        true,
      ),
    );
    expect(await screen.findByText(tb.draftNote)).toBeInTheDocument();
    expect(onPortfolioChange).toHaveBeenCalledWith("p2");
    expect(screen.getByText(tb.fromDraft)).toBeInTheDocument();
    expect(screen.getByLabelText(m.quantity)).toHaveValue("10");

    fireEvent.click(screen.getByRole("button", { name: tb.submit }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/transactions"));
    expect(resolveImportManually).toHaveBeenCalledExactlyOnceWith("imp-1", "tx-1");
    expect(discardImport).not.toHaveBeenCalled();
    // Written first, closed after: never the other way round.
    expect(createTransaction.mock.invocationCallOrder[0]).toBeLessThan(
      resolveImportManually.mock.invocationCallOrder[0],
    );
    expect(announced).toHaveBeenCalledExactlyOnceWith("imp-1");
    expect(new URLSearchParams(window.location.search).has("draft")).toBe(false);
    // Pushing a page does not close the overlay by itself.
    expect(shell.close).toHaveBeenCalled();
    stop();
  });

  it("marks the draft added when the user picked another depot", async () => {
    const { createTransaction, resolveImportManually, discardImport } = openDraft();
    const form = (portfolioId: string) =>
      wrap(
        <AddTransaction
          portfolioId={portfolioId}
          portfolios={portfolios}
          onPortfolioChange={vi.fn()}
        />,
        true,
      );
    const { rerender } = render(form("p2"));
    expect(await screen.findByText(tb.fromDraft)).toBeInTheDocument();

    rerender(form("p1"));
    // The depot is no longer the draft's, so the field stops saying it is.
    expect(screen.queryByText(tb.fromDraft)).toBeNull();
    await addIt();
    expect(createTransaction).toHaveBeenCalledExactlyOnceWith("p1", expect.anything());
    expect(resolveImportManually).toHaveBeenCalledExactlyOnceWith("imp-1", "tx-1");
    expect(discardImport).not.toHaveBeenCalled();
  });

  it("claims no depot from a draft that named none", async () => {
    openDraft({ getImport: vi.fn(async () => draftImport({ portfolioId: null })) });
    render(
      wrap(
        <AddTransaction
          portfolioId="p2"
          portfolios={portfolios}
          onPortfolioChange={vi.fn()}
          depotNote="Scope note"
        />,
        true,
      ),
    );
    expect(await screen.findByText(tb.draftNote)).toBeInTheDocument();
    expect(screen.queryByText(tb.fromDraft)).toBeNull();
    expect(screen.getByText("Scope note")).toBeInTheDocument();
  });

  it("discards the draft when marking it added is refused", async () => {
    const { resolveImportManually, discardImport } = openDraft({
      resolveImportManually: vi.fn(async () => {
        throw new ApiError(409, "transaction_not_linkable");
      }),
    });
    const announced = vi.fn();
    const stop = onImportChanged(announced);
    render(wrap(<AddTransaction portfolioId="p2" portfolios={portfolios} />, true));
    await addIt();
    expect(discardImport).toHaveBeenCalledExactlyOnceWith("imp-1");
    expect(resolveImportManually.mock.invocationCallOrder[0]).toBeLessThan(
      discardImport.mock.invocationCallOrder[0],
    );
    expect(announced).toHaveBeenCalledExactlyOnceWith("imp-1");
    stop();
  });

  it("still finishes the add when the discard is refused too", async () => {
    const refused = vi.fn(async () => {
      throw new ApiError(409, "already_confirmed");
    });
    openDraft({ resolveImportManually: refused, discardImport: refused });
    render(wrap(<AddTransaction portfolioId="p2" portfolios={portfolios} />, true));
    await addIt();
    expect(refused).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("closes the draft on the first of several adds only", async () => {
    const { createTransaction, resolveImportManually, discardImport } = openDraft();
    render(wrap(<AddTransaction portfolioId="p2" portfolios={portfolios} />, true));
    expect(await screen.findByText(tb.draftNote)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: tb.another }));
    await waitFor(() => expect(screen.queryByText(tb.draftNote)).toBeNull());
    expect(resolveImportManually).toHaveBeenCalledExactlyOnceWith("imp-1", "tx-1");

    fireEvent.change(screen.getByLabelText(m.instrument), { target: { value: "bbca" } });
    fireEvent.click(await screen.findByRole("button", { name: /BBCA/u }));
    fireEvent.change(screen.getByLabelText(m.quantity), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(m.price), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: tb.submit }));
    await waitFor(() => expect(createTransaction).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/transactions"));
    expect(resolveImportManually).toHaveBeenCalledTimes(1);
    expect(discardImport).not.toHaveBeenCalled();
  });

  it("sends a draft the review screen would flag there instead", async () => {
    search.value = new URLSearchParams("add=manual&draft=imp-5");
    const dup = draftImport({ id: "imp-5" });
    (dup.drafts[0] as { likelyDuplicate?: unknown }).likelyDuplicate = {
      kind: "duplicate",
      transactionId: "t1",
    };
    api.current = { ...makeClient(), getImport: vi.fn(async () => dup) };
    render(wrap(<AddTransaction portfolioId="p1" portfolios={portfolios} />, true));
    expect(
      await screen.findByText(new RegExp(tb.draftNeedsReview.slice(0, 30))),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: tb.draftReviewLink })).toHaveAttribute(
      "href",
      "/transactions/import/imp-5",
    );
    expect(screen.getByLabelText(m.quantity)).toHaveValue("");
  });

  it("points a draft of several transactions to the review page", async () => {
    search.value = new URLSearchParams("add=manual&draft=imp-2");
    const two = draftImport({ id: "imp-2" });
    two.drafts = [...two.drafts, ...two.drafts];
    api.current = { ...makeClient(), getImport: vi.fn(async () => two) };
    render(wrap(<AddTransaction portfolioId="p1" portfolios={portfolios} />, true));
    const link = await screen.findByRole("link", { name: tb.draftReviewLink });
    expect(link).toHaveAttribute("href", "/transactions/import/imp-2");
    // The form is the plain one.
    expect(screen.getByLabelText(m.quantity)).toHaveValue("");
  });

  it("opens the plain form, with a note, for a draft already added or discarded", async () => {
    search.value = new URLSearchParams("add=manual&draft=imp-3");
    api.current = {
      ...makeClient(),
      getImport: vi.fn(async () => draftImport({ status: "discarded" })),
    };
    render(wrap(<AddTransaction portfolioId="p1" portfolios={portfolios} />, true));
    expect(await screen.findByText(tb.draftClosed)).toBeInTheDocument();
  });

  it("ignores ?draft= outside the add dialog", () => {
    search.value = new URLSearchParams("draft=imp-4");
    const getImport = vi.fn();
    api.current = { ...makeClient(), getImport };
    render(wrap(<AddTransaction portfolioId="p1" portfolios={portfolios} />));
    expect(getImport).not.toHaveBeenCalled();
  });
});

describe("add and enter another on a shallow URL param (#1867)", () => {
  /** Render at ?add=manual with `renderedSearch` in Next's history state and submit "another". */
  async function addAnother(renderedSearch: string) {
    search.value = new URLSearchParams("add=manual");
    window.history.replaceState(
      { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: {}, renderedSearch } },
      "",
      "/en/transactions?add=manual",
    );
    const client = makeClient();
    api.current = client;
    render(
      wrap(
        <AddTransaction
          portfolioId="p1"
          portfolios={[{ id: "p1", name: "Main", brokerage: null, accountHolder: null }]}
          initial={{
            type: "buy",
            instrumentId: "i1",
            instrument: {
              symbol: "BBCA",
              name: "Bank Central Asia",
              assetClass: "equity",
              unit: "shares",
            },
            quantity: "1",
            price: "10",
            fees: "0",
            currency: "IDR",
            executedAt: "2026-02-03T00:00:00.000Z",
          }}
        />,
        true,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: tb.another }));
    await waitFor(() => expect(client.createTransaction).toHaveBeenCalled());
    return client;
  }

  function landOn(url: string, renderedSearch: string) {
    window.history.replaceState(
      { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: {}, renderedSearch } },
      "",
      url,
    );
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
  }

  it("refreshes again when Back leaves the overlay entry", async () => {
    // Next's history state on the overlay entry still says the page was rendered with no
    // search params: what a shallow ?add= write leaves behind.
    await addAnother("");
    expect(router.refresh).toHaveBeenCalledTimes(1);

    // Back lands on the page entry below (clean URL, matching rendered search).
    landOn("/en/transactions", "");
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it("does not refresh again when the rendered search matches the URL", async () => {
    // The overlay entry was rendered for ?add=manual, so leaving it needs no heal.
    await addAnother("?add=manual");
    expect(router.refresh).toHaveBeenCalledTimes(1);

    landOn("/en/transactions", "");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("re-arms when Back lands on an entry that is itself shallow-written", async () => {
    await addAnother("");
    expect(router.refresh).toHaveBeenCalledTimes(1);

    // Back lands on an entry whose URL was shallow-written without a matching rendered search.
    landOn("/en/transactions?range=1y", "");
    expect(router.refresh).toHaveBeenCalledTimes(2);

    // Leaving that entry heals again.
    landOn("/en/transactions", "");
    expect(router.refresh).toHaveBeenCalledTimes(3);
  });
});

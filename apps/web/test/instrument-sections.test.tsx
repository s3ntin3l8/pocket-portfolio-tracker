import { describe, it, expect, vi, beforeEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next-intl/server", () => ({
  // Parameters are appended so a test can check the values a message is built from.
  getTranslations: async () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(" ")}` : key,
}));

const data = vi.hoisted(() => ({
  instrumentOnce: vi.fn(),
  scopeOnce: vi.fn(),
  anomaliesOnce: vi.fn(),
  incomeStatsOnce: vi.fn(),
  meOnce: vi.fn(),
  instrumentTxOnce: vi.fn(),
  selectedPortfolioIdOnce: vi.fn(),
}));
vi.mock("@/components/instrument/instrument-data", () => data);

const incomeProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));
const txProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));
vi.mock("@/components/instrument-price-card", () => ({
  InstrumentPriceCard: (p: { instrumentId: string; lastPrice: { price: number } | null }) => (
    <div data-testid="price">
      {p.instrumentId}|{p.lastPrice?.price}
    </div>
  ),
}));
vi.mock("@/components/instrument-income-card", () => ({
  InstrumentIncomeCard: (p: Record<string, unknown>) => {
    incomeProps.last = p;
    return <div data-testid="income" />;
  },
}));
vi.mock("@/components/corporate-actions-manager", () => ({
  CorporateActionsManager: (p: { items: unknown[]; isAdmin: boolean }) => (
    <div data-testid="corp">
      {p.items.length}|{String(p.isAdmin)}
    </div>
  ),
}));
vi.mock("@/components/transactions-table", () => ({
  TransactionsTable: (p: Record<string, unknown> & { heading?: React.ReactNode }) => {
    txProps.last = p;
    return <div data-testid="tx">{p.heading}</div>;
  },
}));
const positionProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));
vi.mock("@/components/instrument/instrument-position-body", () => ({
  InstrumentPositionBody: (p: Record<string, unknown>) => {
    positionProps.last = p;
    return <div data-testid="position" />;
  },
}));
vi.mock("@/components/instrument-lots-table", () => ({
  InstrumentLotsTable: (p: { lots: unknown[]; currency: string | null; total: unknown }) => (
    <div data-testid="lots">
      {p.lots.length}|{String(p.currency)}|{p.total === null ? "no-total" : "total"}
    </div>
  ),
}));

import {
  InstrumentPriceSection,
  InstrumentLotsSection,
  InstrumentIncomeSection,
  InstrumentTransactionsSection,
  InstrumentCorporateActionsSection,
  InstrumentPositionSection,
} from "../src/components/instrument/instrument-sections";

const instrument = {
  id: "i1",
  symbol: "AAA",
  currency: "USD",
  assetClass: "equity",
  couponRate: null,
  maturityDate: null,
};
const holding = {
  quantity: "10",
  avgCost: "5",
  currency: "USD",
  costBasisDisplay: "50",
  marketValueDisplay: "100",
  unrealizedPnLDisplay: "50",
  lots: [{ id: "l1" }],
};
const filters = { page: 1 };

beforeEach(() => {
  incomeProps.last = null;
  txProps.last = null;
  positionProps.last = null;
  data.instrumentOnce.mockResolvedValue({
    status: "ok",
    data: {
      instrument,
      history: [{ close: "9" }, { close: "10" }],
      corporateActions: [{ id: "c1" }],
    },
  });
  data.scopeOnce.mockResolvedValue({
    holding,
    aggregate: false,
    displayCurrency: "EUR",
    totalMarketValueDisplay: 400,
  });
  data.anomaliesOnce.mockResolvedValue([]);
  data.incomeStatsOnce.mockResolvedValue({ status: "unavailable" });
  data.meOnce.mockResolvedValue({ isAdmin: true });
  data.selectedPortfolioIdOnce.mockResolvedValue("p1");
  data.instrumentTxOnce.mockResolvedValue({
    status: "ok",
    rows: [{ id: "t1" }],
    total: 1,
    years: ["2026"],
    draftCount: 0,
  });
});

describe("Instrument sections", () => {
  it("sections render nothing when the instrument did not load", async () => {
    data.instrumentOnce.mockResolvedValue({ status: "unavailable" });
    expect(await InstrumentPriceSection({ id: "i1" })).toBeNull();
    expect(await InstrumentLotsSection({ id: "i1" })).toBeNull();
    expect(await InstrumentIncomeSection({ id: "i1", locale: "en" })).toBeNull();
    expect(await InstrumentCorporateActionsSection({ id: "i1" })).toBeNull();
    expect(await InstrumentPositionSection({ id: "i1" })).toBeNull();
  });

  it("price card gets the last candle as the headline price", async () => {
    render(await InstrumentPriceSection({ id: "i1" }));
    expect(screen.getByTestId("price")).toHaveTextContent("i1|10");
  });

  it("open lots render in the cost currency, and not at all without lots", async () => {
    render(await InstrumentLotsSection({ id: "i1" }));
    expect(screen.getByTestId("lots")).toHaveTextContent("1|USD|no-total");
    expect(screen.getByText("lotsCount 1 USD")).toBeInTheDocument();
    cleanup();
    // A US stock bought in EUR: lot costs are EUR even though the quote is USD.
    data.scopeOnce.mockResolvedValueOnce({
      holding: { ...holding, costCurrency: "EUR" },
      displayCurrency: "EUR",
    });
    render(await InstrumentLotsSection({ id: "i1" }));
    expect(screen.getByTestId("lots")).toHaveTextContent("1|EUR");
    data.scopeOnce.mockResolvedValue({ holding: null, displayCurrency: "EUR" });
    expect(await InstrumentLotsSection({ id: "i1" })).toBeNull();
  });

  it("income card has no figures when income stats are unavailable", async () => {
    render(await InstrumentIncomeSection({ id: "i1", locale: "en" }));
    expect(incomeProps.last).toMatchObject({ dividendsReceived: null, yieldOnCost: null });
  });

  it("income card shows this instrument's total in the stats' currency, plus yield and bond terms", async () => {
    data.instrumentOnce.mockResolvedValue({
      status: "ok",
      data: {
        instrument: {
          ...instrument,
          assetClass: "bond",
          couponRate: "0.05",
          maturityDate: "2030-01-15",
        },
        history: [],
        corporateActions: [],
      },
    });
    data.incomeStatsOnce.mockResolvedValue({
      status: "ok",
      data: {
        displayCurrency: "EUR",
        byInstrument: [{ instrumentId: "i1", total: "12.5" }],
        yields: [{ instrumentId: "i1", yieldOnCost: "0.04", yield: "0.03" }],
      },
    });
    render(await InstrumentIncomeSection({ id: "i1", locale: "en" }));
    expect(incomeProps.last?.dividendsReceived).toMatch(/12\.50/);
    expect(incomeProps.last?.yieldOnCost).toMatch(/4/);
    expect(incomeProps.last?.yieldCaption).toBe("yieldOnCostCaption +3.00%");
    expect(incomeProps.last?.bondInfo).toMatchObject({ label: "bondTermsLabel" });
  });

  it("income card shows the lifetime payment count beside the caption, by income type", async () => {
    data.incomeStatsOnce.mockResolvedValue({
      status: "ok",
      data: {
        displayCurrency: "EUR",
        byInstrument: [{ instrumentId: "i1", total: "38.62", paymentCount: 10 }],
        yields: [],
      },
    });
    render(await InstrumentIncomeSection({ id: "i1", locale: "en" }));
    expect(incomeProps.last?.receivedCaption).toBe(
      "incomeReceivedCaption · incomeCountDividends 10",
    );
    cleanup();
    data.instrumentOnce.mockResolvedValueOnce({
      status: "ok",
      data: {
        instrument: {
          ...instrument,
          assetClass: "bond",
          couponRate: "0.05",
          maturityDate: "2030-01-15",
        },
        history: [],
        corporateActions: [],
      },
    });
    render(await InstrumentIncomeSection({ id: "i1", locale: "en" }));
    expect(incomeProps.last?.receivedCaption).toBe("incomeReceivedCaption · incomeCountCoupons 10");
  });

  it("income card notes the withheld tax on the last payment only when non-zero", async () => {
    data.incomeStatsOnce.mockResolvedValue({
      status: "ok",
      data: {
        displayCurrency: "EUR",
        byInstrument: [{ instrumentId: "i1", total: "38.62", paymentCount: 2 }],
        yields: [],
        events: [
          { instrumentId: "i1", date: "2026-11-25", amount: "3.91", currency: "USD", tax: "0.69" },
        ],
      },
    });
    render(await InstrumentIncomeSection({ id: "i1", locale: "en" }));
    let rows = incomeProps.last?.paymentRows as { note: string }[];
    expect(rows[0]?.note).toBe("Nov 25, 2026 · withheldTaxNote $0.69");
    cleanup();
    data.incomeStatsOnce.mockResolvedValue({
      status: "ok",
      data: {
        displayCurrency: "EUR",
        byInstrument: [{ instrumentId: "i1", total: "38.62", paymentCount: 1 }],
        yields: [],
        events: [
          { instrumentId: "i1", date: "2026-11-25", amount: "3.91", currency: "USD", tax: "0" },
        ],
      },
    });
    render(await InstrumentIncomeSection({ id: "i1", locale: "en" }));
    rows = incomeProps.last?.paymentRows as { note: string }[];
    expect(rows[0]?.note).toBe("Nov 25, 2026");
  });

  it("income card gets the last payment and the next announced ex-date, never a projection", async () => {
    data.incomeStatsOnce.mockResolvedValue({
      status: "ok",
      data: {
        displayCurrency: "EUR",
        byInstrument: [{ instrumentId: "i1", total: "38.62" }],
        yields: [],
        events: [
          { instrumentId: "i1", date: "2026-08-20", amount: "3.5", currency: "USD" },
          { instrumentId: "i1", date: "2026-11-25", amount: "3.91", currency: "USD" },
        ],
        upcoming: [
          {
            instrumentId: "i1",
            kind: "dividend",
            status: "projected",
            date: "2027-01-10",
            amount: "8",
            currency: "USD",
            perShare: "0.8",
          },
          {
            instrumentId: "i1",
            kind: "dividend",
            status: "announced",
            date: "2027-02-19",
            amount: "8.3",
            currency: "USD",
            perShare: "0.83",
          },
        ],
      },
    });
    render(await InstrumentIncomeSection({ id: "i1", locale: "en" }));
    const rows = incomeProps.last?.paymentRows as { label: string; value: string; note: string }[];
    expect(rows.map((r) => r.label)).toEqual(["lastPaymentLabel", "nextExDividendLabel"]);
    expect(rows[0]).toMatchObject({ value: "$3.91", note: "Nov 25, 2026" });
    expect(rows[1]).toMatchObject({ value: "Feb 19, 2027", note: "perShareNote $0.83" });
  });

  it("income card has no payment rows when only projections or computed coupons exist", async () => {
    data.incomeStatsOnce.mockResolvedValue({
      status: "ok",
      data: {
        displayCurrency: "IDR",
        byInstrument: [],
        yields: [],
        events: [],
        upcoming: [
          {
            instrumentId: "i1",
            kind: "dividend",
            status: "grown",
            date: "2027-03-01",
            amount: "1",
            currency: "IDR",
          },
          {
            instrumentId: "i1",
            kind: "coupon",
            status: "scheduled",
            date: "2026-12-10",
            amount: "541667",
            currency: "IDR",
          },
        ],
      },
    });
    render(await InstrumentIncomeSection({ id: "i1", locale: "en" }));
    expect(incomeProps.last?.paymentRows).toEqual([]);
  });

  it("shows a floating bond's effective rate today, not a flat rate", async () => {
    // A schedule whose periods bracket today from both sides: the rate that applies
    // today is the announced one, and it is labelled as floating.
    const today = new Date().toISOString().slice(0, 10);
    const from = new Date(Date.UTC(2020, 0, 10)).toISOString().slice(0, 10);
    const to = new Date(Date.UTC(2099, 0, 10)).toISOString().slice(0, 10);
    expect(from <= today && today < to).toBe(true);
    data.instrumentOnce.mockResolvedValue({
      status: "ok",
      data: {
        instrument: {
          ...instrument,
          assetClass: "bond",
          couponRate: null,
          couponRateSchedule: {
            floorRate: "0.0675",
            periods: [{ from, to, rate: "0.07" }],
          },
          maturityDate: "2030-01-15",
        },
        history: [],
        corporateActions: [],
      },
    });
    render(await InstrumentIncomeSection({ id: "i1", locale: "en" }));
    const bondInfo = incomeProps.last?.bondInfo as { couponRate: string } | null;
    expect(bondInfo?.couponRate).toMatch(/7\.00%/);
    expect(bondInfo?.couponRate).toMatch(/floatingBadge/);
  });

  it("shows the floor rate for a floating bond outside its announced periods", async () => {
    const from = new Date(Date.UTC(2099, 0, 10)).toISOString().slice(0, 10);
    data.instrumentOnce.mockResolvedValue({
      status: "ok",
      data: {
        instrument: {
          ...instrument,
          assetClass: "bond",
          couponRate: null,
          couponRateSchedule: {
            floorRate: "0.0675",
            periods: [{ from, rate: "0.07" }],
          },
          maturityDate: "2030-01-15",
        },
        history: [],
        corporateActions: [],
      },
    });
    render(await InstrumentIncomeSection({ id: "i1", locale: "en" }));
    const bondInfo = incomeProps.last?.bondInfo as { couponRate: string } | null;
    expect(bondInfo?.couponRate).toMatch(/6\.75%/);
  });

  it("transactions table gets the scope currency and only this instrument's anomalies", async () => {
    data.anomaliesOnce.mockResolvedValue([
      { code: "oversell", severity: "error", instrumentId: "i1", transactionId: "t1" },
      { code: "oversell", severity: "error", instrumentId: "other", transactionId: "t2" },
      { code: "reconciliation_gap", severity: "warning", scope: "portfolio" },
    ]);
    render(await InstrumentTransactionsSection({ id: "i1", filters }));
    expect(screen.getByText("bannerError 1")).toBeInTheDocument();
    expect(txProps.last).toMatchObject({
      scopeCurrency: "EUR",
      showPortfolio: false,
      portfolioId: "p1",
      total: 1,
      instrumentId: "i1",
    });
    expect(txProps.last?.anomalies).toHaveLength(1);
  });

  it("shows the aggregate portfolio column when no portfolio is selected", async () => {
    data.selectedPortfolioIdOnce.mockResolvedValue(null);
    render(await InstrumentTransactionsSection({ id: "i1", filters }));
    expect(txProps.last).toMatchObject({ showPortfolio: true, portfolioId: undefined });
  });

  it("empty transactions show the empty state unless a filter is active", async () => {
    data.instrumentTxOnce.mockResolvedValue({ status: "ok", rows: [], total: 0, years: [] });
    render(await InstrumentTransactionsSection({ id: "i1", filters }));
    expect(screen.getByText("noTransactions")).toBeInTheDocument();
    expect(txProps.last).toBeNull();
    render(await InstrumentTransactionsSection({ id: "i1", filters: { page: 1, q: "x" } }));
    expect(txProps.last).not.toBeNull();
  });

  it("corporate actions know whether the viewer is an admin", async () => {
    render(await InstrumentCorporateActionsSection({ id: "i1" }));
    expect(screen.getByTestId("corp")).toHaveTextContent("1|true");
    data.meOnce.mockResolvedValue(null);
    render(await InstrumentCorporateActionsSection({ id: "i1" }));
    expect(screen.getAllByTestId("corp")[1]).toHaveTextContent("1|false");
  });

  it("open lots get their total when the lots add up to the position", async () => {
    data.scopeOnce.mockResolvedValueOnce({
      holding: {
        ...holding,
        quantity: "3",
        costBasis: "30",
        lots: [
          { acqDate: "2024-01-01", qty: "1", unitCost: "10", cost: "10" },
          { acqDate: "2024-02-01", qty: "2", unitCost: "10", cost: "20" },
        ],
      },
      displayCurrency: "EUR",
    });
    render(await InstrumentLotsSection({ id: "i1" }));
    expect(screen.getByTestId("lots")).toHaveTextContent("2|USD|total");
  });

  it("open lots get no total across depots that bought in different currencies", async () => {
    data.scopeOnce.mockResolvedValueOnce({
      holding: {
        ...holding,
        quantity: "3",
        costBasis: "30",
        lots: [
          { acqDate: "2024-01-01", qty: "1", unitCost: "10", cost: "10" },
          { acqDate: "2024-02-01", qty: "2", unitCost: "10", cost: "20" },
        ],
      },
      displayCurrency: "EUR",
      depots: [{ costCurrency: "EUR" }, { costCurrency: "USD" }],
    });
    render(await InstrumentLotsSection({ id: "i1" }));
    expect(screen.getByTestId("lots")).toHaveTextContent("2|null|no-total");
  });

  it("open lots of a merged mixed-cost-currency row carry no single currency", async () => {
    data.scopeOnce.mockResolvedValueOnce({
      holding: {
        ...holding,
        costCurrencyMixed: true,
        lots: [{ acqDate: "2024-01-01", qty: "1", unitCost: "10", cost: "10" }],
      },
      displayCurrency: "EUR",
    });
    render(await InstrumentLotsSection({ id: "i1" }));
    expect(screen.getByTestId("lots")).toHaveTextContent("1|null|no-total");
  });

  it("position body gets the holding, its depots, the scope currency and the weight", async () => {
    const depots = [{ portfolioId: "p1", name: "Depot" }];
    data.scopeOnce.mockResolvedValue({
      holding,
      aggregate: false,
      displayCurrency: "EUR",
      totalMarketValueDisplay: 400,
      depots,
    });
    render(await InstrumentPositionSection({ id: "i1" }));
    expect(screen.getByTestId("position")).toBeInTheDocument();
    expect(positionProps.last).toMatchObject({
      holding,
      depots,
      displayCurrency: "EUR",
      instrumentCurrency: "USD",
      portfolioWeight: 0.25,
    });
  });

  it("position body gets no weight without a market value", async () => {
    data.scopeOnce.mockResolvedValue({
      holding: { ...holding, marketValueDisplay: null },
      displayCurrency: "EUR",
      totalMarketValueDisplay: 400,
      depots: [],
    });
    render(await InstrumentPositionSection({ id: "i1" }));
    expect(positionProps.last?.portfolioWeight).toBeNull();
  });
});

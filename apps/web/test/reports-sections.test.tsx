import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string) => {
    const bag = (messages as unknown as Record<string, unknown>)[ns] ?? {};
    return (key: string, vals?: Record<string, unknown>) => {
      // Resolve dotted keys ("income.caption") through the nested namespace.
      const found = key
        .split(".")
        .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], bag);
      const v = typeof found === "string" ? found : key;
      return vals ? `${v}${JSON.stringify(vals)}` : v;
    };
  },
}));

const data = vi.hoisted(() => ({
  incomeReport: vi.fn(),
  tradesReport: vi.fn(),
  contributionsReport: vi.fn(),
  goldReport: vi.fn(),
  taxReport: vi.fn(),
  taxRegimeOf: vi.fn(),
  taxIdDetailReport: vi.fn(),
  taxDocumentsReport: vi.fn(),
  yearsReport: vi.fn(),
  feesReport: vi.fn(),
}));
vi.mock("@/components/reports/reports-data", () => data);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { ReportsStatus } from "../src/components/reports/reports-status";

const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );

const ok = (extra: object = {}) => ({
  status: "ok" as const,
  data: { displayCurrency: "EUR", ...extra },
});

beforeEach(() => {
  for (const fn of Object.values(data)) fn.mockReset();
  data.taxRegimeOf.mockResolvedValue("DE");
  data.taxIdDetailReport.mockResolvedValue(null);
  data.taxDocumentsReport.mockResolvedValue([]);
});

describe("Reports cards", () => {
  it("tax hero labels its income figure as all capital income before the allowance", () => {
    for (const msgs of [messages, idMessages]) {
      const hero = (msgs as unknown as { Tax: { hero: Record<string, string> } }).Tax.hero;
      expect(hero.dividendsYtdDesc).not.toContain("{allowance}");
    }
    expect(messages.Tax.hero.dividendsYtd).toMatch(/investment income/i);
    // The By-year column holds the same kind of income (dividends, coupons, interest), so
    // it carries the same name — but not one basis: the selected year is the Tf-adjusted
    // incomeYtd, earlier years are gross. The table says so in `byYear.note`.
    expect(messages.Tax.byYear.dividends).toMatch(/investment income/i);
    expect(messages.Tax.byYear.note).toMatch(/Teilfreistellung/);
    // Pin the clause that changed (the netting lands in FSA used / the tax, not in the
    // gains column) — the older ID note already had the Teilfreistellung clause.
    expect(idMessages.Tax.byYear.note).toMatch(/dengan rugi digabungkan dalam FSA terpakai/);
    expect(messages.Tax.byYear.note).toMatch(/with losses netted in FSA used/);
    // /trades shows the same all-income series.
    expect(messages.Trades.chart.income).toMatch(/investment income/i);
    expect(idMessages.Trades.chart.income).toMatch(/pendapatan investasi/i);
    // The /trades summary card is a narrower figure (dividends + coupons inside each
    // trade's holding window), so it gets its own name rather than plain "Dividends".
    expect(messages.Trades.totalDividends).toMatch(/while held/i);
    expect(messages.Tax.byYear.note).toMatch(/income and gains after the Teilfreistellung/);
    // Every other label over a dividend+coupon+interest population uses the same name, in
    // both regimes; the per-trade figure (income inside the holding window) has its own.
    for (const [msgs, income, held] of [
      [messages, /investment income/i, /while held/i],
      [idMessages, /pendapatan investasi/i, /selama dimiliki/i],
    ] as const) {
      expect(msgs.Tax.id.incomeTable.title).toMatch(income);
      expect(msgs.Tax.dividendsTable.title).toMatch(income);
      expect(msgs.Trades.dividends).toMatch(held);
      expect(msgs.Trades.totalDividends).toMatch(held);
      expect(msgs.Tax.id.hero.dividendTax).toMatch(income);
      expect(msgs.Tax.dividendsTable.empty).toMatch(income);
      expect(msgs.Tax.id.incomeTable.empty).toMatch(income);
    }
    // Sweep of the remaining labels whose population includes interest.
    expect(messages.Trades.detail.dividendsCollected).toMatch(/^income collected$/i);
    expect(idMessages.Trades.detail.dividendsCollected).toMatch(/^pendapatan diterima$/i);
    for (const [msgs, interest] of [
      [messages, /interest/i],
      [idMessages, /bunga/i],
    ] as const) {
      expect(msgs.Income.subtitle).toMatch(interest);
      expect(msgs.Income.emptyBody).toMatch(interest);
      expect(msgs.Savings.totalReturnHint).toMatch(interest);
    }
    expect(messages.Tax.hero.dividendsYtdDesc).toMatch(/before/i);
    // The ID-regime by-year column sums dividends, coupons and interest (the Indonesian
    // part), so it carries the same name — in both locales.
    expect(messages.Tax.id.byYear.income).toMatch(/investment income/i);
    expect(idMessages.Tax.id.byYear.income).toMatch(/pendapatan investasi/i);
    expect(idMessages.Tax.byYear.dividends).toMatch(/pendapatan investasi/i);
  });

  it("names the gross-contributed basis of totalReturnPct on Savings as well as Reports", () => {
    expect(messages.Savings.totalReturn).toMatch(/gross contributed/i);
    expect(idMessages.Savings.totalReturn).toMatch(/setoran kotor/i);
  });

});

describe("ReportsStatus", () => {
  function allOk() {
    data.yearsReport.mockResolvedValue(ok());
    data.feesReport.mockResolvedValue(ok());
    data.incomeReport.mockResolvedValue(ok());
    data.tradesReport.mockResolvedValue(ok());
    data.contributionsReport.mockResolvedValue(ok());
    data.taxReport.mockResolvedValue({ status: "ok", holders: [] });
    data.goldReport.mockResolvedValue(ok());
  }

  it("renders nothing when everything loaded and no FX is missing", async () => {
    allOk();
    const { container } = wrap(await ReportsStatus());
    expect(container).toBeEmptyDOMElement();
  });

  it("merges fxMissingCurrencies across the card payloads into one banner", async () => {
    allOk();
    data.incomeReport.mockResolvedValue(ok({ fxMissingCurrencies: ["USD"] }));
    data.goldReport.mockResolvedValue(ok({ fxMissingCurrencies: ["CHF", "USD"] }));
    wrap(await ReportsStatus());
    const banner = screen.getByRole("status");
    expect(banner).toHaveTextContent("CHF, USD");
  });

  it("includes the year ledger's and the fees' missing currencies", async () => {
    allOk();
    data.yearsReport.mockResolvedValue(ok({ fxMissingCurrencies: ["CAD"] }));
    data.feesReport.mockResolvedValue(ok({ fxMissingCurrencies: ["NOK"] }));
    wrap(await ReportsStatus());
    expect(screen.getByRole("status")).toHaveTextContent("CAD, NOK");
  });

  it("includes the tax payload's missing currencies (EUR allowance without a rate)", async () => {
    allOk();
    data.taxReport.mockResolvedValue({
      status: "ok",
      holders: [{ fxMissingCurrencies: ["EUR"] }],
    });
    wrap(await ReportsStatus());
    expect(screen.getByRole("status")).toHaveTextContent("EUR");
  });

  it("surfaces the first failed loader as a DataState instead of silent partial data", async () => {
    allOk();
    data.tradesReport.mockResolvedValue({ status: "rate_limited", retryAfter: 30 });
    wrap(await ReportsStatus());
    expect(screen.getByText(messages.DataState.rateLimitedTitle)).toBeInTheDocument();
  });
});

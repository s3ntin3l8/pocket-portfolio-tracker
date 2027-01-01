import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFlexXml } from "../../../src/services/ibkr/flex-parse.js";
import { mapFlexToDrafts } from "../../../src/services/ibkr/mapper.js";
import type { FlexStatement } from "../../../src/services/ibkr/flex-parse.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = join(__dirname, "../../fixtures/ibkr");
const xml = readFileSync(join(FIXTURE_DIR, "activity.xml"), "utf8");

function stmt(): FlexStatement {
  return parseFlexXml(xml)[0]!;
}

describe("mapFlexToDrafts — trades", () => {
  it("maps a BUY trade correctly", () => {
    const { drafts } = mapFlexToDrafts(stmt());
    const buy = drafts.find((d) => d.externalId === "ibkr:trade:1001")!;
    expect(buy).toBeDefined();
    expect(buy.action).toBe("buy");
    expect(buy.assetClass).toBe("equity");
    expect(buy.ticker).toBe("AAPL");
    expect(buy.isin).toBe("US0378331005");
    expect(buy.quantity).toBe("10");
    expect(buy.price).toBe("184.92");
    expect(buy.fees).toBe("0.35"); // abs(ibCommission)
    expect(buy.currency).toBe("USD");
    expect(buy.fxRate).toBe("0.9231");
    expect(buy.executedAt).toEqual(new Date("2024-02-15"));
    expect(buy.unit).toBe("shares");
    expect(buy.confidence).toBe(1);
  });

  it("maps a SELL trade correctly", () => {
    const { drafts } = mapFlexToDrafts(stmt());
    const sell = drafts.find((d) => d.externalId === "ibkr:trade:1002")!;
    expect(sell).toBeDefined();
    expect(sell.action).toBe("sell");
    // quantity is absolute even for sells
    expect(sell.quantity).toBe("5");
    expect(sell.price).toBe("213.25");
  });

  it("maps an ETF buy trade", () => {
    const { drafts } = mapFlexToDrafts(stmt());
    const etf = drafts.find((d) => d.externalId === "ibkr:trade:1003")!;
    expect(etf).toBeDefined();
    expect(etf.assetClass).toBe("etf");
    expect(etf.isin).toBe("IE00B4L5Y983");
    expect(etf.quantity).toBe("50");
    expect(etf.fees).toBe("1.25");
    expect(etf.currency).toBe("EUR");
  });

  it("skips ORDER-level rows (only EXECUTION rows)", () => {
    const s = stmt();
    // Add an ORDER-level row — should be skipped
    s.trades.push({
      assetCategory: "STK",
      symbol: "AAPL",
      tradeID: "ORDER-1",
      tradeDate: "2024-02-15",
      currency: "USD",
      quantity: "10",
      tradePrice: "184.92",
      ibCommission: "-0.35",
      buySell: "BUY",
      levelOfDetail: "ORDER",
    });
    const before = mapFlexToDrafts(stmt()).drafts.length;
    const after = mapFlexToDrafts(s).drafts.length;
    expect(after).toBe(before); // ORDER row skipped
  });
});

describe("mapFlexToDrafts — dividends and withholding tax", () => {
  it("maps a dividend and folds withholding tax into tax field", () => {
    const { drafts } = mapFlexToDrafts(stmt());
    const div = drafts.find((d) => d.externalId === "ibkr:cash:5001")!;
    expect(div).toBeDefined();
    expect(div.action).toBe("dividend");
    expect(div.ticker).toBe("AAPL");
    expect(div.isin).toBe("US0378331005");
    // IBKR's "Dividends" row (2.13) is GROSS; price must hold the NET cash actually
    // credited (gross − withholding) so downstream gross = price + tax reproduces it
    // exactly once, matching the TR/DKB convention (see packages/core/src/tax.ts).
    expect(div.price).toBe("1.81"); // net = 2.13 gross − 0.32 withholding
    expect(div.tax).toBe("0.32"); // withholding tax folded in (abs value)
    expect((Number(div.price) + Number(div.tax)).toFixed(2)).toBe("2.13"); // price + tax = gross
    expect(div.fees).toBe("0");
    expect(div.currency).toBe("USD");
    expect(div.executedAt).toEqual(new Date("2024-05-16"));
  });

  it("does not emit a separate transaction for the withholding tax row", () => {
    const { drafts } = mapFlexToDrafts(stmt());
    // transactionID 5002 is the WHT row — it must NOT appear as a standalone draft
    const wht = drafts.find((d) => d.externalId === "ibkr:cash:5002");
    expect(wht).toBeUndefined();
  });

  it("dividend without matching WHT has no tax field", () => {
    const s = stmt();
    // Remove all withholding-tax rows
    s.cashTransactions = s.cashTransactions.filter((t) => t.type !== "Withholding Tax");
    const { drafts } = mapFlexToDrafts(s);
    const div = drafts.find((d) => d.externalId === "ibkr:cash:5001");
    expect(div?.tax).toBeUndefined();
  });
});

describe("mapFlexToDrafts — withholding tax pairing", () => {
  type CashRow = FlexStatement["cashTransactions"][number];

  function row(type: string, amount: string, extra: Partial<CashRow>): CashRow {
    return {
      assetCategory: "STK",
      symbol: "AAPL",
      isin: "US0378331005",
      currency: "USD",
      dateTime: "2024-05-16",
      type,
      amount,
      ...extra,
    };
  }
  const dividend = (amount: string, extra: Partial<CashRow> = {}) =>
    row("Dividends", amount, { transactionID: "D1", ...extra });
  const tax = (amount: string, extra: Partial<CashRow> = {}) =>
    row("Withholding Tax", amount, { transactionID: "W1", ...extra });

  function mapCash(...rows: CashRow[]) {
    const s = stmt();
    s.trades = [];
    s.transfers = [];
    s.corporateActions = [];
    s.cashReport = [];
    s.cashTransactions = rows;
    return mapFlexToDrafts(s).drafts;
  }

  it("gives the same draft when the tax row comes before the dividend", () => {
    const s = stmt();
    s.cashTransactions = [...s.cashTransactions].reverse();
    const pick = (x: FlexStatement) =>
      mapFlexToDrafts(x).drafts.find((d) => d.externalId === "ibkr:cash:5001");
    expect(pick(s)).toEqual(pick(stmt()));
    expect(pick(s)!.tax).toBe("0.32");
  });

  it("nets a refund against the tax, leaving price at gross", () => {
    const drafts = mapCash(dividend("100.00"), tax("-15"), tax("15", { transactionID: "W2" }));
    expect(drafts).toHaveLength(1);
    expect(drafts[0]!.tax).toBeUndefined();
    expect(drafts[0]!.price).toBe("100.00");
  });

  it("adds several withholdings", () => {
    const [div] = mapCash(dividend("100"), tax("-15"), tax("-3", { transactionID: "W2" }));
    expect(div).toMatchObject({ tax: "18", price: "82.00" });
  });

  it("keeps two same-day dividends apart by description", () => {
    const drafts = mapCash(
      tax("-3", { description: "SPECIAL DIVIDEND - US TAX" }),
      tax("-15", { description: "ORDINARY DIVIDEND - US TAX", transactionID: "W2" }),
      dividend("100", { description: "ORDINARY DIVIDEND" }),
      dividend("20", { description: "SPECIAL DIVIDEND", transactionID: "D2" }),
    );
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toMatchObject({ externalId: "ibkr:cash:D1", tax: "15", price: "85.00" });
    expect(drafts[1]).toMatchObject({ externalId: "ibkr:cash:D2", tax: "3", price: "17.00" });
  });

  it("falls back to the first same-day dividend when no description matches", () => {
    const drafts = mapCash(
      dividend("100", { description: "A" }),
      dividend("20", { description: "B", transactionID: "D2" }),
      tax("-15", { description: "OTHER" }),
    );
    expect(drafts.map((d) => d.tax)).toEqual(["15", undefined]);
  });

  it("stages a tax row without a dividend as its own tax draft", () => {
    const drafts = mapCash(tax("-15", { description: "US TAX" }));
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      action: "tax",
      assetClass: "equity",
      price: "15",
      quantity: "0",
      ticker: "AAPL",
      isin: "US0378331005",
      name: "US TAX",
      currency: "USD",
      executedAt: new Date("2024-05-16"),
      externalId: "ibkr:cash:W1",
    });
    expect(drafts[0]!.kind).toBeUndefined();
  });

  it("sums unmatched rows per symbol and date", () => {
    const drafts = mapCash(tax("-15"), tax("5", { transactionID: "W2" }));
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ action: "tax", price: "10", externalId: "ibkr:cash:W1" });
  });

  it("maps a net unmatched refund like a positive tax reversal", () => {
    const [refund] = mapCash(tax("15"));
    expect(refund).toMatchObject({ action: "interest", assetClass: null, price: "15" });
  });

  it("produces nothing for unmatched rows that net to zero", () => {
    expect(mapCash(tax("-15"), tax("15", { transactionID: "W2" }))).toHaveLength(0);
  });

  it("derives a stable externalId without a transactionID", () => {
    const id = () => mapCash(tax("-15", { transactionID: undefined }))[0]!.externalId;
    expect(id()).toMatch(/^ibkr:cash:.+/);
    expect(id()).toBe(id());
  });

  it("does not fold a withholding row of another currency into the dividend", () => {
    const drafts = mapCash(dividend("100"), tax("-15", { currency: "EUR" }));
    expect(drafts).toHaveLength(2);
    expect(drafts[0]!.tax).toBeUndefined();
    expect(drafts[1]).toMatchObject({ action: "tax", currency: "EUR", price: "15" });
  });

  it("reports a tax row with an unparseable date", () => {
    const s = stmt();
    s.cashTransactions = [tax("-15", { dateTime: "NOTADATE" })];
    expect(mapFlexToDrafts(s).errors.map((e) => e.message)).toEqual([
      "Unparseable dateTime: NOTADATE",
    ]);
  });
});

describe("mapFlexToDrafts — cash (deposit/withdrawal/interest)", () => {
  it("maps a deposit", () => {
    const { drafts } = mapFlexToDrafts(stmt());
    const dep = drafts.find((d) => d.externalId === "ibkr:cash:6001")!;
    expect(dep).toBeDefined();
    expect(dep.action).toBe("deposit");
    expect(dep.price).toBe("10000.00");
    expect(dep.currency).toBe("EUR");
    expect(dep.executedAt).toEqual(new Date("2024-01-02"));
  });

  it("maps a withdrawal", () => {
    const { drafts } = mapFlexToDrafts(stmt());
    const wd = drafts.find((d) => d.externalId === "ibkr:cash:6002")!;
    expect(wd).toBeDefined();
    expect(wd.action).toBe("withdrawal");
    expect(wd.price).toBe("500.00"); // absolute value
    expect(wd.currency).toBe("EUR");
  });

  it("maps credit interest", () => {
    const { drafts } = mapFlexToDrafts(stmt());
    const int = drafts.find((d) => d.externalId === "ibkr:cash:7001")!;
    expect(int).toBeDefined();
    expect(int.action).toBe("interest");
    expect(int.price).toBe("18.45");
    expect(int.currency).toBe("EUR");
  });
});

describe("mapFlexToDrafts — transfers", () => {
  it("maps an incoming transfer as transfer_in", () => {
    const { drafts } = mapFlexToDrafts(stmt());
    const xfer = drafts.find((d) => d.action === "transfer_in" && d.ticker === "MSFT")!;
    expect(xfer).toBeDefined();
    expect(xfer.quantity).toBe("20");
    // costBasisPrice = 310.00 from the fixture
    expect(xfer.price).toBe("310.00");
    expect(xfer.currency).toBe("USD");
    expect(xfer.executedAt).toEqual(new Date("2024-04-01"));
    expect(xfer.confidence).toBe(0.85);
    expect(xfer.attention).toBeUndefined();
  });

  function withTransfer(fields: Record<string, string | undefined>): FlexStatement {
    const s = stmt();
    s.transfers = [
      {
        assetCategory: "STK",
        symbol: "NOCB",
        isin: "US0000000001",
        currency: "USD",
        date: "20240501",
        type: "IN",
        quantity: "8",
        transactionID: "xfer-b4",
        ...fields,
      } as FlexStatement["transfers"][number],
    ];
    return s;
  }

  it("derives the carried cost from costBasisMoney / quantity (decimal, no float)", () => {
    const { drafts } = mapFlexToDrafts(withTransfer({ costBasisMoney: "-1000.10" }));
    const xfer = drafts.find((d) => d.externalId === "ibkr:xfer:xfer-b4")!;
    expect(xfer.price).toBe("125.0125");
    expect(xfer.attention).toBeUndefined();
  });

  it("never books positionAmount (market value) as cost — flags needs_cost_basis instead (#818)", () => {
    const { drafts } = mapFlexToDrafts(withTransfer({ positionAmount: "2400" }));
    const xfer = drafts.find((d) => d.externalId === "ibkr:xfer:xfer-b4")!;
    expect(xfer.action).toBe("transfer_in");
    expect(xfer.price).toBe("0");
    expect(xfer.confidence).toBe(0.5);
    expect(xfer.attention).toEqual(["needs_cost_basis"]);
  });

  it("logs a corrupt cost-basis field distinctly and still flags needs_cost_basis", () => {
    const writes: string[] = [];
    const spy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      writes.push(String(chunk));
      return true;
    });
    try {
      const { drafts } = mapFlexToDrafts(withTransfer({ costBasisMoney: "n/a" }));
      const xfer = drafts.find((d) => d.externalId === "ibkr:xfer:xfer-b4")!;
      expect(xfer.attention).toEqual(["needs_cost_basis"]);
    } finally {
      spy.mockRestore();
    }
    const logged = writes
      .map((w) => JSON.parse(w))
      .find((e) => e.event === "ibkr_invalid_cost_basis");
    expect(logged).toMatchObject({ transactionID: "xfer-b4", field: "costBasisMoney", raw: "n/a" });
  });

  it("does not flag an outbound transfer without cost basis (it leaves at average cost)", () => {
    const { drafts } = mapFlexToDrafts(withTransfer({ type: "OUT", positionAmount: "2400" }));
    const xfer = drafts.find((d) => d.externalId === "ibkr:xfer:xfer-b4")!;
    expect(xfer.action).toBe("transfer_out");
    expect(xfer.price).toBe("0");
    expect(xfer.attention).toBeUndefined();
  });
});

describe("mapFlexToDrafts — errors", () => {
  it("reports an error for an unparseable trade date", () => {
    const s = stmt();
    s.trades.push({
      assetCategory: "STK",
      symbol: "X",
      tradeID: "BAD",
      tradeDate: "NOTADATE",
      currency: "USD",
      quantity: "1",
      tradePrice: "100",
      ibCommission: "0",
      buySell: "BUY",
    });
    const { errors } = mapFlexToDrafts(s);
    expect(errors.some((e) => e.message.includes("tradeDate"))).toBe(true);
  });
});

describe("mapFlexToDrafts — asset categories and multiplier", () => {
  function mapTrade(overrides: Partial<FlexStatement["trades"][number]>) {
    const s = stmt();
    const base = mapFlexToDrafts(s);
    s.trades.push({
      assetCategory: "STK",
      symbol: "TEST",
      tradeID: "CAT-1",
      tradeDate: "2024-02-15",
      currency: "USD",
      quantity: "1",
      tradePrice: "2.5",
      ibCommission: "0",
      buySell: "BUY",
      ...overrides,
    });
    const { drafts, errors } = mapFlexToDrafts(s);
    return {
      added: drafts.filter((d) => !base.drafts.some((b) => b.externalId === d.externalId)),
      errors,
    };
  }

  it.each(["CASH", "cash", "FUT", "CFD"])("skips a %s trade without an error", (category) => {
    const { added, errors } = mapTrade({ assetCategory: category, symbol: "EUR.USD" });
    expect(added).toHaveLength(0);
    expect(errors).toHaveLength(0);
  });

  it.each(["OPT", "FOP", "WAR"])("books a %s trade at price × multiplier", (category) => {
    const { added, errors } = mapTrade({ assetCategory: category, multiplier: "100" });
    expect(errors).toHaveLength(0);
    expect(added[0]).toMatchObject({ assetClass: "derivative", price: "250", quantity: "1" });
  });

  it.each([undefined, "", "1"])("leaves a WAR price as is with multiplier %j", (multiplier) => {
    const { added, errors } = mapTrade({ assetCategory: "WAR", multiplier });
    expect(errors).toHaveLength(0);
    expect(added[0]!.price).toBe("2.5");
  });

  it.each([undefined, "", "0", "abc"])("rejects an OPT trade with multiplier %j", (multiplier) => {
    const { added, errors } = mapTrade({ assetCategory: "OPT", multiplier });
    expect(added).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain("TEST");
    expect(errors[0]!.message).toContain("'Multiplier' field in the Flex query's Trades section");
  });

  it("rejects an unknown category, naming it and the symbol", () => {
    const { added, errors } = mapTrade({ assetCategory: "XYZ" });
    expect(added).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain("XYZ");
    expect(errors[0]!.message).toContain("TEST");
  });

  it("keeps the equity default for an empty category", () => {
    const { added } = mapTrade({ assetCategory: "" });
    expect(added[0]!.assetClass).toBe("equity");
  });
});

describe("mapFlexToDrafts — full fixture totals", () => {
  it("produces the expected number of drafts from the activity fixture", () => {
    const { drafts, errors } = mapFlexToDrafts(stmt());
    // 3 trades + 1 dividend (WHT folded) + 1 deposit + 1 withdrawal + 1 interest + 1 transfer = 8
    expect(drafts).toHaveLength(8);
    // No parse errors from the well-formed fixture
    expect(errors).toHaveLength(0);
  });

  it("all draft externalIds are unique", () => {
    const { drafts } = mapFlexToDrafts(stmt());
    const ids = drafts.map((d) => d.externalId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("does NOT emit an opening balance when CashReport rows have no startingCash", () => {
    // activity.xml CashReport rows carry only endingCash → nothing to book.
    const { drafts } = mapFlexToDrafts(stmt());
    expect(drafts.some((d) => d.externalId?.startsWith("ibkr:opening:"))).toBe(false);
  });
});

const emptyXml = readFileSync(join(FIXTURE_DIR, "activity-opening-empty.xml"), "utf8");
const percurXml = readFileSync(join(FIXTURE_DIR, "activity-opening-percur.xml"), "utf8");

describe("mapFlexToDrafts — opening cash balance", () => {
  it("books a BASE_SUMMARY-only standing balance as one deposit in the base currency", () => {
    const { drafts, errors } = mapFlexToDrafts(parseFlexXml(emptyXml)[0]!);
    expect(errors).toHaveLength(0);
    const opening = drafts.filter((d) => d.externalId?.startsWith("ibkr:opening:"));
    expect(opening).toHaveLength(1);
    const o = opening[0]!;
    expect(o.action).toBe("deposit");
    expect(o.assetClass).toBeNull();
    expect(o.currency).toBe("EUR"); // BASE_SUMMARY → AccountInformation base currency
    expect(o.price).toBe("9.9981");
    expect(o.quantity).toBe("0");
    expect(o.name).toBe("IBKR opening balance");
    expect(o.externalId).toBe("ibkr:opening:U6794520:EUR");
    expect(o.executedAt).toEqual(new Date("2025-06-26")); // statement fromDate
  });

  it("uses the portfolio baseCurrency fallback when the statement lacks AccountInformation", () => {
    const s = parseFlexXml(emptyXml)[0]!;
    s.baseCurrency = ""; // simulate missing <AccountInformation>
    const { drafts } = mapFlexToDrafts(s, { baseCurrency: "EUR" });
    const opening = drafts.find((d) => d.externalId === "ibkr:opening:U6794520:EUR")!;
    expect(opening).toBeDefined();
    expect(opening.currency).toBe("EUR");
  });

  it("flags an issue (no draft) when BASE_SUMMARY can't be resolved to a base currency", () => {
    const s = parseFlexXml(emptyXml)[0]!;
    s.baseCurrency = "";
    const { drafts, errors } = mapFlexToDrafts(s); // no fallback base currency
    expect(drafts.some((d) => d.externalId?.startsWith("ibkr:opening:"))).toBe(false);
    expect(errors.some((e) => e.message.includes("opening balance not booked"))).toBe(true);
  });

  it("flags 'no Starting Cash column' when an empty account has only endingCash", () => {
    // Resolvable currency (BASE_SUMMARY → EUR) but the Flex query omitted Starting Cash:
    // the standing balance would silently vanish, so surface an actionable issue.
    const s = parseFlexXml(emptyXml)[0]!;
    s.cashReport = s.cashReport.map(({ startingCash: _omit, ...r }) => r);
    const { drafts, errors } = mapFlexToDrafts(s);
    expect(drafts).toHaveLength(0);
    expect(errors.some((e) => e.message.includes("Starting Cash"))).toBe(true);
  });

  it("does not nag about Starting Cash on a normal statement with activity", () => {
    // activity.xml CashReport rows also lack startingCash, but it has trades/cash flows,
    // so the empty-account diagnostic must not fire (errors stay 0).
    const { errors } = mapFlexToDrafts(stmt());
    expect(errors).toHaveLength(0);
  });

  it("books one opening deposit per real currency and ignores BASE_SUMMARY", () => {
    const { drafts, errors } = mapFlexToDrafts(parseFlexXml(percurXml)[0]!);
    expect(errors).toHaveLength(0);
    const opening = drafts.filter((d) => d.externalId?.startsWith("ibkr:opening:"));
    // EUR + USD real rows → 2 openings; the BASE_SUMMARY aggregate is NOT double-counted.
    expect(opening).toHaveLength(2);
    const eur = opening.find((d) => d.currency === "EUR")!;
    const usd = opening.find((d) => d.currency === "USD")!;
    expect(eur.price).toBe("1000.00");
    expect(eur.externalId).toBe("ibkr:opening:U7777777:EUR");
    expect(usd.price).toBe("500.00");
    expect(usd.externalId).toBe("ibkr:opening:U7777777:USD");
  });

  it("skips a zero startingCash row", () => {
    const s = parseFlexXml(percurXml)[0]!;
    s.cashReport = s.cashReport.map((r) => ({ ...r, startingCash: "0" }));
    const { drafts } = mapFlexToDrafts(s);
    expect(drafts.some((d) => d.externalId?.startsWith("ibkr:opening:"))).toBe(false);
  });

  it("books a negative standing balance (margin/debit) as a withdrawal, not a deposit", () => {
    const s = parseFlexXml(emptyXml)[0]!;
    s.cashReport = s.cashReport.map((r) => ({ ...r, startingCash: "-250.00" }));
    const { drafts } = mapFlexToDrafts(s);
    const opening = drafts.find((d) => d.externalId === "ibkr:opening:U6794520:EUR")!;
    expect(opening).toBeDefined();
    expect(opening.action).toBe("withdrawal");
    expect(opening.price).toBe("250.00"); // absolute amount
  });
});

describe("mapFlexToDrafts — decimal sums (audit B12)", () => {
  it("sums commission + trade taxes as Decimal (0.1 + 0.2 = 0.3, not 0.30000000000000004)", () => {
    const s = stmt();
    s.trades.push({
      assetCategory: "STK",
      symbol: "AAPL",
      tradeID: "DEC-1",
      tradeDate: "2024-03-01",
      currency: "USD",
      quantity: "1",
      tradePrice: "100",
      ibCommission: "-0.1",
      taxes: "-0.2",
      buySell: "BUY",
      levelOfDetail: "EXECUTION",
    });
    const d = mapFlexToDrafts(s).drafts.find((x) => x.externalId === "ibkr:trade:DEC-1")!;
    expect(d.fees).toBe("0.3");
    // Parity with the old float path on a non-drifting fixture.
    const buy = mapFlexToDrafts(stmt()).drafts.find((x) => x.externalId === "ibkr:trade:1001")!;
    expect(buy.fees).toBe(String(Math.abs(-0.35) + Math.abs(0)));
  });

  it("accumulates several withholding rows for one dividend as Decimal", () => {
    const s = stmt();
    s.cashTransactions = s.cashTransactions.filter((t) => t.type !== "Withholding Tax");
    for (const [id, amount] of [
      ["5101", "-0.1"],
      ["5102", "-0.2"],
    ] as const) {
      s.cashTransactions.push({
        assetCategory: "STK",
        symbol: "AAPL",
        isin: "US0378331005",
        currency: "USD",
        amount,
        dateTime: "2024-05-16",
        type: "Withholding Tax",
        transactionID: id,
      });
    }
    const div = mapFlexToDrafts(s).drafts.find((x) => x.externalId === "ibkr:cash:5001")!;
    expect(div.tax).toBe("0.3"); // float: 0.30000000000000004
    expect(div.price).toBe("1.83"); // 2.13 − 0.3
  });
});

describe("mapFlexToDrafts — corporate actions and cancelled trades", () => {
  function mapCa(overrides: Partial<FlexStatement["corporateActions"][number]>) {
    const s = stmt();
    s.corporateActions = [
      {
        assetCategory: "STK",
        symbol: "SPLT",
        currency: "USD",
        type: "FS",
        dateTime: "2024-03-01",
        actionDescription: "SPLT SPLIT",
        quantity: "100",
        transactionID: "CA-1",
        ...overrides,
      },
    ];
    const { drafts, errors } = mapFlexToDrafts(s);
    return { added: drafts.filter((d) => d.externalId === "ibkr:ca:CA-1"), errors };
  }

  it("maps a forward split as a low-confidence bonus draft", () => {
    const { added, errors } = mapCa({});
    expect(errors).toHaveLength(0);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ action: "bonus", quantity: "100", confidence: 0.5 });
  });

  it("reports a reverse split instead of drafting it", () => {
    const { added, errors } = mapCa({ type: "RS", quantity: "-90" });
    expect(added).toHaveLength(0);
    expect(errors).toHaveLength(1);
    for (const part of ["SPLT", "2024-03-01", "-90", "SPLT SPLIT", "by hand"]) {
      expect(errors[0]!.message).toContain(part);
    }
  });

  it("reports an RS row even with a positive quantity", () => {
    const { added, errors } = mapCa({ type: "RS", quantity: "90" });
    expect(added).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain("Reverse split not imported");
  });

  it("reports a split row with an unparseable date instead of dropping it", () => {
    const { added, errors } = mapCa({ dateTime: "garbage" });
    expect(added).toHaveLength(0);
    expect(errors).toHaveLength(1);
    for (const part of ["Split not imported", "garbage", "SPLT", "SPLT SPLIT"]) {
      expect(errors[0]!.message).toContain(part);
    }
  });

  it("reports a split row with neither symbol nor ISIN instead of dropping it", () => {
    const { added, errors } = mapCa({ symbol: undefined, isin: undefined });
    expect(added).toHaveLength(0);
    expect(errors).toHaveLength(1);
    for (const part of ["Split not imported", "2024-03-01", "SPLT SPLIT"]) {
      expect(errors[0]!.message).toContain(part);
    }
  });

  it.each([undefined, "", "0", "-0", "abc", "NaN"])(
    "reports a split with quantity %j",
    (quantity) => {
      const { added, errors } = mapCa({ quantity });
      expect(added).toHaveLength(0);
      expect(errors).toHaveLength(1);
      expect(errors[0]!.message).toContain("SPLT");
    },
  );

  it("reports a corporate action of another type", () => {
    const { added, errors } = mapCa({ type: "TC" });
    expect(added).toHaveLength(0);
    expect(errors).toHaveLength(1);
    for (const part of ["TC", "SPLT", "2024-03-01", "SPLT SPLIT"]) {
      expect(errors[0]!.message).toContain(part);
    }
  });

  it.each([
    ["BUY", "10"],
    ["SELL", "-10"],
  ])("drafts a %s once and reports its cancellation row", (side, quantity) => {
    const s = stmt();
    const trade = {
      assetCategory: "STK",
      symbol: "CXL",
      tradeID: "C-1",
      tradeDate: "2024-02-15",
      currency: "USD",
      quantity,
      tradePrice: "100",
      ibCommission: "0",
      buySell: side,
    };
    s.trades = [trade, { ...trade, tradeID: "C-2", buySell: `${side} (Ca.)` }];
    const { drafts, errors } = mapFlexToDrafts(s);
    expect(drafts.filter((d) => d.ticker === "CXL")).toHaveLength(1);
    expect(errors).toHaveLength(1);
    for (const part of ["CXL", "2024-02-15", quantity, "C-2", "removed by hand"]) {
      expect(errors[0]!.message).toContain(part);
    }
  });
});

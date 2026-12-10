import { describe, it, expect } from "vitest";
import {
  formatMoney,
  receiptFigures,
  receiptKind,
  stripGrouping,
  toDecimal,
  toRaw,
  workedOutPrice,
  workedOutTotal,
} from "../src/components/add-transaction-form/totals";

describe("stripGrouping", () => {
  it("parses a grouped string back to a number", () => {
    expect(stripGrouping("1,234.5")).toBe(1234.5);
  });
  it("returns NaN for blank input", () => {
    expect(stripGrouping("")).toBeNaN();
    expect(stripGrouping(null)).toBeNaN();
  });
});

const str = (d: { toFixed: () => string } | null | undefined) => (d ? d.toFixed() : null);
const line = (f: ReturnType<typeof receiptFigures>, key: string) =>
  f.lines.find((l) => l.key === key);

describe("receiptFigures", () => {
  it("buy: quantity × price + fees, exact decimals", () => {
    const f = receiptFigures("buy", "10", "128.44", "1", "");
    expect(str(line(f, "subtotal")?.amount)).toBe("1284.4");
    expect(str(line(f, "fees")?.amount)).toBe("1");
    expect(line(f, "tax")).toBeUndefined();
    expect(str(f.total)).toBe("1285.4");
    expect(f.totalKey).toBe("total");
  });

  it("buy: an edited row's tax is still on the receipt", () => {
    const f = receiptFigures("buy", "10", "100", "5", "2");
    expect(str(f.total)).toBe("1007");
    expect(str(line(f, "tax")?.amount)).toBe("2");
  });

  it("sell: quantity × price − fees − tax, what you receive", () => {
    const f = receiptFigures("sell", "10", "100", "5", "2");
    expect(str(f.total)).toBe("993");
    expect(line(f, "fees")?.minus).toBe(true);
    expect(line(f, "tax")?.minus).toBe(true);
    expect(f.totalKey).toBe("receive");
  });

  it("does not lose a cent the way floats do", () => {
    const f = receiptFigures("buy", "3", "0.1", "0.2", "");
    expect(str(f.total)).toBe("0.5");
  });

  it("savings_plan adds up like a buy", () => {
    expect(str(receiptFigures("savings_plan", "2", "50", "1", "").total)).toBe("101");
  });

  it("transfer: quantity × carried cost basis, no fees or tax", () => {
    const f = receiptFigures("transfer_in", "10", "50", "999", "999");
    expect(str(f.total)).toBe("500");
    expect(f.lines.map((l) => l.key)).toEqual(["subtotal"]);
    expect(f.totalKey).toBe("carried");
  });

  it("income: the net payment received, gross = net + tax withheld", () => {
    const f = receiptFigures("dividend", "", "212.5", "", "37.5");
    expect(str(f.total)).toBe("212.5");
    expect(str(line(f, "gross")?.amount)).toBe("250");
    expect(f.totalKey).toBe("received");
  });

  it("loan repayment: principal + margin", () => {
    const f = receiptFigures("loan_repayment", "", "1000", "25", "");
    expect(str(f.total)).toBe("1025");
  });

  it("cash: the amount", () => {
    expect(str(receiptFigures("deposit", "", "100", "", "").total)).toBe("100");
  });

  it("has no total until the figures it needs are typed", () => {
    expect(receiptFigures("buy", "10", "", "0", "0").total).toBeNull();
    expect(receiptFigures("dividend", "", "", "0", "0").total).toBeNull();
    expect(line(receiptFigures("buy", "", "", "", ""), "fees")?.amount).toBeNull();
  });
});

describe("worked-out quantity × price = total", () => {
  it("works the total out from quantity and price", () => {
    expect(workedOutTotal("10", "128.44")).toBe("1284.4");
    expect(workedOutTotal("10", "")).toBe("");
  });
  it("works the price out from the total, to 8 decimals, half-up, trailing zeros trimmed", () => {
    expect(workedOutPrice("1285.40", "10")).toBe("128.54");
    expect(workedOutPrice("100", "3")).toBe("33.33333333");
    expect(workedOutPrice("200", "3")).toBe("66.66666667");
    expect(workedOutPrice("100", "0")).toBe("");
    expect(workedOutPrice("", "3")).toBe("");
  });
  it("reads the form's raw strings only", () => {
    expect(toDecimal("abc")).toBeNull();
    expect(toDecimal("-")).toBeNull();
    expect(str(toDecimal("1e3"))).toBe("1000");
    expect(toRaw(toDecimal("1.50000")!)).toBe("1.5");
  });
});

describe("receiptKind", () => {
  it("reads a legacy share receipt as a transfer", () => {
    expect(receiptKind("bonus")).toBe("transfer");
    expect(receiptKind("interest")).toBe("cash");
    expect(receiptKind("coupon")).toBe("income");
  });
});

describe("formatMoney", () => {
  it("IDR has no decimal places", () => {
    // Intl separates a currency code/symbol from the digits with a non-breaking space.
    expect(formatMoney(1234, "IDR")).toBe("IDR 1,234");
  });
  it("other currencies show 2 decimal places", () => {
    expect(formatMoney(1234.5, "USD")).toBe("$1,234.50");
  });
  it("groups the digits the way the app locale does", () => {
    expect(formatMoney(1234.56, "USD", "en")).toBe("$1,234.56");
    expect(formatMoney(1234.56, "USD", "id")).toBe("US$1.234,56");
  });
  it("returns an empty string for non-finite input", () => {
    expect(formatMoney(NaN, "USD")).toBe("");
  });
});

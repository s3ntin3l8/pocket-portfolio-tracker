import { describe, expect, it } from "vitest";
import { formatMapAmount } from "../src/lib/holdings-map/format";
import { NO_FIGURE, parseDecimal } from "../src/lib/holdings-map/decimal";
import { formatMoneyCompact } from "../src/lib/utils";

describe("formatMapAmount (English)", () => {
  it.each([
    [0, "€0"],
    [8, "€8"],
    [999, "€999"],
    [999.4, "€999"],
    [999.5, "€1.0k"],
    [1000, "€1.0k"],
    [8456, "€8.5k"],
    [8449.99, "€8.4k"],
    [15685.24, "€15.7k"],
    [999_949, "€999.9k"],
    [999_950, "€1.0M"],
    [1_250_000, "€1.3M"],
    [3_400_000_000, "€3.4B"],
    [7_200_000_000_000, "€7.2T"],
    [-8456, "-€8.5k"],
    [-0.4, "€0"],
    [-12, "-€12"],
  ])("%s → %s", (value, expected) => {
    expect(formatMapAmount(value, "EUR", "en")).toBe(expected);
  });

  it("accepts decimal strings", () => {
    expect(formatMapAmount("8456.00", "EUR", "en")).toBe("€8.5k");
    expect(formatMapAmount("999.49999", "EUR", "en")).toBe("€999");
  });

  it("puts the suffix after the number, wherever the currency sign sits", () => {
    expect(formatMapAmount(8456, "USD", "en")).toBe("$8.5k");
    expect(formatMapAmount(8_456_000, "IDR", "en")).toBe("IDR\u00a08.5M");
    expect(formatMapAmount(8456, "EUR", "de")).toBe("8,5k\u00a0€");
  });
});

describe("formatMapAmount (Indonesian)", () => {
  it.each([
    [999, "€999"],
    [1000, "€1,0\u00a0rb"],
    [8456, "€8,5\u00a0rb"],
    [999_950, "€1,0\u00a0jt"],
    [1_250_000, "€1,3\u00a0jt"],
    [3_400_000_000, "€3,4\u00a0M"],
    [7_200_000_000_000, "€7,2\u00a0T"],
    [-8456, "-€8,5\u00a0rb"],
  ])("%s → %s", (value, expected) => {
    expect(formatMapAmount(value, "EUR", "id")).toBe(expected);
  });

  it("formats rupiah", () => {
    expect(formatMapAmount(8_456_000, "IDR", "id")).toBe("Rp\u00a08,5\u00a0jt");
    expect(formatMapAmount(950, "IDR", "id")).toBe("Rp\u00a0950");
    expect(formatMapAmount(8456, "EUR", "id-ID")).toBe("€8,5\u00a0rb");
  });
});

describe("formatMapAmount with no figure", () => {
  it.each([
    ["an empty string", ""],
    ["a blank string", " "],
    ["an unparseable string", "n/a"],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["the string Infinity", "Infinity"],
    ["null", null],
    ["undefined", undefined],
  ])("prints the table dash for %s", (_label, value) => {
    expect(formatMapAmount(value, "EUR", "en")).toBe(NO_FIGURE);
    expect(formatMapAmount(value, "IDR", "id")).toBe(NO_FIGURE);
  });

  it("uses the em dash the tables print", () => {
    expect(NO_FIGURE).toBe("\u2014");
  });

  it("still formats a padded decimal string", () => {
    expect(formatMapAmount(" 8456 ", "EUR", "en")).toBe("€8.5k");
  });
});

describe("parseDecimal", () => {
  it("parses numbers and decimal strings exactly", () => {
    expect(parseDecimal("0.1")!.plus(parseDecimal("0.2")!).toString()).toBe("0.3");
    expect(parseDecimal(12.5)!.toString()).toBe("12.5");
    expect(parseDecimal("-1e-3")!.toString()).toBe("-0.001");
  });
});

describe("formatMoneyCompact is unchanged", () => {
  it("still starts compacting at one million", () => {
    expect(formatMoneyCompact(8456, "EUR", "en")).toBe("€8,456.00");
    expect(formatMoneyCompact(1_250_000, "EUR", "en")).toBe("€1.25M");
  });
});

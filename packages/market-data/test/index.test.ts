import { describe, it, expect } from "vitest";
import {
  ASSET_CLASSES,
  isAssetClass,
  isIsin,
  isWkn,
  findGaps,
  assetClassFromType,
  isIdxEtfSymbol,
  mapExchange,
  normalizeQuoteCurrency,
  resolveCryptoIsin,
  PRICEABLE_FOREIGN_MARKETS,
  isKnownMarket,
} from "../src/index.js";

describe("asset classes", () => {
  it("lists and narrows asset classes", () => {
    expect(ASSET_CLASSES).toContain("gold");
    expect(isAssetClass("bond")).toBe(true);
    expect(isAssetClass("nope")).toBe(false);
  });
});

describe("normalizeQuoteCurrency", () => {
  it("passes through standard major-currency codes unchanged (divisor 1)", () => {
    expect(normalizeQuoteCurrency("USD")).toEqual({ currency: "USD", divisor: 1 });
    expect(normalizeQuoteCurrency("EUR")).toEqual({ currency: "EUR", divisor: 1 });
    expect(normalizeQuoteCurrency("GBP")).toEqual({ currency: "GBP", divisor: 1 });
    expect(normalizeQuoteCurrency("IDR")).toEqual({ currency: "IDR", divisor: 1 });
    expect(normalizeQuoteCurrency("ILS")).toEqual({ currency: "ILS", divisor: 1 });
  });

  it("folds GBp pence (Yahoo format) to GBP with divisor 100", () => {
    expect(normalizeQuoteCurrency("GBp")).toEqual({ currency: "GBP", divisor: 100 });
  });

  it("folds GBX pence (alternate/EODHD format) to GBP with divisor 100", () => {
    expect(normalizeQuoteCurrency("GBX")).toEqual({ currency: "GBP", divisor: 100 });
  });

  it("folds South African cents (ZAc) to ZAR with divisor 100", () => {
    expect(normalizeQuoteCurrency("ZAc")).toEqual({ currency: "ZAR", divisor: 100 });
  });

  it("folds Israeli agorot (ILA / ILs) to ILS with divisor 100", () => {
    expect(normalizeQuoteCurrency("ILA")).toEqual({ currency: "ILS", divisor: 100 });
    expect(normalizeQuoteCurrency("ILs")).toEqual({ currency: "ILS", divisor: 100 });
  });

  it("preserves leading/trailing whitespace-trimmed codes", () => {
    expect(normalizeQuoteCurrency(" USD ")).toEqual({ currency: "USD", divisor: 1 });
    expect(normalizeQuoteCurrency(" GBp ")).toEqual({ currency: "GBP", divisor: 100 });
  });
});

describe("isIsin", () => {
  it("matches 12-char ISINs and rejects anything else", () => {
    expect(isIsin("US0378331005")).toBe(true);
    expect(isIsin("id1000109507")).toBe(true); // case-insensitive
    expect(isIsin("BBCA")).toBe(false);
    expect(isIsin("US037833100")).toBe(false); // too short
  });
});

describe("mapExchange", () => {
  it("maps EU/EEA venues to their trading currency (case-insensitive)", () => {
    expect(mapExchange("AMS")).toMatchObject({ market: "AMS", currency: "EUR" }); // Euronext Amsterdam
    expect(mapExchange("XAMS")).toMatchObject({ market: "AMS", currency: "EUR" });
    expect(mapExchange("par")).toMatchObject({ market: "PAR", currency: "EUR" }); // Euronext Paris
    expect(mapExchange("XPAR")).toMatchObject({ market: "PAR", currency: "EUR" });
    expect(mapExchange("MIL")).toMatchObject({ market: "MIL", currency: "EUR" }); // Borsa Italiana
    expect(mapExchange("MTA")).toMatchObject({ market: "MIL", currency: "EUR" });
    expect(mapExchange("XMIL")).toMatchObject({ market: "MIL", currency: "EUR" });
    expect(mapExchange("MCE")).toMatchObject({ market: "MCE", currency: "EUR" }); // BME Madrid
    expect(mapExchange("BME")).toMatchObject({ market: "MCE", currency: "EUR" });
    expect(mapExchange("XMAD")).toMatchObject({ market: "MCE", currency: "EUR" });
    expect(mapExchange("STU")).toMatchObject({ market: "STU", currency: "EUR" }); // Börse Stuttgart
    expect(mapExchange("XSTU")).toMatchObject({ market: "STU", currency: "EUR" });
    expect(mapExchange("EBS")).toMatchObject({ market: "SWX", currency: "CHF" }); // SIX Swiss
    expect(mapExchange("XSWX")).toMatchObject({ market: "SWX", currency: "CHF" });
    expect(mapExchange("SIX")).toMatchObject({ market: "SWX", currency: "CHF" });
    expect(mapExchange("GER")).toMatchObject({ market: "XETRA", currency: "EUR" });
    expect(mapExchange("FSX")).toMatchObject({ market: "XETRA", currency: "EUR" });
    expect(mapExchange("XFRA")).toMatchObject({ market: "XETRA", currency: "EUR" });
    expect(mapExchange("AMEX")).toMatchObject({ market: "US", currency: "USD" });
  });

  it("leaves London (LSE) unmapped — its listings mix currencies", () => {
    expect(mapExchange("LSE")).toBeUndefined();
    expect(mapExchange(undefined)).toBeUndefined();
  });
});

describe("resolveCryptoIsin", () => {
  it("extracts the ticker from Trade Republic synthetic crypto ISINs", () => {
    expect(resolveCryptoIsin("XF000BTC0017")).toEqual({
      symbol: "BTC",
      market: "CRYPTO",
      assetClass: "crypto",
    });
    expect(resolveCryptoIsin("XF000ETH0019")).toEqual({
      symbol: "ETH",
      market: "CRYPTO",
      assetClass: "crypto",
    });
    expect(resolveCryptoIsin("xf000eth0019")).toMatchObject({ symbol: "ETH" }); // case-insensitive
  });

  it("returns undefined for a normal ISIN or empty input", () => {
    expect(resolveCryptoIsin("US7561091049")).toBeUndefined(); // Realty Income
    expect(resolveCryptoIsin("IE00BK5BQT80")).toBeUndefined(); // a UCITS ETF
    expect(resolveCryptoIsin(null)).toBeUndefined();
    expect(resolveCryptoIsin("")).toBeUndefined();
  });
});

describe("PRICEABLE_FOREIGN_MARKETS", () => {
  it("covers the venues we adopt over the broker's Xetra default, and excludes EU venues", () => {
    expect(PRICEABLE_FOREIGN_MARKETS.has("US")).toBe(true);
    expect(PRICEABLE_FOREIGN_MARKETS.has("CRYPTO")).toBe(true);
    expect(PRICEABLE_FOREIGN_MARKETS.has("XETRA")).toBe(false);
    expect(PRICEABLE_FOREIGN_MARKETS.has("PAR")).toBe(false);
  });
});

describe("isKnownMarket", () => {
  it("returns true for all recognised internal market codes", () => {
    // Exchange-derived markets
    expect(isKnownMarket("IDX")).toBe(true);
    expect(isKnownMarket("US")).toBe(true);
    expect(isKnownMarket("XETRA")).toBe(true);
    expect(isKnownMarket("AMS")).toBe(true);
    expect(isKnownMarket("PAR")).toBe(true);
    expect(isKnownMarket("MIL")).toBe(true);
    expect(isKnownMarket("MCE")).toBe(true);
    expect(isKnownMarket("STU")).toBe(true);
    expect(isKnownMarket("SWX")).toBe(true);
    expect(isKnownMarket("SGX")).toBe(true);
    // Gold and crypto markets not in EXCHANGE_MAP
    expect(isKnownMarket("XAU")).toBe(true);
    expect(isKnownMarket("ANTAM")).toBe(true);
    expect(isKnownMarket("GALERI24")).toBe(true);
    expect(isKnownMarket("UBS")).toBe(true);
    expect(isKnownMarket("CRYPTO")).toBe(true);
  });

  it("returns false for raw provider exchange codes and unknown strings", () => {
    // Raw OpenFIGI / TwelveData exchCode values that must not leak into instrument rows
    expect(isKnownMarket("PE")).toBe(false); // the AMZN-on-Xetra bug case
    expect(isKnownMarket("XLON")).toBe(false); // LSE — deliberately unmapped
    expect(isKnownMarket("GR")).toBe(false); // OpenFIGI exchCode for Xetra, not the internal code
    expect(isKnownMarket("")).toBe(false);
    expect(isKnownMarket("UNKNOWN")).toBe(false);
  });
});

describe("assetClassFromType", () => {
  it("classifies an OpenFIGI ETP (UCITS ETF) as etf even when tagged 'Mutual Fund'", () => {
    expect(assetClassFromType("ETP Mutual Fund Equity")).toBe("etf");
  });

  it("classifies an exchange-traded reksa dana as etf", () => {
    expect(assetClassFromType("Exchange Traded Reksa Dana")).toBe("etf");
    expect(assetClassFromType("Exchange-Traded Fund")).toBe("etf");
  });

  it("still classifies a genuine open-end fund as mutual_fund", () => {
    expect(assetClassFromType("Open-End Fund Mutual Fund Equity")).toBe("mutual_fund");
    expect(assetClassFromType("Reksa Dana")).toBe("mutual_fund");
  });

  it("defaults unknown/empty types to equity", () => {
    expect(assetClassFromType("Common Stock")).toBe("equity");
    expect(assetClassFromType(null)).toBe("equity");
  });

  // IDX KIK ETF heuristic (#120): plain "Reksa Dana" type + IDX ETF ticker → etf.
  it("upgrades a 'Reksa Dana' type to etf when the IDX symbol matches the ETF ticker convention", () => {
    expect(assetClassFromType("Reksa Dana", { symbol: "XIIT", market: "IDX" })).toBe("etf");
    expect(assetClassFromType("Reksa Dana", { symbol: "XIJI", market: "IDX" })).toBe("etf");
    expect(assetClassFromType("Reksa Dana", { symbol: "R-LQ45X", market: "IDX" })).toBe("etf");
  });

  it("keeps a genuine open-end reksa dana as mutual_fund even with IDX market context", () => {
    // NAV-keyed fund codes are never 4-char X-prefixed or R- prefixed.
    expect(
      assetClassFromType("Reksa Dana", { symbol: "SCHRODER-DANA-PRESTASI", market: "IDX" }),
    ).toBe("mutual_fund");
    expect(assetClassFromType("Reksa Dana", { symbol: "BBCA", market: "IDX" })).toBe("mutual_fund");
  });

  it("does NOT upgrade a non-IDX mutual_fund even if the symbol pattern matches (false-positive guard)", () => {
    // E.g. NYSE "X" (US Steel) should never become etf.
    expect(assetClassFromType("Mutual Fund", { symbol: "XYZW", market: "US" })).toBe("mutual_fund");
    expect(assetClassFromType("Reksa Dana", { symbol: "XIIT", market: "XETRA" })).toBe(
      "mutual_fund",
    );
  });

  it("remains backwards-compatible when opts are omitted (no reclassification without market context)", () => {
    // Existing callers that pass only a type string should be unaffected.
    expect(assetClassFromType("Reksa Dana")).toBe("mutual_fund");
    expect(assetClassFromType("Mutual Fund")).toBe("mutual_fund");
  });
});

describe("isIdxEtfSymbol", () => {
  it("recognises X-prefixed 4-char IDX ETF tickers", () => {
    expect(isIdxEtfSymbol("XIIT")).toBe(true);
    expect(isIdxEtfSymbol("XIJI")).toBe(true);
    expect(isIdxEtfSymbol("XIIC")).toBe(true);
    expect(isIdxEtfSymbol("XISC")).toBe(true);
    expect(isIdxEtfSymbol("XNVE")).toBe(true);
  });

  it("recognises R- prefixed IDX ETF tickers", () => {
    expect(isIdxEtfSymbol("R-LQ45X")).toBe(true);
  });

  it("rejects ordinary IDX equity tickers", () => {
    expect(isIdxEtfSymbol("BBCA")).toBe(false);
    expect(isIdxEtfSymbol("TLKM")).toBe(false);
  });

  it("rejects open-end reksa dana NAV codes", () => {
    expect(isIdxEtfSymbol("RD-PRINCIPAL")).toBe(false);
    expect(isIdxEtfSymbol("SCHRODER-DANA-PRESTASI")).toBe(false);
  });

  it("rejects null/undefined/empty", () => {
    expect(isIdxEtfSymbol(null)).toBe(false);
    expect(isIdxEtfSymbol(undefined)).toBe(false);
    expect(isIdxEtfSymbol("")).toBe(false);
  });
});

describe("isWkn", () => {
  it("matches pure-numeric-6 (pre-2003) and alphanumeric-6 WKNs", () => {
    expect(isWkn("A1T8FV")).toBe(true); // Deutsche Post
    expect(isWkn("840400")).toBe(true); // pure-numeric
    expect(isWkn("a1t8fv")).toBe(true); // case-insensitive
    expect(isWkn("A2H9Q0")).toBe(true);
  });

  it("rejects strings containing I or O (excluded by BaFin)", () => {
    expect(isWkn("A1I8FV")).toBe(false); // contains I
    expect(isWkn("A1O8FV")).toBe(false); // contains O
  });

  it("rejects too-short, too-long, or clearly-ISIN strings", () => {
    expect(isWkn("A1T8F")).toBe(false); // 5 chars
    expect(isWkn("A1T8FVX")).toBe(false); // 7 chars
    expect(isWkn("DE000A1T8FV0")).toBe(false); // is an ISIN
  });
});

describe("findGaps", () => {
  it("with `from`, the stretch before the first candle is a gap that includes `from`", () => {
    expect(findGaps(["2026-08-20"], "2026-08-20", 10, "2026-08-01")).toEqual([
      { from: "2026-08-01", to: "2026-08-19" },
    ]);
    // within the window → no leading gap; no candles at all → nothing to anchor on
    expect(findGaps(["2026-08-05"], "2026-08-05", 10, "2026-08-01")).toEqual([]);
    expect(findGaps([], "2026-08-20", 10, "2026-08-01")).toEqual([]);
    // Leading window comes FIRST: fillGaps asks the fallback only from gaps[0].from.
    expect(findGaps(["2026-08-20", "2026-09-30"], "2026-09-30", 10, "2026-08-01")).toEqual([
      { from: "2026-08-01", to: "2026-08-19" },
      { from: "2026-08-21", to: "2026-09-29" },
    ]);
  });

  it("returns nothing for no dates", () => {
    expect(findGaps([], "2026-09-01", 10)).toEqual([]);
  });

  it("treats a stretch of exactly minGapDays as no gap, one more as a gap (inclusive window)", () => {
    // 10 days apart → not a gap at threshold 10; 11 days apart → gap Aug 2 … Aug 11.
    expect(findGaps(["2026-08-01", "2026-08-11"], "2026-08-11", 10)).toEqual([]);
    expect(findGaps(["2026-08-01", "2026-08-12"], "2026-08-12", 10)).toEqual([
      { from: "2026-08-02", to: "2026-08-11" },
    ]);
  });

  it("includes the stretch from the last candle to today, ending on today", () => {
    expect(findGaps(["2026-08-01"], "2026-08-20", 10)).toEqual([
      { from: "2026-08-02", to: "2026-08-20" },
    ]);
  });

  it("does not count the stretch before the first candle", () => {
    expect(findGaps(["2026-08-20"], "2026-08-21", 10)).toEqual([]);
  });

  it("sorts and dedupes unsorted input", () => {
    expect(findGaps(["2026-08-20", "2026-08-01", "2026-08-01"], "2026-08-20", 10)).toEqual([
      { from: "2026-08-02", to: "2026-08-19" },
    ]);
  });
});

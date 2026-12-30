import { eq } from "drizzle-orm";
import { instruments } from "@portfolio/db";
import type { getDb } from "../client.js";
import type { SeedInstruments } from "./context.js";
import { SEED_EMAIL } from "./context.js";
import { LONG_SYMBOL_FUND, demoId, isoDate } from "./helpers.js";

// The Interactive Brokers basket (holdings map, #1321): buy-only US equities with a spread of
// gains, losses and day moves, so the map shows every gain and loss step. No sells and no
// dividends, so no realized gain or income changes (the Tax page's harvest suggestions, which
// read unrealized gains, do list these positions). Prices are invented.
export const US_BASKET = [
  // symbol, display name, price, previous close, buy price, quantity, bought days ago
  ["NVDA", "Nvidia", "211.35", "205.10", "183.60", "9.4", 400],
  ["AMZN", "Amazon", "219.40", "221.00", "205.60", "8.4", 520],
  ["GOOGL", "Alphabet", "182.10", "180.20", "143.20", "8.5", 700],
  ["META", "Meta Platforms", "598.30", "604.90", "509.60", "2.4", 450],
  ["ASML", "ASML Holding", "702.50", "690.00", "839.30", "1.9", 600],
  ["V", "Visa", "341.20", "339.80", "239.50", "2.8", 900],
  ["JPM", "JPMorgan Chase", "268.40", "270.90", "201.60", "3.2", 800],
  ["COST", "Costco", "951.00", "948.00", "670.40", "0.82", 1000],
  ["TSM", "Taiwan Semiconductor", "192.30", "186.40", "180.10", "4.1", 300],
  ["AMD", "Advanced Micro Devices", "152.40", "149.00", "145.40", "3.9", 350],
  ["NFLX", "Netflix", "1210.00", "1228.00", "1225.00", "0.47", 200],
  ["CRM", "Salesforce", "301.50", "302.10", "257.40", "1.8", 640],
  ["ADBE", "Adobe", "410.20", "406.60", "292.00", "0.93", 1100],
  ["PEP", "PepsiCo", "141.70", "142.40", "146.10", "2.4", 760],
  ["NKE", "Nike", "72.60", "73.90", "81.50", "3.7", 680],
  ["KO", "Coca-Cola", "70.10", "69.90", "66.90", "3.4", 820],
  ["DIS", "Walt Disney", "112.30", "111.00", "105.40", "1.85", 560],
  ["PYPL", "PayPal", "81.20", "82.90", "76.70", "2.5", 430],
  ["INTC", "Intel", "24.60", "23.90", "21.20", "6.2", 380],
  ["SHOP", "Shopify", "104.20", "101.80", "98.00", "8.1", 260],
] as const;

/** The rows with fixed ids (see demoId), built from each instrument's market and symbol. */
export function withDemoIds(rows: (typeof instruments.$inferInsert)[]) {
  return rows.map((row) => ({
    id: demoId(SEED_EMAIL, "instrument", row.market, row.symbol),
    ...row,
  }));
}

export async function seedInstruments(
  db: ReturnType<typeof getDb>,
  daysAgo: (n: number, hour?: number) => Date,
  couponDate: (offsetMonths: number) => string,
): Promise<SeedInstruments> {
  // --- Instruments (global reference data) ----------------------------------

  // Clean up any prior demo run's instruments by symbol (they're not owned by the
  // demo user, so the cascading delete above doesn't touch them).
  const symbols = [
    ...US_BASKET.map(([symbol]) => symbol),
    "BBCA",
    "BBRI",
    "BYON",
    "GOTO",
    "TLKM",
    "ORI020",
    "ORI023",
    "GSRT",
    "SBR015T2",
    "PRIVBOND",
    "VWCE",
    "IWDA",
    "VFV",
    "AAPL",
    "MSFT",
    "XAUIDR",
    "RDSAHAM",
    LONG_SYMBOL_FUND,
    // The gold purchase plans' instruments (one per contract, as the import keys them).
    "G24:DEMO-0117",
    "G24:DEMO-0042",
  ];
  for (const symbol of symbols) {
    await db.delete(instruments).where(eq(instruments.symbol, symbol));
  }

  const [
    bbca,
    bbri,
    byon,
    goto_,
    tlkm,
    ori020,
    ori023,
    gsrt,
    sbr015t2,
    privBond,
    vwce,
    iwda,
    vfv,
    aapl,
    msft,
    xau,
    rdSaham,
    longFund,
  ] = await db
    .insert(instruments)
    .values(
      withDemoIds([
        {
          symbol: "BBCA",
          market: "IDX",
          assetClass: "equity",
          unit: "shares",
          currency: "IDR",
          name: "PT Bank Central Asia Tbk",
          displayName: "Bank Central Asia",
          sector: "Financials",
        },
        {
          symbol: "BBRI",
          market: "IDX",
          assetClass: "equity",
          unit: "shares",
          currency: "IDR",
          name: "PT Bank Rakyat Indonesia Tbk",
          displayName: "Bank Rakyat Indonesia",
          sector: "Financials",
        },
        {
          symbol: "BYON",
          market: "IDX",
          assetClass: "equity",
          unit: "shares",
          currency: "IDR",
          name: "PT Bank Neo Commerce Tbk",
          displayName: "Bank Neo Commerce",
          sector: "Financials",
        },
        {
          symbol: "GOTO",
          market: "IDX",
          assetClass: "equity",
          unit: "shares",
          currency: "IDR",
          name: "PT GoTo Gojek Tokopedia Tbk",
          displayName: "GoTo Group",
          sector: "Technology",
        },
        {
          symbol: "TLKM",
          market: "IDX",
          assetClass: "equity",
          unit: "shares",
          currency: "IDR",
          name: "PT Telkom Indonesia Tbk",
          displayName: "Telkom Indonesia",
          sector: "Communication Services",
        },
        {
          symbol: "ORI020",
          market: "IDX",
          assetClass: "bond",
          unit: "units",
          currency: "IDR",
          name: "Obligasi Negara Ritel ORI020",
          displayName: "ORI020 Retail Bond",
          faceValue: "1000000",
          couponRate: "0.0615",
          couponSchedule: "monthly",
          maturityDate: isoDate(daysAgo(900)),
        },
        {
          symbol: "ORI023",
          market: "IDX",
          assetClass: "bond",
          unit: "units",
          currency: "IDR",
          name: "Obligasi Negara Ritel ORI023",
          displayName: "ORI023 Retail Bond",
          faceValue: "1000000",
          couponRate: "0.0575",
          couponSchedule: "monthly",
          maturityDate: isoDate(daysAgo(-540)),
        },
        {
          symbol: "GSRT",
          market: "IDX",
          assetClass: "bond",
          unit: "units",
          currency: "IDR",
          name: "Surat Berharga Negara GSRT",
          displayName: "Gov Savings Bond GSRT",
          faceValue: "1000000",
          couponRate: "0.065",
          couponSchedule: "semiannual",
          maturityDate: isoDate(daysAgo(500)),
        },
        {
          // A FLOATING-rate retail bond: the coupon rate resets every three months off
          // the BI reference rate while the payments stay monthly. `couponSchedule` is the
          // PAYMENT frequency, `couponRateSchedule` the RATE schedule — two independent
          // axes. The announced effective rates below already bake in
          // `max(reference + spread, floor)`; `floorRate` covers a period whose rate has
          // not been announced yet.
          symbol: "SBR015T2",
          market: "IDX",
          assetClass: "bond",
          unit: "units",
          currency: "IDR",
          name: "Surat Berharga Negara SBR015T2",
          displayName: "SBR015T2 Savings Bond",
          faceValue: "1000000",
          couponSchedule: "monthly",
          maturityDate: couponDate(24),
          couponRateSchedule: {
            floorRate: "0.0675",
            periods: [
              { from: couponDate(-3), to: couponDate(0), rate: "0.0675" },
              { from: couponDate(0), to: couponDate(3), rate: "0.07" },
              { from: couponDate(3), rate: "0.0725" },
            ],
          },
        },
        {
          // An unlisted bond with no faceValue, manualPrice, lastPrices or prices row, so
          // valuation falls back to cost basis and the holdings map shows a hatched "at cost" cell.
          symbol: "PRIVBOND",
          market: "XETRA",
          assetClass: "bond",
          unit: "units",
          currency: "EUR",
          name: "Private Corporate Note 2029",
          displayName: "Private Note 2029",
        },
        {
          symbol: "VWCE",
          market: "XETRA",
          assetClass: "etf",
          unit: "shares",
          currency: "EUR",
          name: "Vanguard FTSE All-World UCITS ETF",
          displayName: "Vanguard FTSE All-World",
          partialExemptionRate: "0.30",
        },
        {
          symbol: "IWDA",
          market: "XETRA",
          assetClass: "etf",
          unit: "shares",
          currency: "EUR",
          name: "iShares Core MSCI World UCITS ETF",
          displayName: "iShares Core MSCI World",
          partialExemptionRate: "0.30",
        },
        {
          symbol: "VFV",
          market: "TSX",
          assetClass: "etf",
          unit: "shares",
          currency: "CAD",
          name: "Vanguard S&P 500 Index ETF",
          displayName: "Vanguard S&P 500",
          partialExemptionRate: "0.30",
        },
        {
          symbol: "AAPL",
          market: "US",
          assetClass: "equity",
          unit: "shares",
          currency: "USD",
          name: "Apple Inc.",
          displayName: "Apple",
          sector: "Technology",
        },
        {
          symbol: "MSFT",
          market: "US",
          // The ISIN is what names a dividend's source country (`incomeSourceCountry`), so the
          // Tax page can list its withholding under US.
          isin: "US5949181045",
          assetClass: "equity",
          unit: "shares",
          currency: "USD",
          name: "Microsoft Corporation",
          displayName: "Microsoft",
          sector: "Technology",
        },
        {
          symbol: "XAUIDR",
          market: "XAU",
          assetClass: "gold",
          unit: "grams",
          currency: "IDR",
          name: "Emas Antam",
          displayName: "Gold (Antam)",
        },
        {
          symbol: "RDSAHAM",
          market: "IDX",
          assetClass: "mutual_fund",
          unit: "units",
          currency: "IDR",
          name: "Reksa Dana Saham Nusantara",
          displayName: "Reksa Dana Saham Nusantara",
        },
        {
          // A fund with no ticker or ISIN, stored under its full name as the symbol (as an
          // import does), so Activity has a row whose symbol does not fit a phone (#1575).
          symbol: LONG_SYMBOL_FUND,
          market: "IDX",
          assetClass: "mutual_fund",
          unit: "units",
          currency: "IDR",
          name: LONG_SYMBOL_FUND,
          displayName: LONG_SYMBOL_FUND,
        },
      ]),
    )
    .returning();
  const basket = await db
    .insert(instruments)
    .values(
      withDemoIds(
        US_BASKET.map(([symbol, displayName]) => ({
          symbol,
          market: "US",
          // Only NVDA: the demo's IBKR position gap names it (see `lastReconciliation` above).
          isin: symbol === "NVDA" ? "US67066G1040" : null,
          assetClass: "equity" as const,
          unit: "shares" as const,
          currency: "USD",
          name: displayName,
          displayName,
          sector: "Technology",
        })),
      ),
    )
    .returning();

  return {
    instruments: {
      bbca,
      bbri,
      byon,
      goto_,
      tlkm,
      ori020,
      ori023,
      gsrt,
      sbr015t2,
      privBond,
      vwce,
      iwda,
      vfv,
      aapl,
      msft,
      xau,
      rdSaham,
      longFund,
    },
    basket,
  };
}

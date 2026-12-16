import { and, eq } from "drizzle-orm";
import { instruments, lastPrices } from "@portfolio/db";
import type {
  Candle,
  InstrumentFundamentals,
  InstrumentRef,
  MarketDataProvider,
  Quote,
} from "@portfolio/market-data";
import { getDb } from "../../db/client.js";

/**
 * Market data for the demo instance (`DEMO_MARKET_STUB=1`): no network, so two renders of the
 * demo show the same instrument page (#1395). Everything derives from the seeded `last_prices`
 * row and the current date, which the demo freezes at `DEMO_NOW`: the history ends today on the
 * seeded price with the seeded previous close before it, so the price box agrees with the
 * holdings pages. Candles are generated per request and never stored, so `prices` (sparklines,
 * YTD change) stays as seeded.
 *
 * The series is synthetic: it ignores seeded corporate actions (a split inside the range shows no
 * step) and reaches back at most `MAX_DAYS`, also for `getHistoryFrom`.
 */

export interface DemoPrice {
  price: string;
  previousClose: string | null;
}

export type DemoPriceLookup = (ref: InstrumentRef) => Promise<DemoPrice | null>;

const DAY_MS = 86_400_000;
const MAX_DAYS = 3653;

/** Days back per chart range token; `ytd` is computed from the date. */
const RANGE_DAYS: Record<string, number> = {
  "1d": 1,
  "5d": 5,
  "1mo": 31,
  "3mo": 92,
  "6mo": 183,
  "1y": 366,
  "2y": 731,
  "5y": 1827,
  "10y": MAX_DAYS,
  max: MAX_DAYS,
};

/** Retail bonds and cash have no market feed, in the demo as in production. */
const UNPRICED = new Set(["bond", "cash"]);

const dbLookup: DemoPriceLookup = async (ref) => {
  const [row] = await getDb()
    .select({ price: lastPrices.price, previousClose: lastPrices.previousClose })
    .from(lastPrices)
    .innerJoin(instruments, eq(instruments.id, lastPrices.instrumentId))
    .where(and(eq(instruments.symbol, ref.symbol), eq(instruments.market, ref.market)))
    .limit(1);
  return row ?? null;
};

/** A number in [0, 1) that depends only on `key` (FNV-1a with a final mix). */
function unit(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
}

const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

const todayMs = (): number => Date.parse(`${isoDay(Date.now())}T00:00:00.000Z`);

export function createDemoMarketProvider(lookup: DemoPriceLookup = dbLookup): MarketDataProvider {
  /** Daily closes from `fromDate` to today, oldest first. */
  async function candles(ref: InstrumentRef, fromDate: string): Promise<Candle[]> {
    if (UNPRICED.has(ref.assetClass)) return [];
    const seeded = await lookup(ref);
    if (!seeded) return [];
    const last = Number(seeded.price);
    const decimals = last >= 1000 ? 0 : 2;
    const out: Candle[] = [];
    let close = last;
    // Walk backwards from today: each day's close depends only on the later ones, so every
    // range is a suffix of the same series.
    for (let ms = todayMs(); isoDay(ms) >= fromDate; ms -= DAY_MS) {
      const weekday = new Date(ms).getUTCDay();
      if (ref.assetClass !== "crypto" && (weekday === 0 || weekday === 6)) continue;
      const date = isoDay(ms);
      if (out.length === 1 && seeded.previousClose != null) close = Number(seeded.previousClose);
      else if (out.length > 0)
        close /= 1 + 0.0005 + (unit(`${ref.market}|${ref.symbol}|${date}`) - 0.5) * 0.025;
      out.push({ date, close: close.toFixed(decimals), currency: ref.currency });
    }
    return out.reverse();
  }

  const since = (days: number): string => isoDay(todayMs() - days * DAY_MS);

  return {
    name: "demo",
    supports: () => true,

    async getQuote(ref): Promise<Quote | null> {
      const seeded = await lookup(ref);
      if (!seeded) return null;
      return {
        price: seeded.price,
        currency: ref.currency,
        asOf: new Date(todayMs()).toISOString(),
        previousClose: seeded.previousClose,
      };
    },

    getHistory(ref, range) {
      const from =
        range === "ytd"
          ? `${isoDay(todayMs()).slice(0, 4)}-01-01`
          : since(RANGE_DAYS[range] ?? RANGE_DAYS["1y"]!);
      return candles(ref, from);
    },

    getHistoryFrom(ref, fromDate) {
      const floor = since(MAX_DAYS);
      return candles(ref, fromDate > floor ? fromDate : floor);
    },

    async getFundamentals(ref): Promise<InstrumentFundamentals | null> {
      const year = await candles(ref, since(RANGE_DAYS["1y"]!));
      if (year.length === 0) return null;
      const closes = year.map((c) => Number(c.close));
      const price = closes[closes.length - 1]!;
      const money = (n: number) => n.toFixed(2);
      const fiscalYear = new Date(todayMs()).getUTCFullYear() - 1;
      const day = (offset: number) => isoDay(todayMs() + offset * DAY_MS);
      return {
        currency: ref.currency,
        asOf: new Date(todayMs()).toISOString(),
        marketCap: (price * 7.43e9).toFixed(0),
        trailingPE: 34.2,
        forwardPE: 29.8,
        trailingEps: money(price / 34.2),
        dividendYield: 0.0072,
        dividendRate: money(price * 0.0072),
        beta: 0.91,
        fiftyTwoWeekLow: money(Math.min(...closes)),
        fiftyTwoWeekHigh: money(Math.max(...closes)),
        previousClose: money(closes[closes.length - 2] ?? price),
        dayLow: money(price * 0.992),
        dayHigh: money(price * 1.006),
        volume: 18_400_000,
        averageVolume: 21_700_000,
        targetMeanPrice: money(price * 1.14),
        recommendationKey: "buy",
        numberOfAnalystOpinions: 48,
        analystTrend: { strongBuy: 14, buy: 26, hold: 7, sell: 1, strongSell: 0 },
        earningsDate: day(12),
        exDividendDate: day(34),
        financials: [198e9, 212e9, 245e9, 282e9].map((revenue, i) => ({
          year: fiscalYear - 3 + i,
          revenue: revenue.toFixed(0),
          earnings: (revenue * 0.36).toFixed(0),
        })),
        financialCurrency: ref.currency,
        epsHistory: {
          quarters: [2.9, 3.1, 3.3, 3.5].map((actual, i) => ({
            period: `${((i + 2) % 4) + 1}Q${i < 2 ? fiscalYear : fiscalYear + 1}`,
            actual,
            estimate: Number((actual * 0.95).toFixed(2)),
          })),
          currentQuarterEstimate: 3.7,
        },
        externalUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(ref.symbol)}`,
      };
    },
  };
}

/**
 * The demo provider when `DEMO_MARKET_STUB=1`, else null (the configured provider chain
 * applies). Throws when the flag is set against a database that is not an embedded `pglite://`
 * one, so a stray variable on a real deployment fails loudly instead of showing made-up prices.
 */
export function demoMarketProviderFromEnv(
  env: Record<string, string | undefined> = process.env,
): MarketDataProvider | null {
  if (env.DEMO_MARKET_STUB !== "1") return null;
  if (!env.DATABASE_URL?.startsWith("pglite://")) {
    throw new Error("DEMO_MARKET_STUB is only allowed with an embedded pglite:// DATABASE_URL");
  }
  return createDemoMarketProvider();
}

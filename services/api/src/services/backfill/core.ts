import { upsertPriceRows } from "./price-upsert.js";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { Decimal } from "decimal.js";
import { instruments, prices, scrapedQuotes } from "@portfolio/db";
import { MAX_PRICE_CARRY_FORWARD_DAYS, toDateKey } from "@portfolio/core";
import type { Candle, InstrumentRef, MarketDataService } from "@portfolio/market-data";
import type { DB } from "../../db/client.js";
import { BUYBACK_GOLD_MARKETS, isBuybackGoldMarket } from "../scrapers/store.js";
import {
  loadBackfillContext,
  type BackfillContext,
  loadEarliestPriceDates,
  earliestPriceDate,
  loadSeedPrices,
  firstHeldDateFrom,
  isManualPriceBond,
  latestSpotAnchor,
  laterDateKey,
  isDeadFeedCoolingDown,
  priceGapRemains,
} from "./shared.js";
import { buildFlowDateFn, writeSnapshotSeries, type RawPriceMap } from "./snapshots.js";

export interface BackfillOptions {
  /** Only recompute snapshots on or after this date (ISO YYYY-MM-DD). */
  fromDate?: string;
  /**
   * This is a trailing-edge-only heal (history back to inception is already intact;
   * only the gap since `fromDate` is missing). An empty `getHistoryFrom` result means
   * "no new candles since then", not "fetch the whole history again" — skip the
   * max-range provider fallback so a permanently dead feed doesn't trigger a full
   * re-fetch on every sweep run. See issue #737.
   */
  tailOnly?: boolean;
  /**
   * Ask the providers even for an instrument whose feed is cooling down as dead
   * (`isDeadFeedCoolingDown`). Off by default: a dead feed (delisted, bankrupt, a bogus
   * symbol) is skipped under every trigger, `force` included, because the fetch can't
   * change a number — valuation reads the stored prices, and a holding with none is valued
   * at cost. A caller that knows the feed is back (a manual re-check) sets this.
   */
  retryDeadFeeds?: boolean;
}

export interface BackfillResult {
  instruments: number;
  days: number;
  /** Instruments whose earliest available candle is later than their first-held date. */
  truncated: string[];
  /** Instruments for which no price candle could be found at all this run. */
  unpriced: string[];
  /** Dead feeds not asked this run (cooling down, see `isDeadFeedCoolingDown`) — they stay
   *  valued from their stored prices/cost, and this keeps "why is X unvalued" answerable. */
  skippedDeadFeeds?: string[];
}

/**
 * Rows written before candles carried their real currency are labelled with the
 * instrument's declared one; a tail-only run or a fan-out heal leaves them next to
 * correctly-labelled fresh rows. Only a forced (from-inception) run rewrites them — say so.
 */
function warnIfMixedCurrencies(
  instr: { id: string; symbol: string; market: string },
  instrPrices: Map<string, { currency: string }>,
): void {
  if (new Set([...instrPrices.values()].map((p) => p.currency)).size > 1) {
    console.warn(
      `[backfill] mixed price currencies for instrument ${instr.id} (${instr.symbol}/${instr.market}); run a forced backfill to rewrite older rows`,
    );
  }
}

/**
 * Add each held instrument's last pre-`startDate` price (see `loadSeedPrices`) to its raw
 * prices, so a tail run's first days carry the price the instrument ended the previous
 * period on instead of dropping to cost. Manual-price bonds are skipped like everywhere
 * else in this file, and a date the run already has is never overwritten.
 */
async function mergeSeedPrices(
  db: DB,
  instrRows: BackfillContext["instrRows"],
  instrIds: string[],
  startDate: string,
  inceptionDate: string,
  rawPrices: RawPriceMap,
): Promise<void> {
  const seeds = await loadSeedPrices(db, instrIds, startDate, inceptionDate);
  for (const instr of instrRows) {
    if (instr.assetClass === "bond" && isManualPriceBond(instr)) continue;
    const seed = seeds.get(instr.id);
    const instrPrices = rawPrices.get(instr.id);
    if (!seed || !instrPrices || instrPrices.has(seed.date)) continue;
    instrPrices.set(seed.date, { close: seed.close, currency: seed.currency });
  }
}

export async function backfillPortfolioHistory(
  db: DB,
  marketData: MarketDataService,
  _ttlMs: number,
  portfolioId: string,
  opts: BackfillOptions = {},
): Promise<BackfillResult> {
  const ctx = await loadBackfillContext(db, portfolioId, opts);
  if (!ctx) return { instruments: 0, days: 0, truncated: [], unpriced: [] };
  const { txRows, startDate, inceptionDate, today, instrIds, instrRows } = ctx;

  const truncated: string[] = [];
  const unpriced: string[] = [];
  const skippedDeadFeeds: string[] = [];
  const rawPrices: RawPriceMap = new Map();

  const goldBuybackByMarket = new Map<string, string>();
  const buybackRows = await db
    .select()
    .from(scrapedQuotes)
    .where(
      inArray(
        scrapedQuotes.key,
        BUYBACK_GOLD_MARKETS.map((m) => m.key),
      ),
    );
  for (const r of buybackRows) {
    const entry = BUYBACK_GOLD_MARKETS.find((m) => m.key === r.key);
    if (entry) goldBuybackByMarket.set(entry.market, r.value);
  }

  let xauSpotHistory: Map<string, string> | null = null;

  const goldBuybackInstrs = instrRows.filter(
    (i) => i.assetClass === "gold" && isBuybackGoldMarket(i.market),
  );

  if (goldBuybackInstrs.length > 0) {
    const goldCurrency = goldBuybackInstrs[0]!.currency;
    const xauRef: InstrumentRef = {
      symbol: `XAU${goldCurrency}`,
      market: "XAU",
      assetClass: "gold",
      currency: goldCurrency,
    };
    // Distinct catch here (not `.catch(() => [])`) — a provider throw on the XAU spot
    // fetch is an error, not a "no data" result, and silently conflating them with the
    // empty-array path is exactly how #749 distinguished errors from misses for the
    // per-instrument fetch below.
    let xauCandles: Candle[];
    try {
      xauCandles = await marketData.getHistoryFrom(xauRef, startDate);
    } catch (err) {
      console.warn(
        `[backfill] provider error fetching XAU spot history (${goldCurrency}): ${err instanceof Error ? err.message : String(err)}`,
      );
      xauCandles = [];
    }
    if (xauCandles.length > 0) {
      xauSpotHistory = new Map(xauCandles.map((c) => [c.date, c.close]));
    }
  }

  const earliestStored = await loadEarliestPriceDates(db, instrRows, inceptionDate);

  for (const instr of instrRows) {
    const firstHeldDate = firstHeldDateFrom(txRows, instr.id) ?? startDate;
    const fetchFrom = laterDateKey(firstHeldDate, startDate);

    const instrPrices = new Map<string, { close: string; currency: string }>();
    rawPrices.set(instr.id, instrPrices);

    if (instr.assetClass === "bond") {
      // When a manual price is set, skip this bond entirely — the manual price
      // row is the only meaningful data point, and writing par rows would
      // overwrite it (or any historical manual rows from a previous set) via
      // onConflictDoUpdate. Backfill will regenerate the full par history once
      // the manual price is cleared.
      if (isManualPriceBond(instr)) {
        continue;
      }
      if (instr.faceValue) {
        const d = new Date(fetchFrom);
        const end = new Date(today);
        while (d <= end) {
          const ds = toDateKey(d);
          instrPrices.set(ds, { close: instr.faceValue, currency: instr.currency });
          d.setUTCDate(d.getUTCDate() + 1);
        }
      }
      continue;
    }

    if (instr.assetClass === "mutual_fund") {
      const navRow = await db
        .select()
        .from(scrapedQuotes)
        .where(eq(scrapedQuotes.key, `nav:${instr.symbol}`))
        .limit(1);
      if (navRow[0]) {
        const nav = navRow[0].value;
        const d = new Date(fetchFrom);
        const end = new Date(today);
        while (d <= end) {
          const ds = toDateKey(d);
          instrPrices.set(ds, { close: nav, currency: instr.currency });
          d.setUTCDate(d.getUTCDate() + 1);
        }
      }
      continue;
    }

    if (instr.assetClass === "gold" && isBuybackGoldMarket(instr.market)) {
      const todayBuyback = goldBuybackByMarket.get(instr.market);
      if (!todayBuyback || !xauSpotHistory) continue;

      const anchorSpot = latestSpotAnchor(xauSpotHistory, today);
      if (!anchorSpot) continue;

      const k = new Decimal(todayBuyback).div(new Decimal(anchorSpot));
      for (const [date, spot] of xauSpotHistory) {
        if (date < fetchFrom) continue;
        const proxyClose = k.mul(new Decimal(spot)).toString();
        instrPrices.set(date, { close: proxyClose, currency: instr.currency });
      }
      continue;
    }

    // A dead feed is not asked again until its cooldown lapses (any trigger, force included):
    // the stored prices are merged below, so skipping changes no valuation.
    if (!opts.retryDeadFeeds && isDeadFeedCoolingDown(instr, today)) {
      skippedDeadFeeds.push(instr.id);
      continue;
    }

    const ref: InstrumentRef = {
      symbol: instr.symbol,
      market: instr.market,
      assetClass: instr.assetClass as InstrumentRef["assetClass"],
      currency: instr.currency,
      isin: instr.isin ?? undefined,
    };

    // A tail-only heal's `fetchFrom` window is deliberately short (the gap since the last
    // known price) — an empty result there means "no new candles since then", not "this
    // instrument has no history". `allowMaxFallback: false` suppresses
    // MarketDataService.getHistoryFrom's own internal full-range fallback in that case;
    // falling back to a full-range fetch on every such miss is what let a permanently
    // dead feed re-trigger an unbounded provider call every sweep run (issue #737). Only
    // a from-inception heal wants the max-range fallback.
    let candles: Candle[];
    let fetchError: Error | null = null;
    try {
      candles = await marketData.getHistoryFrom(ref, fetchFrom, {
        allowMaxFallback: !opts.tailOnly,
        // A hole longer than the carry-forward window would value the holding at 0/cost
        // for the gap, so patch it from the fallback providers (e.g. JustETF).
        gapFillDays: MAX_PRICE_CARRY_FORWARD_DAYS,
      });
    } catch (err) {
      // Issue #749 — a throw here (network error, rate limit, auth failure) is a
      // fundamentally different failure mode from "provider resolved with []": the
      // former is a transient outage, the latter is a feed with nothing to give.
      // Pre-#749 this branch collapsed into the empty-result path via `.catch(() => [])`,
      // so a feed that had been erroring for a week got the same dead-feed cooldown
      // treatment as a truly delisted one. Track the two paths separately.
      fetchError = err instanceof Error ? err : new Error(String(err));
      candles = [];
    }

    if (candles.length === 0 && !fetchError) {
      unpriced.push(instr.id);
      // Plain human-readable line, deliberately NOT JSON — a hand-rolled object with a
      // string `level` field looks like a pino log line but isn't one (pino's own
      // `level` is numeric), so a log pipeline filtering on `level >= 40` would silently
      // drop it. This function has no logger threaded through it (called from contexts
      // that range from the scheduler, which has one, to direct test calls, which don't),
      // so a plain console.warn is the honest option rather than a line that fakes being
      // structured without actually being parseable as such.
      console.warn(
        `[backfill] no price history for instrument ${instr.id} (${instr.symbol}/${instr.market}, tailOnly=${opts.tailOnly ?? false}); skipping`,
      );
    } else if (fetchError) {
      unpriced.push(instr.id);
      console.warn(
        `[backfill] provider error for instrument ${instr.id} (${instr.symbol}/${instr.market}): ${fetchError.message}; skipping`,
      );
    } else {
      // A tail fetch starts at `fetchFrom`, so its first candle says nothing about when pricing
      // began — compare with the earliest price already stored too.
      const storedEarliest = earliestPriceDate(earliestStored, instr.id);
      const earliest =
        storedEarliest && storedEarliest < candles[0]!.date ? storedEarliest : candles[0]!.date;
      if (earliest > firstHeldDate) {
        truncated.push(instr.id);
      }
      for (const c of candles) {
        if (c.date >= fetchFrom) {
          // The provider's own currency wins: a USD-priced UCITS line on Xetra is declared
          // EUR on the instrument, and stamping its candles EUR mislabels every row by that date's FX rate.
          instrPrices.set(c.date, { close: c.close, currency: c.currency ?? instr.currency });
        }
      }
    }

    // Atomic increment (not read-then-write instr.priceFeedMissCount + 1) — two
    // backfill-portfolio workers processing different portfolios that happen to share
    // this instrument (a common ETF/mutual fund) could otherwise both read the same
    // starting count and last-write-wins, under-counting the miss streak.
    //
    // priceFeedMissCount counts ALL failures (throw or empty result) — this is the
    // counter that feeds the dead-feed cooldown. A feed alternating throw/miss must
    // reach DEAD_FEED_MISS_THRESHOLD as fast as one that's consistently failing one
    // way; pre-#749 everything went through the same `[]` path, so the total failure
    // count was already the right number. Splitting the bookkeeping (error count =
    // observability only) without changing the total keeps the threshold semantics
    // unchanged (issue #749).
    //
    // priceFeedErrorCount tracks only the throw path for operational visibility —
    // it's not used by the cooldown decision, but it tells an operator at a glance
    // whether the failures are network/HTTP errors vs. legitimately empty feeds.
    // A feed that returns candles but leaves a hole longer than the carry-forward window
    // is still a miss: the holding goes unpriced for the hole, and counting it lets the
    // dead-feed cooldown stop the sweep re-fetching an unfillable gap every night.
    const gapRemains =
      candles.length > 0 &&
      (await priceGapRemains(
        db,
        instr.id,
        fetchFrom,
        candles.map((c) => c.date).filter((d) => d >= fetchFrom),
        today,
      ));
    await db
      .update(instruments)
      .set(
        candles.length > 0 && !gapRemains
          ? {
              priceFeedMissCount: 0,
              priceFeedLastMissAt: null,
              priceFeedErrorCount: 0,
              priceFeedLastErrorAt: null,
            }
          : {
              priceFeedMissCount: sql`${instruments.priceFeedMissCount} + 1`,
              priceFeedLastMissAt: new Date(),
              ...(fetchError
                ? {
                    priceFeedErrorCount: sql`${instruments.priceFeedErrorCount} + 1`,
                    priceFeedLastErrorAt: new Date(),
                  }
                : // Nothing threw (candles with a hole left, or an empty result): a stale error
                  // streak is not current — only the miss counter is gap/empty-driven.
                  { priceFeedErrorCount: 0, priceFeedLastErrorAt: null }),
            },
      )
      .where(eq(instruments.id, instr.id));
  }

  if (instrIds.length > 0) {
    try {
      const { refreshDividends } = await import("../dividends.js");
      await refreshDividends(db, marketData, new Date());
    } catch (err) {
      // non-fatal
      console.warn(`[backfill] dividend refresh failed for portfolio ${portfolioId}:`, err);
    }
  }

  await upsertPriceRows(
    db,
    [...rawPrices].flatMap(([instrumentId, dateMap]) =>
      [...dateMap].map(([date, { close, currency }]) => ({ instrumentId, date, close, currency })),
    ),
  );

  // Merge in previously-persisted prices for dates this run's fetch didn't refresh
  // (issue #775). A candle fetch above only covers THIS run — on a dead feed
  // (candles.length === 0) `rawPrices` for that instrument stays entirely empty, even
  // when an earlier successful run already wrote real price rows for it. Without this
  // merge, writeSnapshotSeries' `hasEverPriced` would see "never priced at all" and
  // fall back to cost basis immediately, instead of carrying the stale-but-real price
  // forward (bounded by MAX_PRICE_CARRY_FORWARD_DAYS) the way `computeBackfillSnapshots`
  // (the fan-out path, which reads the full `prices` table) already does — see the
  // hasEverPriced doc comment in CLAUDE.md/writeSnapshotSeries for why collapsing that
  // distinction corrupts the TWR index. Only fills gaps: a date this run DID fetch keeps
  // its freshly-fetched value.
  for (const instr of instrRows) {
    if (instr.assetClass === "bond" && isManualPriceBond(instr)) continue;
    const instrPrices = rawPrices.get(instr.id);
    if (!instrPrices) continue;
    // Window query (audit D6): only rows from the run's start date are ever merged below.
    const priceRows = await db
      .select()
      .from(prices)
      .where(and(eq(prices.instrumentId, instr.id), gte(prices.date, startDate)));
    for (const row of priceRows) {
      if (row.date < startDate) continue;
      if (!instrPrices.has(row.date)) {
        instrPrices.set(row.date, { close: row.close, currency: row.currency });
      }
    }
    warnIfMixedCurrencies(instr, instrPrices);
  }

  await mergeSeedPrices(db, instrRows, instrIds, startDate, inceptionDate, rawPrices);

  const flowDateOf = await buildFlowDateFn(db, instrIds);
  const days = await writeSnapshotSeries(db, ctx, rawPrices, flowDateOf, earliestStored);

  return { instruments: instrRows.length, days, truncated, unpriced, skippedDeadFeeds };
}

/**
 * Compute portfolio snapshots from prices already in the DB. Used by the per-instrument
 * fan-out (#761/#773, see `backfill/fan-out.ts`'s `planFanOut`/`runFanOut`): after all
 * per-instrument sub-jobs have written their prices independently, the scheduler calls
 * this to read them back and compute the full snapshot series. (Contrast
 * `backfillPortfolioHistory` above, which fetches prices itself and merges them with its
 * own DB read-back before passing the combined `rawPrices` map to `writeSnapshotSeries` —
 * see the merge step there, issue #775, for why both paths must read the full `prices`
 * history rather than just this run's fetch.)
 */
export async function computeBackfillSnapshots(
  db: DB,
  portfolioId: string,
  opts: { fromDate?: string } = {},
): Promise<BackfillResult> {
  const ctx = await loadBackfillContext(db, portfolioId, opts);
  if (!ctx) return { instruments: 0, days: 0, truncated: [], unpriced: [] };
  const { txRows, startDate, inceptionDate, instrIds, instrRows } = ctx;

  const truncated: string[] = [];
  const unpriced: string[] = [];
  const rawPrices: RawPriceMap = new Map();
  const earliestStored = await loadEarliestPriceDates(db, instrRows, inceptionDate);

  // Read prices from DB (already written by sub-jobs or inline backfill)
  for (const instr of instrRows) {
    const instrPrices = new Map<string, { close: string; currency: string }>();
    rawPrices.set(instr.id, instrPrices);

    // Mirror fetchInstrumentPrices/the inline path: a manually-priced bond writes
    // nothing new to `prices` for this run, so reading whatever is already in that
    // table here would pick up stale par-value rows left over from before the manual
    // price was set — silently overriding the user's manual price with generated par
    // history. Leave `instrPrices` empty; downstream valuation falls back to cost
    // basis for dates with no price, same as any other never-priced holding.
    const manualBond = isManualPriceBond(instr);

    // The true first price over the whole history, not the run's window (see loadEarliestPriceDates).
    const firstPricedDate: string | null = manualBond
      ? null
      : (earliestPriceDate(earliestStored, instr.id) ?? null);
    if (!manualBond) {
      // Window query (audit D6): only rows from the run's start date are ever merged below.
      const priceRows = await db
        .select()
        .from(prices)
        .where(and(eq(prices.instrumentId, instr.id), gte(prices.date, startDate)));
      for (const row of priceRows) {
        if (row.date >= startDate) {
          instrPrices.set(row.date, { close: row.close, currency: row.currency });
        }
      }
    }

    // Check truncation: first-priced after first-held
    const firstHeldDate = firstHeldDateFrom(txRows, instr.id);
    if (firstPricedDate && firstHeldDate && firstPricedDate > firstHeldDate) {
      truncated.push(instr.id);
    }
    if (instrPrices.size === 0) {
      unpriced.push(instr.id);
    }
    warnIfMixedCurrencies(instr, instrPrices);
  }

  // Refresh dividends (non-fatal)
  if (instrIds.length > 0) {
    try {
      const { refreshDividends } = await import("../dividends.js");
      const { getMarketData } = await import("../market-data.js");
      await refreshDividends(db, await getMarketData(), new Date());
    } catch (err) {
      // non-fatal
      console.warn(`[backfill] dividend refresh failed for portfolio ${portfolioId}:`, err);
    }
  }

  await mergeSeedPrices(db, instrRows, instrIds, startDate, inceptionDate, rawPrices);

  const flowDateOf = await buildFlowDateFn(db, instrIds);
  const days = await writeSnapshotSeries(db, ctx, rawPrices, flowDateOf, earliestStored);

  return { instruments: instrRows.length, days, truncated, unpriced };
}

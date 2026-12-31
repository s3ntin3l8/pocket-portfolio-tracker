import { and, desc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { corporateActions, instruments, prices as pricesTable, transactions } from "@portfolio/db";
import {
  summarizePortfolio,
  openLots,
  computeTrades,
  partitionConvertible,
  type CoreTransaction,
  type CorporateAction,
  type CostBasisMode,
  type PortfolioSummary,
  toDateKey,
  type TradeLog,
  MAX_PRICE_CARRY_FORWARD_DAYS,
} from "@portfolio/core";
import type { InstrumentRef, MarketDataService } from "@portfolio/market-data";
import type { DB } from "../db/client.js";
import { readThroughQuotes } from "./price-cache.js";
import { getFxRates, makeFxRateFn, recordFxMissing, type FxProvider } from "./fx.js";
import { materializeManualPriceRow } from "./instruments.js";
import { toCoreTxns } from "./tx-core.js";
import { logTiming } from "../lib/timing.js";
import { valuationNow } from "../lib/valuation-now.js";
import { cachedOnlyKeySuffix, isFxCachedOnly } from "../lib/fx-cached-only.js";
import type { FastifyBaseLogger } from "fastify";

/** Presentation metadata so the web app renders names without a second round-trip. */
export interface InstrumentMeta {
  symbol: string;
  name: string;
  /** Clean provider-resolved name (e.g. "Apple Inc."); null until enriched. UI prefers
   *  `displayName ?? name`. */
  displayName: string | null;
  assetClass: string;
  unit: string;
  /** Exchange/venue code (IDX, XETRA, XAU, …). Used for region breakdown in allocation analytics. */
  market: string;
  /** ISIN when known. Its two-letter prefix is the issuer's country; the Indonesian tax
   *  estimate reads it to tell domestic from foreign income (`classifyIdIncome`). */
  isin?: string | null;
  /** Bond maturity (YYYY-MM-DD). The ID discount estimate treats a lot acquired within
   *  a year of this date as short-term paper, outside PP 91/2021. */
  maturityDate?: string | null;
  /** GICS-style sector populated by the refresh-instrument-metadata job; null until enriched. */
  sector: string | null;
  /**
   * Per-sector allocation weights for ETFs (GICS-style sector name → fraction 0–1).
   * Null for non-ETFs. Used for proportional sector look-through in allocationBreakdown.
   */
  sectorWeights: Record<string, number> | null;
  /**
   * Per-country allocation weights for ETFs (country name → fraction 0–1).
   * Null for non-ETFs. Used for proportional region look-through in allocationBreakdown.
   */
  countryWeights: Record<string, number> | null;
  /** Timestamp of last sector enrichment attempt; null = never attempted. */
  sectorCheckedAt: Date | null;
  /**
   * German Teilfreistellung rate for this instrument (InvStG §20 Abs. 9).
   * Non-null when an explicit per-instrument override is set; null = use asset-class default.
   */
  partialExemptionRate: string | null;
  /** Country of incorporation for single-name equities; null until enriched. */
  country: string | null;
  /** GICS industry (sub-sector) for single-name equities; null until enriched. */
  industry: string | null;
}

export interface Valuation {
  coreTxns: CoreTransaction[];
  summary: PortfolioSummary;
  metaById: Map<string, InstrumentMeta>;
  /** Latest price + currency keyed by instrument id (for open-position valuation). */
  prices: Record<string, { price: string; currency: string }>;
  /**
   * The day each price in `prices` belongs to (YYYY-MM-DD), where the valuation knows it: a
   * stored close carried forward (its `prices.date`) and a bond's manual price (today: it is the
   * user's statement of the current value, never stale, whenever it was entered). Absent for a
   * live quote and for a bond valued at par: those prices are undated. Some providers stamp a quote with its market time, but `last_prices` stores only the
   * fetch time, so a quote served from the cache has no date of its own; a quote fetched this
   * request is treated the same, so the figure does not depend on cache state.
   */
  priceDates: Record<string, string>;
  /** ISO timestamp of each live/cached quote in `prices`. */
  priceAsOf: Record<string, string>;
  /** Corporate actions for all instruments (split, bonus, rights). */
  corporateActions: CorporateAction[];
  /** Today's FX rates from each transaction/instrument currency → displayCurrency. */
  fxRates: Record<string, string>;
}

/**
 * Load a portfolio's transactions, price its instruments via market data, resolve FX,
 * and value it into a full summary expressed in `displayCurrency`. Shared by the
 * `/summary`, `/performance`, `/networth` routes and the daily snapshot job, so a
 * portfolio is valued the same way everywhere.
 */
export async function valuePortfolio(
  db: DB,
  marketData: MarketDataService,
  ttlMs: number,
  portfolioId: string,
  displayCurrency: string,
  costBasisMode?: CostBasisMode,
  cashCounted = true,
  _log?: FastifyBaseLogger,
  /** Injectable clock for deterministic date handling. Defaults to the real clock
   *  (pinned to DEMO_NOW in the demo, like the other valuation read paths). */
  now: Date = valuationNow(),
  /** FX provider for today's rates; `null` = cached rates only (read-scoped PAT, audit A7).
   *  Left `undefined`, the configured provider. */
  fxProvider?: FxProvider | null,
): Promise<Valuation> {
  const t0 = performance.now();
  const rows = await db
    .select()
    .from(transactions)
    .where(eq(transactions.portfolioId, portfolioId))
    .orderBy(transactions.executedAt, transactions.id);
  const tSql = performance.now();

  const instrumentIds = [
    ...new Set(rows.map((r) => r.instrumentId).filter((x): x is string => x !== null)),
  ];
  const instrumentRows = instrumentIds.length
    ? await db.select().from(instruments).where(inArray(instruments.id, instrumentIds))
    : [];

  const metaById = new Map<string, InstrumentMeta>(
    instrumentRows.map((i) => [
      i.id,
      {
        symbol: i.symbol,
        name: i.name,
        displayName: i.displayName ?? null,
        assetClass: i.assetClass,
        unit: i.unit,
        market: i.market,
        isin: i.isin ?? null,
        maturityDate: i.maturityDate ?? null,
        sector: i.sector ?? null,
        sectorWeights: (i.sectorWeights as Record<string, number> | null) ?? null,
        countryWeights: (i.countryWeights as Record<string, number> | null) ?? null,
        sectorCheckedAt: i.sectorCheckedAt ? new Date(i.sectorCheckedAt) : null,
        partialExemptionRate: i.partialExemptionRate ?? null,
        country: i.country ?? null,
        industry: i.industry ?? null,
      },
    ]),
  );

  const refs = instrumentRows.map((i) => ({
    id: i.id,
    ref: {
      symbol: i.symbol,
      market: i.market,
      assetClass: i.assetClass,
      currency: i.currency,
      isin: i.isin ?? undefined,
    } satisfies InstrumentRef,
  }));
  const tCacheStart = performance.now();
  const quotes = await readThroughQuotes(db, marketData, refs, ttlMs);
  const prices: Record<string, { price: string; currency: string; previousClose?: string | null }> =
    {};
  const priceAsOf: Record<string, string> = {};
  for (const [id, q] of Object.entries(quotes)) {
    prices[id] = {
      price: q.price,
      currency: q.currency,
      ...(q.previousClose != null ? { previousClose: q.previousClose } : {}),
    };
    priceAsOf[id] = q.asOf;
  }
  const priceDates: Record<string, string> = {};
  const tPrices = performance.now();

  // Manual price override: for asset classes with no live market-data provider (no
  // provider serves `bond` today — see docs/data_providers.md — and no schedulable
  // secondary-market feed exists for Indonesian retail SR/ORI, see the PR discussion),
  // a user-maintained current price takes precedence over par. Deliberately NOT written
  // into `lastPrices`/`prices` — those are the provider cache, rewritten wholesale on
  // every TTL refresh (readThroughQuotes/upsertLastPrices) and by refreshHeldPrices, which
  // would silently clobber a manual value. `instruments.manualPrice` is its own column
  // for exactly that reason.
  for (const i of instrumentRows) {
    // Bonds only — setManualPrice's route/service gate restricts writes to bonds
    // (see instruments.ts), so manualPrice on a non-bond is a legacy artifact. The
    // Number(...) > 0 guard catches that defensively without applying the override
    // to live-provider-served asset classes.
    if (i.assetClass === "bond" && i.manualPrice && Number(i.manualPrice) > 0 && !prices[i.id]) {
      prices[i.id] = { price: i.manualPrice, currency: i.currency };
      // A manual price is the user's own statement of the current value, so it is dated today
      // (never stale), as the Insights movers treat it, however long ago it was entered.
      priceDates[i.id] = toDateKey(now);
    }
  }

  // Materialize missing manual-price `prices` rows for legacy bonds whose
  // `manualPrice` was set before this PR shipped (so no `prices` row exists at
  // `manualPriceAt`). Idempotent — a no-op when a matching row already exists.
  // Fires once per valuation per instrument with a manual price; the cost is one
  // upsert per such instrument per read, which is negligible relative to the rest
  // of valuePortfolio's work.
  for (const i of instrumentRows) {
    if (i.assetClass === "bond" && i.manualPrice && Number(i.manualPrice) > 0 && i.manualPriceAt) {
      await materializeManualPriceRow(db, i.id);
    }
  }

  // Bonds without a live market price or a manual price are valued at par (face value) —
  // the v1 default; a manual price (above) or a future live provider can override it.
  for (const i of instrumentRows) {
    if (i.assetClass === "bond" && i.faceValue && !prices[i.id]) {
      prices[i.id] = { price: i.faceValue, currency: i.currency };
    }
  }

  // Historical-price fallback: carry forward the last known close for held
  // instruments whose live price lookup returned null (cache miss + provider
  // miss — market holiday, provider outage, etc). MAX_PRICE_CARRY_FORWARD_DAYS
  // ensures a genuinely delisted instrument eventually reverts to unpriced
  // (and falls back to cost basis in summarizePortfolio — issue #744) rather
  // than being carried forever at a stale value. Same threshold the historical
  // backfill uses for its own forward-fill (services/backfill/core.ts) — issue
  // #744 also unified the two, which used to disagree (7 vs 10 days).
  {
    const today = toDateKey(now);
    const missingIds = instrumentIds.filter((id) => !prices[id]);
    if (missingIds.length > 0) {
      // One newest row per instrument inside the carry-forward window (DISTINCT ON) —
      // not every instrument's full price history (audit D6). Anything older than the
      // window would be rejected by the age check below anyway.
      const oldest = new Date(`${today}T00:00:00.000Z`);
      oldest.setUTCDate(oldest.getUTCDate() - MAX_PRICE_CARRY_FORWARD_DAYS);
      const historical = await db
        .selectDistinctOn([pricesTable.instrumentId])
        .from(pricesTable)
        .where(
          and(
            inArray(pricesTable.instrumentId, missingIds),
            lte(pricesTable.date, today),
            gte(pricesTable.date, toDateKey(oldest)),
          ),
        )
        .orderBy(pricesTable.instrumentId, desc(pricesTable.date));
      // DISTINCT ON already yields one newest row per instrument, inside the window.
      for (const row of historical) {
        prices[row.instrumentId] = { price: row.close, currency: row.currency };
        priceDates[row.instrumentId] = row.date;
      }
    }
  }

  // Archived rows are excluded here so they never reach any core derivation.
  const coreTxns: CoreTransaction[] = toCoreTxns(rows);

  // Resolve FX so holdings/cash in other currencies convert to the display currency
  // (no-op when everything is already in displayCurrency).
  const currencies = new Set<string>();
  for (const p of Object.values(prices)) currencies.add(p.currency);
  for (const r of rows) currencies.add(r.currency);
  const tFxStart = performance.now();
  const rates = await getFxRates(db, [...currencies], displayCurrency, now, fxProvider);
  const fx = makeFxRateFn(rates, displayCurrency);
  const tFx = performance.now();

  const tCorpStart = performance.now();
  const cas = await corporateActionsForInstruments(db, instrumentIds, portfolioId);
  const summary = summarizePortfolio({
    transactions: coreTxns,
    corporateActions: cas,
    prices,
    displayCurrency,
    fx,
    costBasisMode,
    cashCounted,
  });

  // Attach standing open FIFO lots to each holding (instrument detail "Acquired / Qty /
  // Price / Cost" table). summarizePortfolio has no lot ledger of its own — openLots
  // replays the same transactions/corporate actions in a separate FIFO-only pass.
  const lotsByInstrument = openLots(coreTxns, cas);
  for (const h of summary.holdings) {
    h.lots = lotsByInstrument.get(h.instrumentId) ?? [];
  }
  const tEnd = performance.now();

  logTiming(undefined, "valuePortfolio", tEnd - t0, {
    portfolioId,
    displayCurrency,
    costBasisMode,
    cashCounted,
    transactionCount: rows.length,
    instrumentCount: instrumentIds.length,
    sqlMs: Math.round((tSql - t0) * 100) / 100,
    priceCacheMs: Math.round((tPrices - tCacheStart) * 100) / 100,
    fxMs: Math.round((tFx - tFxStart) * 100) / 100,
    corpActionsMs: Math.round((tCorpStart - tFx) * 100) / 100,
    computationMs: Math.round((tEnd - tFx) * 100) / 100,
  });

  return {
    coreTxns,
    summary,
    metaById,
    prices,
    priceDates,
    priceAsOf,
    corporateActions: cas,
    fxRates: rates,
  };
}

// In-process cache for valuePortfolio, for the read-serving routes (/summary,
// /performance, /networth, /portfolios/values) — NOT used by the daily/intraday
// snapshot job (services/snapshots.ts), which always calls `valuePortfolio` directly
// so its persisted record is a canonical, uncached computation.
//
// A portfolio's valuation replays every transaction + corporate action from scratch on
// every read (see valuePortfolio above), so a single page load's several endpoints
// (layout net worth, page holdings, page net worth, …) each pay that full cost even
// though most of them are asking for the exact same (portfolio, currency, cost basis,
// boundary) valuation. `transactions` has no `updatedAt` column, so there's no cheap
// version marker to key an always-correct cache on — extending the schema and auditing
// every one of the many transaction-mutating routes (imports, sync, corporate actions,
// reassign, merge, bulk ops, …) to bump it correctly is a much larger, riskier change
// than this perf pass warrants: a missed invalidation site would silently serve stale
// financial figures with no bound on how stale. A short, fixed TTL instead bounds
// staleness to a known, small window regardless of which write path touched the data —
// safe by construction, at the cost of up to DERIVATION_CACHE_TTL_MS of staleness after
// a write (accepted: the product decision here is "up to a minute stale is fine").
// Increased from 5s to 60s after baseline timing showed the full valuation takes
// ~1700ms — the 5s TTL was too short for tab-navigation patterns (by the time a user
// navigates Tab A → Tab B, the 5s had typically expired). 60s keeps tab hops fast
// while bounding write-staleness to at most one minute.
const DERIVATION_CACHE_TTL_MS = 60_000;
const derivationCache = new Map<string, { expiresAt: number; promise: Promise<Valuation> }>();

export function derivationCacheKey(
  portfolioId: string,
  displayCurrency: string,
  costBasisMode: CostBasisMode | undefined,
  cashCounted: boolean,
): string {
  const mode =
    costBasisMode === undefined || costBasisMode === "purchase_price" ? "" : costBasisMode;
  // A read-scoped PAT's valuation loads FX cached-only (lib/fx-cached-only.ts); key it apart
  // so it is never served to a session — this key also fronts the FIFO trade-log cache.
  return `${portfolioId}|${displayCurrency}|${mode}|${cashCounted}${cachedOnlyKeySuffix()}`;
}

/**
 * Cached wrapper around {@link valuePortfolio} — same signature, drop-in for read-serving
 * routes. Caches the in-flight *promise* (not just the resolved value), so concurrent
 * requests for the same (portfolio, currency, cost basis, boundary) within the TTL
 * window collapse onto one computation instead of each re-querying independently — the
 * same shape of win as `React.cache()` on the web side, but time-bounded rather than
 * request-scoped since this process serves many requests.
 */
export async function valuePortfolioCached(
  db: DB,
  marketData: MarketDataService,
  ttlMs: number,
  portfolioId: string,
  displayCurrency: string,
  costBasisMode?: CostBasisMode,
  cashCounted = true,
  /** Injectable clock for deterministic TTL tests (mirrors readThroughQuotes' `now` param) —
   *  defaults to the real clock in production. Also the valuation instant when given;
   *  left unset, the valuation follows valuationNow() (the pinned demo clock in the demo)
   *  while the cache TTL still ticks on the real wall clock. */
  now?: number,
  _log?: FastifyBaseLogger,
  /** See {@link valuePortfolio}. A cached-only (`null`) valuation is cached under its own
   *  key, so a read-scoped PAT's possibly-degraded result is never served to a session. */
  fxProvider?: FxProvider | null,
): Promise<Valuation> {
  const cacheNow = now ?? Date.now();
  // `derivationCacheKey` already keys a read-scoped PAT's request apart; an explicit `null`
  // provider outside such a request gets the same suffix.
  const key =
    derivationCacheKey(portfolioId, displayCurrency, costBasisMode, cashCounted) +
    (fxProvider === null && !isFxCachedOnly() ? ":ro" : "");
  const hit = derivationCache.get(key);
  if (hit && hit.expiresAt > cacheNow) {
    logTiming(undefined, "valuePortfolioCached HIT", 0, {
      key,
      ttlRemaining: hit.expiresAt - cacheNow,
    });
    return withFxMissingRecorded(hit.promise);
  }
  logTiming(undefined, "valuePortfolioCached MISS", 0, { key });
  const promise = valuePortfolio(
    db,
    marketData,
    ttlMs,
    portfolioId,
    displayCurrency,
    costBasisMode,
    cashCounted,
    _log,
    now === undefined ? valuationNow() : new Date(now),
    fxProvider,
  );
  derivationCache.set(key, { expiresAt: cacheNow + DERIVATION_CACHE_TTL_MS, promise });
  // A failed computation must not poison the cache for the rest of the TTL window — drop
  // it immediately so the next call retries instead of re-throwing a stale error.
  promise.catch(() => {
    if (derivationCache.get(key)?.promise === promise) {
      derivationCache.delete(key);
    }
  });
  return withFxMissingRecorded(promise);
}

/**
 * A cached valuation may have been computed under ANOTHER request's missing-FX scope, so
 * re-record its `fxMissingCurrencies` into the current request's scope (audit B2) — the
 * response then reports them even on a cache hit.
 */
function withFxMissingRecorded(promise: Promise<Valuation>): Promise<Valuation> {
  return promise.then((v) => {
    recordFxMissing(v.summary.fxMissingCurrencies);
    return v;
  });
}

/**
 * FIFO trade log cache, keyed by the same derivation key. The FIFO trade log is a pure
 * deterministic function of the valuation inputs (coreTxns, prices, fx rates, corporate
 * actions) — all of which are already cached in the valuation. Since the tax route is
 * the only heavy FIFO consumer and runs on every page load, caching it here avoids
 * re-running computeTrades (the most expensive step) on every tax-route invocation.
 */
const fifoTradeLogCache = new Map<string, { expiresAt: number; tradeLog: TradeLog }>();

/**
 * Get (or compute and cache) the FIFO trade log for a portfolio, sharing the same
 * cache key and TTL as the valuation it depends on.
 */
export async function getCachedFifoTradeLog(
  key: string,
  coreTxns: CoreTransaction[],
  prices: Record<string, { price: string; currency: string }>,
  target: string,
  metaById: Map<string, InstrumentMeta>,
  corporateActions: CorporateAction[],
  fxRates: Record<string, string>,
  now: number = Date.now(),
  /** Extra derived rows (e.g. estimated Vorabpauschale accruals) appended to the trade-log
   *  input. Lazy: only evaluated on a cache miss, so a hit costs no DB work. They are
   *  covered by the same TTL/clear-on-write as the valuation inputs they derive from. */
  extraTransactions?: () => Promise<CoreTransaction[]>,
): Promise<TradeLog> {
  const hit = fifoTradeLogCache.get(key);
  if (hit && hit.expiresAt > now) {
    logTiming(undefined, "fifoTradeLogCache HIT", 0, { key, ttlRemaining: hit.expiresAt - now });
    return hit.tradeLog;
  }
  logTiming(undefined, "fifoTradeLogCache MISS", 0, { key });
  const fx = makeFxRateFn(fxRates, target);
  // Same missing-FX exclusion as buildTradeLog (audit B2).
  const extra = extraTransactions ? await extraTransactions() : [];
  const { convertible } = partitionConvertible(
    extra.length > 0 ? [...coreTxns, ...extra] : coreTxns,
    target,
    fx,
    (id) => prices[id]?.currency,
  );
  const tradeLog = computeTrades({
    transactions: convertible,
    corporateActions,
    prices,
    displayCurrency: target,
    fx,
    method: "fifo",
    instruments: metaById,
  });
  fifoTradeLogCache.set(key, { expiresAt: now + DERIVATION_CACHE_TTL_MS, tradeLog });
  return tradeLog;
}

/**
 * Drop every cached valuation and FIFO trade log. Called from a global `onResponse` hook
 * (see app.ts) after any write, since there's no cheap per-portfolio version marker to
 * invalidate precisely (see valuePortfolioCached's doc comment) — also used directly by
 * tests to reset cache state between cases.
 */
export function clearValuationCache(_log?: FastifyBaseLogger): void {
  const vCount = derivationCache.size;
  derivationCache.clear();
  const tCount = fifoTradeLogCache.size;
  fifoTradeLogCache.clear();
  logTiming(undefined, "clearValuationCache", 0, {
    entriesCleared: vCount,
    tradeLogsCleared: tCount,
  });
}

/** Corporate actions for the given instruments, shaped for @portfolio/core. */
async function corporateActionsForInstruments(
  db: DB,
  instrumentIds: string[],
  portfolioId: string,
): Promise<CorporateAction[]> {
  if (instrumentIds.length === 0) return [];
  const rows = await db
    .select()
    .from(corporateActions)
    .where(
      and(
        inArray(corporateActions.instrumentId, instrumentIds),
        or(isNull(corporateActions.portfolioId), eq(corporateActions.portfolioId, portfolioId)),
      ),
    );
  return rows.map((r) => ({
    instrumentId: r.instrumentId,
    type: r.type,
    ratio: r.ratio,
    exDate: new Date(r.exDate),
    portfolioId: r.portfolioId,
    targetInstrumentId: r.targetInstrumentId ?? undefined,
    ratioTo: r.ratioTo ?? undefined,
    taxableMarketValue: r.taxableMarketValue ?? undefined,
  }));
}

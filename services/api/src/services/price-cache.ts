import { inArray } from "drizzle-orm";
import { lastPrices } from "@portfolio/db";
import type { InstrumentRef, MarketDataService } from "@portfolio/market-data";
import { MAX_PRICE_CARRY_FORWARD_DAYS } from "@portfolio/core";
import type { DB } from "../db/client.js";

export interface PricedRef {
  id: string;
  ref: InstrumentRef;
}

/** Latest price + currency (+ prior close), keyed by instrument id. */
export type PriceMap = Record<
  string,
  { price: string; currency: string; previousClose?: string | null }
>;

/** Cached quote with its `asOf` timestamp, for single-instrument quote callers. */
export interface CachedQuote {
  price: string;
  currency: string;
  previousClose?: string | null;
  asOf: string;
}

function parseQuoteAsOf(asOf: string | null | undefined, fallback: Date): Date {
  if (!asOf) return fallback;
  const t = Date.parse(asOf);
  return Number.isFinite(t) ? new Date(t) : fallback;
}

/** Write fetched quotes into the last_prices cache (one upsert per instrument). */
export async function upsertLastPrices(
  db: DB,
  quotes: Record<
    string,
    { price: string; currency: string; previousClose?: string | null; asOf?: string | null }
  >,
  now: Date,
): Promise<void> {
  for (const [instrumentId, q] of Object.entries(quotes)) {
    const previousClose = q.previousClose ?? null;
    const quoteAsOf = parseQuoteAsOf(q.asOf, now);
    await db
      .insert(lastPrices)
      .values({
        instrumentId,
        price: q.price,
        previousClose,
        currency: q.currency,
        asOf: now,
        quoteAsOf,
      })
      .onConflictDoUpdate({
        target: lastPrices.instrumentId,
        set: { price: q.price, previousClose, currency: q.currency, asOf: now, quoteAsOf },
      });
  }
}

export async function readThroughQuotes(
  db: DB,
  service: MarketDataService | null,
  refs: PricedRef[],
  ttlMs: number,
  now: Date = new Date(),
): Promise<Record<string, CachedQuote>> {
  const quotes: Record<string, CachedQuote> = {};
  if (refs.length === 0) return quotes;

  const cutoff = now.getTime() - ttlMs;
  const cached = await db
    .select()
    .from(lastPrices)
    .where(
      inArray(
        lastPrices.instrumentId,
        refs.map((r) => r.id),
      ),
    );
  const fresh = new Set<string>();
  for (const row of cached) {
    const fetchedAtMs = new Date(row.asOf).getTime();
    const quoteAsOfIso = new Date(row.quoteAsOf ?? row.asOf).toISOString();
    if (fetchedAtMs >= cutoff && !isStaleQuote(quoteAsOfIso, now)) {
      quotes[row.instrumentId] = {
        price: row.price,
        currency: row.currency,
        ...(row.previousClose != null ? { previousClose: row.previousClose } : {}),
        asOf: quoteAsOfIso,
      };
      fresh.add(row.instrumentId);
    }
  }

  const stale = refs.filter((r) => !fresh.has(r.id));
  if (stale.length === 0 || !service) return quotes;

  const fetched = await service.getQuotes(stale.map((r) => ({ id: r.id, ref: r.ref })));
  // A provider can answer with a quote whose own `asOf` is long past (a delisted or
  // suspended symbol, a feed that stopped updating). Older than the shared carry-forward
  // window it counts as MISSING — same threshold as the historical fallback and the
  // backfill (`MAX_PRICE_CARRY_FORWARD_DAYS`) — so the holding drops to the valuation's
  // stale-history/valued-at-cost path instead of being marked to a dead price forever
  // (audit B13). Not written back either: `as_of` is the fetch time, so caching
  // it would launder the dead quote into a "fresh" row for the next TTL window.
  const valid = dropStaleQuotes(fetched, now);
  for (const [instrumentId, q] of Object.entries(valid)) {
    quotes[instrumentId] = {
      price: q.price,
      currency: q.currency,
      ...(q.previousClose != null ? { previousClose: q.previousClose } : {}),
      asOf: parseQuoteAsOf(q.asOf, now).toISOString(),
    };
  }
  await upsertLastPrices(db, valid, now);
  return quotes;
}

/**
 * Read-through last-price cache. Serves quotes fresher than `ttlMs` from the
 * `last_prices` table; for anything missing or stale, fetches live via the
 * provider chain and writes the result back. Keeps portfolio valuation cheap and
 * resilient to provider rate limits / outages instead of hitting providers on
 * every request.
 */
export async function getCachedQuotes(
  db: DB,
  service: MarketDataService,
  refs: PricedRef[],
  ttlMs: number,
  now: Date = new Date(),
): Promise<PriceMap> {
  const quotes = await readThroughQuotes(db, service, refs, ttlMs, now);
  return Object.fromEntries(
    Object.entries(quotes).map(([id, q]) => [
      id,
      {
        price: q.price,
        currency: q.currency,
        ...(q.previousClose != null ? { previousClose: q.previousClose } : {}),
      },
    ]),
  );
}

/**
 * Single-instrument read-through cache lookup, returning `asOf` alongside the
 * price so `/quotes` shares the same cache and staleness gate as valuation.
 */
export async function getCachedQuote(
  db: DB,
  service: MarketDataService | null,
  ref: PricedRef,
  ttlMs: number,
  now: Date = new Date(),
): Promise<CachedQuote | null> {
  const quotes = await readThroughQuotes(db, service, [ref], ttlMs, now);
  return quotes[ref.id] ?? null;
}

/**
 * True when a provider quote's own timestamp is older than `MAX_PRICE_CARRY_FORWARD_DAYS`
 * before `now`. A missing or unparseable `asOf` is NOT treated as stale — a provider that
 * omits the field must not have every quote silently discarded.
 */
export function isStaleQuote(asOf: string | null | undefined, now: Date): boolean {
  if (!asOf) return false;
  const t = Date.parse(asOf);
  if (!Number.isFinite(t)) return false;
  return now.getTime() - t > MAX_PRICE_CARRY_FORWARD_DAYS * 86_400_000;
}

/** `quotes` without the entries {@link isStaleQuote} rejects. */
export function dropStaleQuotes<Q extends { asOf?: string | null }>(
  quotes: Record<string, Q>,
  now: Date,
): Record<string, Q> {
  return Object.fromEntries(Object.entries(quotes).filter(([, q]) => !isStaleQuote(q.asOf, now)));
}

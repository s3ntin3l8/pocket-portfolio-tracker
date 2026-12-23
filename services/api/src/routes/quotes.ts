import type { FastifyInstance } from "fastify";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { instruments } from "@portfolio/db";
import { assetClassSchema, currencyCode } from "@portfolio/schema";
import { getMarketData } from "../services/market-data.js";
import { isReadOnlyPat } from "../plugins/auth.js";
import { getCachedQuote, isStaleQuote } from "../services/price-cache.js";

const quoteQuerySchema = z.object({
  symbol: z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.toUpperCase()),
  market: z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.toUpperCase()),
  assetClass: assetClassSchema,
  currency: currencyCode,
});

export async function quotesRoute(app: FastifyInstance) {
  // Single-instrument quote (drives the add-transaction form context line). Priced
  // through the same last_prices cache and staleness gate as portfolio valuation.
  // Read-scoped PATs stay cache-only (no provider fetch, no last_prices write).
  app.get("/quotes", { preHandler: app.authenticate }, async (request, reply) => {
    const q = quoteQuerySchema.parse(request.query);
    const md = isReadOnlyPat(request) ? null : await getMarketData();
    const now = new Date();
    const instrumentCols = {
      id: instruments.id,
      isin: instruments.isin,
      symbol: instruments.symbol,
      market: instruments.market,
      assetClass: instruments.assetClass,
      currency: instruments.currency,
    };
    const [exact] = await app.db
      .select(instrumentCols)
      .from(instruments)
      .where(and(eq(instruments.market, q.market), eq(instruments.symbol, q.symbol)))
      .limit(1);
    const [instrument] = exact
      ? [exact]
      : await app.db
          .select(instrumentCols)
          .from(instruments)
          .where(
            and(
              sql`upper(trim(${instruments.market})) = ${q.market}`,
              sql`upper(trim(${instruments.symbol})) = ${q.symbol}`,
            ),
          )
          .limit(1);

    const symbol = instrument?.symbol ?? q.symbol;
    const market = instrument?.market ?? q.market;
    // A matching row is priced as the catalog declares it: the fetch writes the shared
    // `last_prices` row, so the query's asset class and currency must not reach it.
    const assetClass = instrument?.assetClass ?? q.assetClass;
    const ref = {
      symbol,
      market,
      assetClass,
      currency: instrument?.currency ?? q.currency,
      ...(instrument?.isin ? { isin: instrument.isin } : {}),
    };

    const ttlMs = md ? app.config.MARKET_DATA_TTL_MS : Number.POSITIVE_INFINITY;
    const quote = instrument
      ? await getCachedQuote(app.db, md, { id: instrument.id, ref }, ttlMs, now)
      : md
        ? await md.getQuote(ref).then((res) => (res && !isStaleQuote(res.asOf, now) ? res : null))
        : null;

    if (!quote) {
      return reply.code(404).send({ error: "quote_unavailable" });
    }
    return {
      symbol,
      market,
      assetClass,
      ...quote,
    };
  });
}

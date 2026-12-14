import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { instruments } from "@portfolio/db";
import { assetClassSchema, currencyCode } from "@portfolio/schema";
import { getMarketData } from "../services/market-data.js";
import { getCachedQuote, isStaleQuote } from "../services/price-cache.js";

const quoteQuerySchema = z.object({
  symbol: z.string().min(1),
  market: z.string().min(1),
  assetClass: assetClassSchema,
  currency: currencyCode,
});

export async function quotesRoute(app: FastifyInstance) {
  // Single-instrument quote (drives the add-transaction form context line). Priced
  // through the same last_prices cache and staleness gate as portfolio valuation.
  app.get("/quotes", { preHandler: app.authenticate }, async (request, reply) => {
    const q = quoteQuerySchema.parse(request.query);
    const md = await getMarketData();
    const now = new Date();
    const [instrument] = await app.db
      .select({ id: instruments.id, isin: instruments.isin })
      .from(instruments)
      .where(and(eq(instruments.market, q.market), eq(instruments.symbol, q.symbol)))
      .limit(1);

    const ref = {
      symbol: q.symbol,
      market: q.market,
      assetClass: q.assetClass,
      currency: q.currency,
      ...(instrument?.isin ? { isin: instrument.isin } : {}),
    };

    const quote = instrument
      ? await getCachedQuote(
          app.db,
          md,
          { id: instrument.id, ref },
          app.config.MARKET_DATA_TTL_MS,
          now,
        )
      : await md.getQuote(ref).then((res) => (res && !isStaleQuote(res.asOf, now) ? res : null));

    if (!quote) {
      return reply.code(404).send({ error: "quote_unavailable" });
    }
    return {
      symbol: q.symbol,
      market: q.market,
      assetClass: q.assetClass,
      ...quote,
    };
  });
}

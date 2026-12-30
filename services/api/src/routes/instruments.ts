import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, asc, eq, gte, ilike, lte, or, count } from "drizzle-orm";
import { toDateKey } from "@portfolio/core";
import { instruments, prices, providerSettings } from "@portfolio/db";
import {
  assetClassSchema,
  bondCouponRateScheduleSchema,
  couponScheduleSchema,
  decimalString,
  fractionRate,
  instrumentInputSchema,
  positiveDecimal,
  type BondCouponRateSchedule,
} from "@portfolio/schema";
import {
  findOrCreateInstrument,
  parseCouponRateSchedule,
  setManualPrice,
  updateInstrument,
} from "../services/instruments.js";
import { getMarketData, goldSources, getBorseFrankfurt } from "../services/market-data.js";
import { isReadOnlyPat } from "../plugins/auth.js";
import { cacheKey } from "./helpers.js";
import { withDerivationCache, createStore } from "../lib/derivation-cache.js";
import {
  FUNDAMENTALS_ASSET_CLASSES,
  isFundamentalsStale,
} from "../services/instrument-metadata.js";
import type { InstrumentFundamentals } from "@portfolio/market-data";
import { MarketDataError } from "@portfolio/market-data";

const instrumentsCache = createStore<{
  rows: (typeof instruments.$inferSelect)[];
  total: number;
}>();

/**
 * Every instrument row leaves the API with its coupon-rate schedule validated.
 *
 * `instruments.coupon_rate_schedule` is untyped jsonb (see `loans.schedule` for the same
 * pattern), so the shape is checked on the way out: a malformed row degrades to "no
 * schedule" instead of reaching the client as an arbitrary object. The list endpoints and
 * the by-id route go through this one helper, so the same row always gets the same answer
 * whichever endpoint asked for it.
 */
function withValidatedSchedule<T extends { couponRateSchedule?: unknown }>(
  row: T,
): T & { couponRateSchedule: BondCouponRateSchedule | null } {
  return { ...row, couponRateSchedule: parseCouponRateSchedule(row.couponRateSchedule) };
}

const searchQuerySchema = z.object({
  q: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
const lookupQuerySchema = z.object({ q: z.string().trim().min(1) });
// Chart-API range tokens understood by the provider chain (Yahoo vocabulary; CoinGecko maps
// the same tokens). An enum keeps free text out of third-party query strings.
export const HISTORY_RANGES = [
  "1d",
  "5d",
  "1mo",
  "3mo",
  "6mo",
  "1y",
  "2y",
  "5y",
  "10y",
  "ytd",
  "max",
] as const;
const historyQuerySchema = z.object({ range: z.enum(HISTORY_RANGES).default("1y") });
const HISTORY_RANGE_DAYS = {
  "1d": 1,
  "5d": 5,
  "1mo": 30,
  "3mo": 91,
  "6mo": 182,
  "1y": 365,
  "2y": 730,
  "5y": 1826,
  "10y": 3652,
} satisfies Record<Exclude<(typeof HISTORY_RANGES)[number], "ytd" | "max">, number>;

function storedHistoryWindow(range: (typeof HISTORY_RANGES)[number]) {
  if (range === "max") return undefined;
  const start = new Date();
  const today = toDateKey(start);
  if (range === "ytd") {
    start.setUTCMonth(0, 1);
  } else {
    start.setUTCDate(start.getUTCDate() - HISTORY_RANGE_DAYS[range]);
  }
  return and(gte(prices.date, toDateKey(start)), lte(prices.date, today));
}

function instrumentMatches(q: string) {
  const pattern = `%${q}%`;
  return or(
    ilike(instruments.symbol, pattern),
    ilike(instruments.name, pattern),
    ilike(instruments.isin, pattern),
    ilike(instruments.wkn, pattern),
  );
}

const patchInstrumentSchema = z.object({
  isin: z.string().nullable().optional(),
  wkn: z.string().nullable().optional(),
  symbol: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  assetClass: assetClassSchema.optional(),
  market: z.string().min(1).optional(),
  // Bond terms — nullable so an admin can clear a wrong value. Same units as
  // instrumentInputSchema: faceValue is per-unit nominal, couponRate is a fraction.
  faceValue: positiveDecimal.nullable().optional(),
  couponRate: fractionRate.nullable().optional(),
  couponSchedule: couponScheduleSchema.nullable().optional(),
  // Floating-rate coupon schedule — nullable so an admin can clear it (the bond then
  // falls back to its flat couponRate, or is not projected at all).
  couponRateSchedule: bondCouponRateScheduleSchema.nullable().optional(),
  maturityDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
    .nullable()
    .optional(),
  // Teilfreistellung override as a fraction (0.30 = 30%). null clears it, so the
  // asset-class default applies again (see buildTfRates).
  partialExemptionRate: fractionRate.nullable().optional(),
});
const enrichQuerySchema = z.object({ q: z.string().trim().min(1) });
const manualPriceSchema = z.object({
  price: decimalString.nullable().refine((v) => v === null || Number(v) > 0, {
    message: "price must be a positive number",
  }),
});

export async function instrumentsRoute(app: FastifyInstance) {
  // Search instruments (shared reference data) for the manual-entry picker.
  app.get("/instruments", { preHandler: app.authenticate }, async (request) => {
    const parsed = searchQuerySchema.parse(request.query);
    const q = parsed.q;
    const pageSize = parsed.pageSize;

    if (parsed.page) {
      const page = parsed.page;
      const ck = cacheKey("instruments", q || "", page, pageSize);
      const { rows, total } = await withDerivationCache(instrumentsCache, ck, async () => {
        const conditions = q ? instrumentMatches(q) : undefined;
        const [cnt, _rows] = await Promise.all([
          conditions
            ? app.db
                .select({ count: count() })
                .from(instruments)
                .where(conditions)
                .then((r) => Number(r[0].count))
            : app.db
                .select({ count: count() })
                .from(instruments)
                .then((r) => Number(r[0].count)),
          conditions
            ? app.db
                .select()
                .from(instruments)
                .where(conditions)
                .orderBy(asc(instruments.symbol), asc(instruments.market))
                .limit(pageSize)
                .offset((page - 1) * pageSize)
            : app.db
                .select()
                .from(instruments)
                .orderBy(asc(instruments.symbol), asc(instruments.market))
                .limit(pageSize)
                .offset((page - 1) * pageSize),
        ]);
        return { rows: _rows.map(withValidatedSchedule), total: cnt };
      });
      request.timingName = "GET /instruments (paginated)";
      request.timingMeta = { q, page, pageSize, total };
      // The cached loader already mapped the rows — validating again here would only
      // repeat the same idempotent check.
      return { rows, total };
    }

    // Legacy path: no pagination, return bare array.
    const conditions = q ? instrumentMatches(q) : undefined;
    const rows = await app.db
      .select()
      .from(instruments)
      .where(conditions)
      .orderBy(asc(instruments.symbol), asc(instruments.market));
    request.timingName = "GET /instruments";
    request.timingMeta = { q, rowCount: rows.length };
    return rows.map(withValidatedSchedule);
  });

  // Discover instruments from market-data providers (ticker/name search or ISIN
  // resolution) to auto-fill the manual-entry form. Complements `GET /instruments`,
  // which only matches already-saved reference data. Provider failures degrade to [].
  app.get("/instruments/lookup", { preHandler: app.authenticate }, async (request) => {
    const { q } = lookupQuerySchema.parse(request.query);
    if (isReadOnlyPat(request)) {
      return app.db
        .select({
          symbol: instruments.symbol,
          name: instruments.name,
          market: instruments.market,
          assetClass: instruments.assetClass,
          currency: instruments.currency,
          isin: instruments.isin,
          wkn: instruments.wkn,
        })
        .from(instruments)
        .where(instrumentMatches(q))
        .orderBy(asc(instruments.symbol), asc(instruments.market))
        .limit(10)
        .then((rows) =>
          rows.map((row) => ({
            ...row,
            isin: row.isin ?? undefined,
            wkn: row.wkn ?? undefined,
            source: "stored",
          })),
        );
    }
    try {
      const md = await getMarketData();
      return await md.search(q);
    } catch (err) {
      request.log.warn({ err }, "instrument lookup failed");
      return [];
    }
  });

  // Selectable gold buyback sources (Antam, and any other configured gold provider) for the
  // manual-entry form's gold flow. Each maps to the `market` to stamp on the instrument so
  // quotes route to the right provider. Registry-driven — no UI change when a source is added.
  app.get("/instruments/gold-sources", { preHandler: app.authenticate }, async () => {
    const rows = await app.db
      .select({
        provider: providerSettings.provider,
        enabled: providerSettings.enabled,
        priority: providerSettings.priority,
      })
      .from(providerSettings);
    return goldSources(rows);
  });

  // Fetch a single instrument by id.
  app.get<{ Params: { id: string } }>(
    "/instruments/:id",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const [inst] = await app.db
        .select()
        .from(instruments)
        .where(eq(instruments.id, request.params.id))
        .limit(1);
      request.timingName = "GET /instruments/:id";
      request.timingMeta = { instrumentId: request.params.id };
      if (!inst) return reply.code(404).send({ error: "instrument_not_found" });
      // The coupon-rate schedule is untyped jsonb (see instruments.coupon_rate_schedule):
      // validate it on the way out so a malformed row degrades to "no schedule" instead
      // of reaching the client as an arbitrary object.
      return withValidatedSchedule(inst);
    },
  );

  // Price history (candles) for an instrument's detail chart.
  app.get<{ Params: { id: string } }>(
    "/instruments/:id/history",
    { preHandler: app.authenticate },
    async (request, reply) => {
      request.timingName = "GET /instruments/:id/history";
      const { range } = historyQuerySchema.parse(request.query);
      const [inst] = await app.db
        .select()
        .from(instruments)
        .where(eq(instruments.id, request.params.id))
        .limit(1);
      if (!inst) {
        request.timingMeta = { instrumentId: request.params.id, range, found: false };
        return reply.code(404).send({ error: "instrument_not_found" });
      }
      if (isReadOnlyPat(request)) {
        request.timingMeta = { instrumentId: inst.id, range, found: true };
        return app.db
          .select({ date: prices.date, close: prices.close, currency: prices.currency })
          .from(prices)
          .where(and(eq(prices.instrumentId, inst.id), storedHistoryWindow(range)))
          .orderBy(asc(prices.date));
      }
      const md = await getMarketData();
      let result: Awaited<ReturnType<typeof md.getHistory>>;
      try {
        result = await md.getHistory(
          {
            symbol: inst.symbol,
            market: inst.market,
            assetClass: inst.assetClass,
            currency: inst.currency,
          },
          range,
        );
      } catch (err) {
        // Pre-#749 this branch was unreachable because providers returned `null` on
        // non-OK HTTP, so the live route always saw a `[]` (and rendered an empty
        // chart). Post-#749 providers throw MarketDataError on non-OK, so a
        // transient 429/5xx now surfaces as a 500 — restore the empty-chart
        // behaviour for the user-facing endpoint. The backfill layer separately
        // catches and counts provider errors against priceFeedErrorCount (issue
        // #749), so the operational signal isn't lost.
        if (err instanceof MarketDataError) {
          request.log.warn(
            { err, instrumentId: inst.id, range },
            "price history fetch failed; returning empty chart",
          );
          request.timingMeta = {
            instrumentId: request.params.id,
            range,
            found: true,
            providerError: true,
          };
          return [];
        }
        throw err;
      }
      request.timingMeta = { instrumentId: request.params.id, range, found: true };
      return result;
    },
  );

  // Fundamentals (market cap, PE, EPS, dividend yield, 52-week range, analyst
  // recommendations, revenue-vs-earnings, next earnings date) for the instrument detail
  // view. Equity/ETF only — other asset classes (gold, bond, mutual_fund, crypto, cash)
  // return null without hitting a provider. Self-heals: serves the cached DB blob when
  // fresh (< 24h), otherwise fetches live and persists. `fundamentalsCheckedAt` is stamped
  // on every attempt that reaches the provider loop — even an empty/failed result — so a
  // provider miss isn't re-queried on every page view, and never clobbers a previously-good
  // cached blob with an empty result. Note: MarketDataService.getFundamentals() already
  // swallows a per-provider exception and returns null (same convention as getQuote/
  // getProfile/etc.), so a throwing provider is indistinguishable here from "no data" and
  // is stamped the same way; the try/catch below only guards failures outside that loop
  // (e.g. getMarketData() itself throwing).
  app.get<{ Params: { id: string } }>(
    "/instruments/:id/fundamentals",
    // Refreshes and persists the row on a stale cache, so a read-scoped PAT is refused.
    { preHandler: app.authenticate, config: { scope: "write" } },
    async (request, reply) => {
      request.timingName = "GET /instruments/:id/fundamentals";
      const [inst] = await app.db
        .select()
        .from(instruments)
        .where(eq(instruments.id, request.params.id))
        .limit(1);
      if (!inst) {
        request.timingMeta = { instrumentId: request.params.id, found: false };
        return reply.code(404).send({ error: "instrument_not_found" });
      }

      if (!FUNDAMENTALS_ASSET_CLASSES.has(inst.assetClass)) {
        request.timingMeta = {
          instrumentId: request.params.id,
          assetClass: inst.assetClass,
          supported: false,
        };
        return null;
      }

      // The jsonb column is stored as a loosely-typed Record; cast at the boundary since
      // `InstrumentFundamentals` (a concrete interface) is what actually flows through.
      const cached = (inst.fundamentals ?? null) as InstrumentFundamentals | null;

      if (!isFundamentalsStale(inst)) {
        request.timingMeta = { instrumentId: request.params.id, cacheHit: true };
        return cached;
      }

      const md = await getMarketData();
      let fetched: InstrumentFundamentals | null = null;
      let fetchFailed = false;
      try {
        fetched = await md.getFundamentals({
          symbol: inst.symbol,
          market: inst.market,
          assetClass: inst.assetClass,
          currency: inst.currency,
          isin: inst.isin ?? undefined,
        });
      } catch (err) {
        fetchFailed = true;
        request.log.warn({ err, instrumentId: inst.id }, "fundamentals fetch failed");
      }

      if (!fetchFailed) {
        await app.db
          .update(instruments)
          .set({
            fundamentalsCheckedAt: new Date(),
            // Only overwrite the stored blob when we actually got something — an
            // empty provider response shouldn't wipe out a previously-good snapshot.
            ...(fetched != null
              ? { fundamentals: fetched as unknown as Record<string, unknown> }
              : {}),
          })
          .where(eq(instruments.id, inst.id));
      }

      request.timingMeta = {
        instrumentId: request.params.id,
        cacheHit: false,
        fetchFailed,
        found: fetched != null,
      };
      return fetched ?? cached;
    },
  );

  // Find-or-create an instrument by its (market, symbol) identity. When the input
  // carries an ISIN with an unrecognised market, an OpenFIGI lookup corrects it before
  // the identity search and insert (best-effort; falls back to the provided market on
  // any failure).
  app.post("/instruments", { preHandler: app.authenticate }, async (request, reply) => {
    const input = instrumentInputSchema.parse(request.body);
    const md = await getMarketData();
    const instrument = await findOrCreateInstrument(app.db, input, {
      actor: { isAdmin: request.user?.isAdmin === true, userId: request.userId },
      log: request.log,
      resolveMarket: async (isin) => {
        const [hit] = await md.search(isin);
        return hit ? { market: hit.market, currency: hit.currency } : null;
      },
    });
    reply.code(201);
    return instrument;
  });

  // Update an instrument's editable identifiers (ISIN, WKN, symbol, name, assetClass).
  // Returns 409 when the new ISIN or WKN is already taken by another row.
  // Admin-gated: this is shared reference data that feeds every user's valuations —
  // find-or-create (POST, above) stays open since it's load-bearing for normal
  // add-transaction flows, but editing an existing instrument's identity is not.
  app.patch<{ Params: { id: string } }>(
    "/instruments/:id",
    { preHandler: app.requireAdmin },
    async (request, reply) => {
      const patch = patchInstrumentSchema.parse(request.body);
      const result = await updateInstrument(app.db, request.params.id, patch);
      if (result === "not_found") return reply.code(404).send({ error: "instrument_not_found" });
      if (result === "conflict") return reply.code(409).send({ error: "identifier_conflict" });
      return result;
    },
  );

  // Set/clear a user-maintained manual price — the substitute for a live market-data
  // provider on asset classes none of them serve (Indonesian retail bonds today; see
  // docs/data_providers.md). Deliberately NOT admin-gated, unlike PATCH above: this is a
  // normal action for maintaining a holding's value, not reference-data curation — same
  // rationale as leaving POST /instruments open. `instruments` is shared reference data,
  // so setting it changes valuation for every user holding the series.
  app.put<{ Params: { id: string } }>(
    "/instruments/:id/manual-price",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const { price } = manualPriceSchema.parse(request.body);
      const result = await setManualPrice(app.db, request.params.id, price);
      if (result === "not_found") return reply.code(404).send({ error: "instrument_not_found" });
      if (result === "not_bond") return reply.code(400).send({ error: "not_a_bond" });
      return result;
    },
  );

  // On-demand enrichment via Börse Frankfurt. Returns ISIN + WKN + ticker together for a
  // given query. Only available when BORSE_FRANKFURT_ENABLED=true. Not on the typeahead.
  app.get(
    "/instruments/enrich",
    // Spends third-party quota on every call, so a read-scoped PAT is refused.
    { preHandler: app.authenticate, config: { scope: "write" } },
    async (request, reply) => {
      const { q } = enrichQuerySchema.parse(request.query);
      const bf = getBorseFrankfurt();
      if (!bf) return reply.code(503).send({ error: "enrichment_unavailable" });
      try {
        return await bf.search(q);
      } catch (err) {
        request.log.warn({ err }, "BF enrichment failed");
        return [];
      }
    },
  );
}

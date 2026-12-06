import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { accountHolders, portfolios, users, userPreferences } from "@portfolio/db";
import type { AllowanceUsage, DeTaxYearSummary, TradeLog } from "@portfolio/core";
import {
  allowanceUsageYTD,
  deTaxYearSummary,
  depotAllowanceUsage,
  partitionConvertible,
  effectiveCapitalGainsTaxRate,
  harvestSuggestions,
  mergeTradeLogs,
} from "@portfolio/core";
import { Decimal } from "decimal.js";
import {
  derivationCacheKey,
  getCachedFifoTradeLog,
  type InstrumentMeta,
} from "../../services/valuation.js";
import {
  collectVorabNeeds,
  estimateVorabFromPrices,
  loadEstimatedVorabRows,
  loadVorabPrices,
} from "../../services/vorab-estimate.js";
import { mapPool } from "../../lib/promise-pool.js";
import { toDecimalSafe } from "../../lib/decimal-safe.js";
import { currentFxMissing } from "../../lib/fx-missing.js";

/**
 * Coerce Drizzle's `fxRates: Record<string, string>` (returned by loadValuation) into the
 * `Map<string, number>` shape `computeIndonesianFinalTaxFromTradeLog` expects. The Record
 * format uses stringified decimals to survive JSON serialization; the ID tax math needs
 * the numeric form.
 */
function makeIdFxRateMap(fxRates: Record<string, string>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [k, v] of Object.entries(fxRates)) out.set(k, Number(v));
  return out;
}

import {
  loadValuation,
  buildTradeLog,
  PORTFOLIO_VALUATION_CONCURRENCY,
  resolveCostBasisMode,
  type PortfolioParams,
} from "./shared.js";
import {
  DE_TAX_ALLOWANCE_DEFAULT_EUR,
  DE_TAX_AMOUNT_CURRENCY,
  carryForwardAppliesToDepot,
  convertLossCarryForward,
  eurTaxAmountsIn,
  eurTaxRoundTrip,
  lossCarryForwardFor,
  restOfYearForecastGross,
  buildTfRates,
  computeIndonesianFinalTaxFromTradeLog,
  loadIdDepositFx,
  loadIdReportFx,
  loadIdGoldFx,
  foreignTaxCreditForYear,
  foreignWithholdingRows,
  deIncomeRows,
  deWithholdingRows,
  loadItemisedTaxes,
  yearTransactionIds,
  type DeTaxBook,
} from "./tax-helpers.js";
import { makeFxRateFn } from "../../services/fx.js";
import { isReadOnlyPat } from "../../plugins/auth.js";

export function registerTaxRoutes(app: FastifyInstance) {
  /**
   * GET /portfolios/:portfolioId/tax
   * German Sparerpauschbetrag headroom and harvest suggestions for a single portfolio.
   * The portfolio's own `taxAllowanceAnnual` (the per-depot Freistellungsauftrag slice)
   * must be configured. The holder's capitalGainsTaxRate is used for the tax rate;
   * the holder's taxAllowanceAnnual is the per-person cap (used for the distribution
   * helper returned in the response so the edit modal can show "€X of €cap allocated").
   */
  app.get<{ Params: PortfolioParams; Querystring: { year?: string } }>(
    "/portfolios/:portfolioId/tax",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const id = request.userId;
      const { portfolioId } = request.params;
      const portfolio = request.portfolio;

      // Tax regime comes from userPreferences; default is "DE". The Indonesian path does
      // NOT require the holder/portfolio FSA allocation that the DE Sparerpauschbetrag
      // path needs — ID is a flat, withheld-at-source regime with no annual allowance.
      const [prefs] = await app.db
        .select({ taxRegime: userPreferences.taxRegime })
        .from(userPreferences)
        .where(eq(userPreferences.userId, id))
        .limit(1);
      const regime: "DE" | "ID" = prefs?.taxRegime === "ID" ? "ID" : "DE";

      if (regime === "DE" && !portfolio.taxAllowanceAnnual) {
        return reply.code(422).send({ error: "tax_allowance_not_configured" });
      }

      const now = new Date();
      const year = request.query.year ? parseInt(request.query.year, 10) : now.getUTCFullYear();

      const holderId = portfolio.accountHolderId;
      let holderProfile: {
        taxAllowanceAnnual: string | null;
        capitalGainsTaxRate: string | null;
        churchTax: boolean | null;
      } | null = null;
      let totalAllocatedForHolder = toDecimalSafe(portfolio.taxAllowanceAnnual);
      // Every depot of the holder (only this one without a holder), for the per-depot FSA usage.
      let siblings: { id: string; taxAllowanceAnnual: string | null; cashCounted: boolean }[] = [
        {
          id: portfolioId,
          taxAllowanceAnnual: portfolio.taxAllowanceAnnual,
          cashCounted: portfolio.cashCounted,
        },
      ];
      let lossCarryForwardInput: { stock?: string; general?: string } | undefined;
      let carryForwardApplied = false;

      if (holderId) {
        const [holderResult, siblingRows, lossCarryForwardResult] = await Promise.all([
          app.db
            .select({
              taxAllowanceAnnual: accountHolders.taxAllowanceAnnual,
              capitalGainsTaxRate: accountHolders.capitalGainsTaxRate,
              churchTax: accountHolders.churchTax,
            })
            .from(accountHolders)
            .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, id)))
            .limit(1),
          app.db
            .select({
              id: portfolios.id,
              taxAllowanceAnnual: portfolios.taxAllowanceAnnual,
              cashCounted: portfolios.cashCounted,
            })
            .from(portfolios)
            .where(and(eq(portfolios.userId, id), eq(portfolios.accountHolderId, holderId))),
          lossCarryForwardFor(app, holderId, year),
        ]);
        const [holder] = holderResult;
        if (holder) holderProfile = holder;

        siblings = siblingRows;
        totalAllocatedForHolder = siblingRows.reduce(
          (sum, p) => sum.plus(toDecimalSafe(p.taxAllowanceAnnual)),
          new Decimal(0),
        );

        if (carryForwardAppliesToDepot(siblingRows.length)) {
          lossCarryForwardInput = lossCarryForwardResult;
          carryForwardApplied = true;
        }
      }

      // The distribution helper compares euro amounts with euro amounts (cap vs per-depot
      // FSA slices), so it stays in EUR — see `holderDistribution.currency`.
      const holderAllowanceCap = new Decimal(
        holderProfile?.taxAllowanceAnnual ?? DE_TAX_ALLOWANCE_DEFAULT_EUR,
      );
      const remainingToDistribute = Decimal.max(
        new Decimal(0),
        holderAllowanceCap.minus(totalAllocatedForHolder),
      );
      const overAllocated = totalAllocatedForHolder.gt(holderAllowanceCap);

      const costBasisMode = await resolveCostBasisMode(app, id);
      const valuation = await loadValuation(
        app,
        portfolioId,
        portfolio.baseCurrency,
        costBasisMode,
        portfolio.cashCounted,
      );
      const { coreTxns, prices, metaById, corporateActions: cas, fxRates } = valuation;
      const cacheKey = derivationCacheKey(
        portfolioId,
        portfolio.baseCurrency,
        costBasisMode,
        portfolio.cashCounted,
      );
      const tradeLog = await getCachedFifoTradeLog(
        cacheKey,
        coreTxns,
        prices,
        portfolio.baseCurrency,
        metaById,
        cas,
        fxRates,
        Date.now(),
        // German Vorabpauschale for funds the broker booked none for (derived, flagged
        // "estimated"). Lazy so a trade-log cache hit costs no price queries.
        regime === "DE"
          ? () => loadEstimatedVorabRows(app.db, coreTxns, cas, metaById, new Date(), app.log)
          : undefined,
      );
      const tfRates = buildTfRates(tradeLog.trades, metaById);
      const assetClasses = Object.fromEntries(
        [...metaById.entries()].map(([iid, m]) => [iid, m.assetClass]),
      );
      // Skip the rest-of-year forecast under ID — the German branch is the only consumer.
      const forecastIncomeRestOfYear =
        regime === "ID"
          ? "0"
          : (
              await restOfYearForecastGross(
                app,
                coreTxns,
                valuation.summary,
                portfolio.baseCurrency,
                year,
                new Date(),
              )
            ).toString();

      // Indonesian final tax: 0.1% of the gross sale value (quantity × price, fees
      // excluded; a recorded sell withholding wins) + a final rate per income type on the
      // income GROSS (`classifyIdIncome`; foreign income kept apart). No
      // Sparerpauschbetrag, no harvesting, no realized-gain computation — so the entire
      // German-shape response (`allowanceUsage`, `harvestSuggestions`,
      // `tfRatesByInstrument`, `holderDistribution`, `carryForwardApplied`) is replaced by a
      // single `indonesianFinalTax` block sourced from the same trade log the German branch
      // uses. Computed BEFORE the German forecast / tf-rates / allowance work below — those
      // are wasted cycles for ID.
      if (regime === "ID") {
        const incomeSources = [{ portfolioId, coreTxns, portfolioCountry: portfolio.country }];
        const fxProvider = isReadOnlyPat(request) ? null : undefined;
        const idTax = computeIndonesianFinalTaxFromTradeLog({
          tradeLog,
          incomeSources,
          cryptoBooks: [
            {
              tradeLog,
              cryptoTaxVenue: portfolio.cryptoTaxVenue,
              portfolioCountry: portfolio.country,
            },
          ],
          // Cached FX only for a read-scoped PAT (audit A7), like the history routes.
          depositFxAt: await loadIdDepositFx(app, incomeSources, fxProvider),
          // Payment-date FX for the report's own amounts. The valuation map above stays
          // the performance rate and is only a fallback when this load is omitted.
          fxAt: await loadIdReportFx(
            app,
            incomeSources,
            [tradeLog],
            portfolio.baseCurrency,
            fxProvider,
          ),
          idrAt: await loadIdGoldFx(
            app,
            incomeSources,
            metaById,
            portfolio.baseCurrency,
            fxProvider,
          ),
          year,
          metaById,
          displayCurrency: portfolio.baseCurrency,
          fxRates: makeIdFxRateMap(fxRates),
        });
        request.timingName = "GET /portfolios/:id/tax";
        request.timingMeta = {
          portfolioId,
          year,
          regime,
        };
        return {
          year,
          regime: "ID" as const,
          currency: portfolio.baseCurrency,
          indonesianFinalTax: idTax,
          harvestSuggestions: [],
        };
      }

      // DE path — all the FSA/Harvest/Tf computations need `portfolio.taxAllowanceAnnual`
      // to be set (guarded by the regime==="DE" 422 above). The FSA slice and the
      // carry-forward are euro amounts; the trade log is in the portfolio's base currency, so
      // they are converted first (no rate → unavailable, reported as fxMissing, never 1:1).
      const toLog = await eurTaxAmountsIn(app, portfolio.baseCurrency, now);
      const allowanceAnnual = toLog ? toLog(portfolio.taxAllowanceAnnual as string) : "0";
      const taxRate = effectiveCapitalGainsTaxRate(holderProfile ?? {});

      const usage = allowanceUsageYTD({
        tradeLog,
        tfRates,
        allowanceAnnual,
        taxRate,
        year,
        forecastIncomeRestOfYear,
        assetClasses,
        lossCarryForward: convertLossCarryForward(lossCarryForwardInput, toLog),
        foreignTaxCredit: await foreignTaxCreditForYear(
          app,
          [
            {
              coreTxns,
              portfolioCountry: portfolio.country,
              metaById,
              fxRates,
            },
          ],
          portfolio.baseCurrency,
          year,
          tfRates,
        ),
      });
      const suggestions = harvestSuggestions({
        tradeLog,
        tfRates,
        allowanceAnnual,
        taxRate,
        year,
        assetClasses,
        usage,
      });

      // Per-depot FSA usage for every depot of the holder (docs/tax.md): each depot's own
      // trade log against its own allocation, in this portfolio's currency like the rest of the
      // response. A sibling's log comes from the same cached valuation/trade-log path, built in
      // this portfolio's currency: it matches the sibling's own `/portfolios/:id/tax` figure when
      // the two base currencies match (otherwise up to cross-rate differences).
      const depotLogs = await mapPool(siblings, PORTFOLIO_VALUATION_CONCURRENCY, async (s) => {
        if (s.id === portfolioId) {
          return { portfolioId, allocated: s.taxAllowanceAnnual, tradeLog, metaById };
        }
        const v = await loadValuation(
          app,
          s.id,
          portfolio.baseCurrency,
          costBasisMode,
          s.cashCounted,
        );
        const log = await getCachedFifoTradeLog(
          derivationCacheKey(s.id, portfolio.baseCurrency, costBasisMode, s.cashCounted),
          v.coreTxns,
          v.prices,
          portfolio.baseCurrency,
          v.metaById,
          v.corporateActions,
          v.fxRates,
          Date.now(),
          () =>
            loadEstimatedVorabRows(
              app.db,
              v.coreTxns,
              v.corporateActions,
              v.metaById,
              new Date(),
              app.log,
            ),
        );
        return {
          portfolioId: s.id,
          allocated: s.taxAllowanceAnnual,
          tradeLog: log,
          metaById: v.metaById,
        };
      });
      const depotMeta = new Map<string, InstrumentMeta>();
      for (const d of depotLogs) for (const [k, m] of d.metaById) depotMeta.set(k, m);
      const depots = depotAllowanceUsage({
        depots: depotLogs.map(({ portfolioId: pid, allocated, tradeLog: log }) => ({
          portfolioId: pid,
          allocated,
          tradeLog: log,
        })),
        tfRates: buildTfRates(
          depotLogs.flatMap((d) => d.tradeLog.trades),
          depotMeta,
        ),
        assetClasses: Object.fromEntries(
          [...depotMeta.entries()].map(([iid, m]) => [iid, m.assetClass]),
        ),
        year,
        ...(carryForwardApplied
          ? { lossCarryForward: convertLossCarryForward(lossCarryForwardInput, toLog) }
          : {}),
        fx: eurTaxRoundTrip(toLog),
      });

      return {
        year,
        regime: "DE" as const,
        currency: portfolio.baseCurrency,
        allowanceUsage: usage,
        harvestSuggestions: suggestions.map((s) => ({
          ...s,
          instrument: metaById.get(s.instrumentId) ?? null,
        })),
        tfRatesByInstrument: tfRates,
        carryForwardApplied,
        holderDistribution: {
          currency: DE_TAX_AMOUNT_CURRENCY,
          holderAllowanceCap: holderAllowanceCap.toFixed(2),
          totalAllocated: totalAllocatedForHolder.toFixed(2),
          remainingToDistribute: remainingToDistribute.toFixed(2),
          overAllocated,
          depots,
        },
      };
    },
  );

  /**
   * GET /networth/tax
   * Aggregated tax summary across all of the user's portfolios (or filtered by holderId).
   * - DE: returns one entry per holder that has at least one depot with a `taxAllowanceAnnual`
   *   (FSA allocation) — same as before.
   * - ID: returns one entry per holder that has any portfolio. ID has no Sparerpauschbetrag
   *   concept, so holders without FSA allocation still surface — the `indonesianFinalTax`
   *   payload is the source of truth for the report (W2 fix: previously ID users with no
   *   FSA allocation got an empty array and the tax detail section rendered zero/unavailable).
   */
  app.get<{ Querystring: { year?: string; holderId?: string } }>(
    "/networth/tax",
    { preHandler: app.authenticate },
    (request, reply) => networthTax(app, request, reply, false),
  );

  /**
   * GET /networth/tax/summary
   * The German figures for one holder's tax year, for a printable "figures for your tax return"
   * page and the withheld-tax report (docs/tax.md "Year summary"): gains and losses per pot
   * before and after Teilfreistellung, the exempt amounts, income by kind, the Vorabpauschale,
   * the tax withheld (itemised where a source document has it), the foreign tax by country and
   * the estimated tax split into its parts — next to the same `allowanceUsage` and
   * `distribution` as `/networth/tax`, so the page needs one request. A sibling route, not a
   * block on `/networth/tax`: it reads every source document of the year and returns per-
   * instrument and per-country rows, which the Tax page and the MCP `get_tax_summary` tool
   * (it passes `/networth/tax` through) do not need. DE regime only; under ID each holder's
   * entry has `summary: null` with `summaryUnavailable: "regime_not_de"`.
   */
  app.get<{ Querystring: { year?: string; holderId?: string } }>(
    "/networth/tax/summary",
    { preHandler: app.authenticate },
    (request, reply) => networthTax(app, request, reply, true),
  );
}

/** A holder on the year summary: its id and tax settings, never its name (personal data the
 *  page already has from `/account-holders`). */
function summaryHolder(holder: {
  id: string;
  taxAllowanceAnnual: string | null;
  capitalGainsTaxRate: string | null;
  churchTax: boolean | null;
  taxResidence: string | null;
}) {
  return {
    id: holder.id,
    taxAllowanceAnnual: holder.taxAllowanceAnnual,
    capitalGainsTaxRate: holder.capitalGainsTaxRate,
    churchTax: holder.churchTax,
    taxResidence: holder.taxResidence,
  };
}

type NetworthTaxRequest = FastifyRequest<{ Querystring: { year?: string; holderId?: string } }>;

/**
 * GET /networth/tax (and, with `withSummary`, GET /networth/tax/summary)
 * Aggregated tax summary across all of the user's portfolios (or filtered by holderId).
 * - DE: returns one entry per holder that has at least one depot with a `taxAllowanceAnnual`
 *   (FSA allocation) — same as before.
 * - ID: returns one entry per holder that has any portfolio. ID has no Sparerpauschbetrag
 *   concept, so holders without FSA allocation still surface — the `indonesianFinalTax`
 *   payload is the source of truth for the report (W2 fix: previously ID users with no
 *   FSA allocation got an empty array and the tax detail section rendered zero/unavailable).
 */
async function networthTax(
  app: FastifyInstance,
  request: NetworthTaxRequest,
  reply: FastifyReply,
  withSummary: boolean,
) {
  const id = request.userId;
  const { holderId: filterHolderId } = request.query;
  const year = request.query.year ? parseInt(request.query.year, 10) : new Date().getUTCFullYear();

  const [u] = await app.db
    .select({ displayCurrency: users.displayCurrency })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  const display = u?.displayCurrency ?? "IDR";

  // Tax regime is per-user; default DE. ID users may have NO FSA allocation, so the
  // holder-include filter below branches on regime.
  const [prefs] = await app.db
    .select({ taxRegime: userPreferences.taxRegime })
    .from(userPreferences)
    .where(eq(userPreferences.userId, id))
    .limit(1);
  const regime: "DE" | "ID" = prefs?.taxRegime === "ID" ? "ID" : "DE";

  if (filterHolderId != null) {
    const [holder] = await app.db
      .select()
      .from(accountHolders)
      .where(and(eq(accountHolders.id, filterHolderId), eq(accountHolders.userId, id)))
      .limit(1);
    if (!holder) return reply.status(404).send({ error: "holder_not_found" });
  }

  const holderRows = await app.db
    .select()
    .from(accountHolders)
    .where(
      filterHolderId != null
        ? and(eq(accountHolders.userId, id), eq(accountHolders.id, filterHolderId))
        : eq(accountHolders.userId, id),
    );

  // The year summary is German-regime only (the Indonesian payload already carries its own
  // per-transaction and per-year figures): under ID each holder says so instead of computing.
  if (withSummary && regime === "ID") {
    return holderRows.map((holder) => ({
      holder: summaryHolder(holder),
      year,
      regime: "ID" as const,
      currency: display,
      summary: null,
      summaryUnavailable: "regime_not_de" as const,
      fxMissingCurrencies: currentFxMissing(),
    }));
  }

  // For ID regime, surface portfolios not yet linked to any account holder under a
  // synthetic "Unallocated" entry — they have ID tax obligations regardless of holder
  // membership, and excluding them was the W2 silent-zero bug. (DE regime: portfolios
  // without a holder can't carry an FSA allocation, so this surface is empty by design.)
  const unallocatedPortfolios =
    regime === "ID" && filterHolderId == null
      ? await app.db
          .select({
            id: portfolios.id,
            cashCounted: portfolios.cashCounted,
            taxAllowanceAnnual: portfolios.taxAllowanceAnnual,
            country: portfolios.country,
            cryptoTaxVenue: portfolios.cryptoTaxVenue,
          })
          .from(portfolios)
          .where(and(eq(portfolios.userId, id), isNull(portfolios.accountHolderId)))
      : [];
  const syntheticUnallocatedHolder =
    unallocatedPortfolios.length > 0
      ? {
          id: "__unallocated__",
          userId: id,
          name: "Unallocated",
          taxAllowanceAnnual: null,
          capitalGainsTaxRate: null,
          churchTax: null,
          taxResidence: null,
          createdAt: new Date(),
        }
      : null;

  type EffectiveHolder =
    (typeof holderRows)[number] | NonNullable<typeof syntheticUnallocatedHolder>;
  const effectiveHolders: EffectiveHolder[] = syntheticUnallocatedHolder
    ? [syntheticUnallocatedHolder, ...holderRows]
    : [...holderRows];

  // Phase 0: each holder's portfolios + FSA allocation (cheap queries), dropping holders
  // the regime has nothing to say about.
  const holderPlans = (
    await mapPool(effectiveHolders, 2, async (holder) => {
      const isSynthetic = holder.id === "__unallocated__";
      const pfs = isSynthetic
        ? unallocatedPortfolios
        : await app.db
            .select({
              id: portfolios.id,
              cashCounted: portfolios.cashCounted,
              taxAllowanceAnnual: portfolios.taxAllowanceAnnual,
              country: portfolios.country,
              cryptoTaxVenue: portfolios.cryptoTaxVenue,
            })
            .from(portfolios)
            .where(and(eq(portfolios.userId, id), eq(portfolios.accountHolderId, holder.id)));

      if (pfs.length === 0) return null;

      const totalAllocated = pfs.reduce(
        (sum, p) => sum.plus(toDecimalSafe(p.taxAllowanceAnnual)),
        new Decimal(0),
      );
      // Under DE, holders without any FSA allocation are filtered — the German summary
      // is meaningless without an allowance to allocate. Under ID, every holder surfaces
      // so the ID payload is reachable regardless of FSA configuration.
      if (regime === "DE" && totalAllocated.isZero()) return null;
      return { holder, pfs, totalAllocated };
    })
  ).filter((r): r is NonNullable<typeof r> => r != null);

  const now = new Date();
  const costBasisMode = await resolveCostBasisMode(app, id);

  // Phase 1: valuations for every portfolio of every surfaced holder (bounded pool).
  const allPfs = holderPlans.flatMap((h) => h.pfs);
  const loaded = await mapPool(allPfs, PORTFOLIO_VALUATION_CONCURRENCY, (p) =>
    loadValuation(app, p.id, display, costBasisMode, p.cashCounted),
  );
  const valuationById = new Map(allPfs.map((p, i) => [p.id, loaded[i]!]));

  // Phase 2 needs every valuation from phase 1 (fund ids and first years come from the
  // loaded transactions), so valuations must load before the batched price query.
  // ONE boundary-price query for the union of fund ids and years (DE only).
  const vorabPriceOn =
    regime === "DE"
      ? await loadVorabPrices(
          app.db,
          loaded.map((v) => collectVorabNeeds(v.coreTxns, v.metaById)),
          now,
        )
      : null;

  // Euro tax amounts → `display`: one FX lookup for the whole request (DE only).
  const toLog = regime === "DE" ? await eurTaxAmountsIn(app, display, now) : null;

  // Phase 3: per-holder trade logs (with the shared estimates) and tax figures.
  const perHolderResults = await mapPool(
    holderPlans,
    2,
    async ({ holder, pfs, totalAllocated }) => {
      const perPortfolio = await mapPool(pfs, PORTFOLIO_VALUATION_CONCURRENCY, async (p) => {
        const {
          coreTxns,
          prices,
          metaById,
          summary,
          fxRates: pFxRates,
          corporateActions: pCas,
        } = valuationById.get(p.id)!;
        const estimatedVorab = vorabPriceOn
          ? estimateVorabFromPrices(coreTxns, pCas, metaById, vorabPriceOn, now, app.log)
          : [];
        const logTxns = estimatedVorab.length > 0 ? [...coreTxns, ...estimatedVorab] : coreTxns;
        // The valuation's own rates, so the trade log and the German per-transaction rows
        // (foreign credit, year summary) convert with one rate map and drop the same
        // instruments for a missing rate (`partitionConvertible`, as `buildTradeLog` does).
        const log = await buildTradeLog(
          app,
          logTxns,
          prices,
          display,
          "fifo",
          costBasisMode,
          metaById,
          undefined,
          pFxRates,
        );
        const deTxns = partitionConvertible(
          logTxns,
          display,
          makeFxRateFn(pFxRates, display),
          (iid) => prices[iid]?.currency,
        ).convertible;
        // Skip restOfYearForecastGross under ID — the forecast is gross-income-only
        // (used by the German branch's harvestSuggestion / FSP path) and the ID
        // branch doesn't read `totalForecastGross`. Saves a per-portfolio query.
        const pfForecast =
          regime === "ID"
            ? Promise.resolve({ toString: () => "0" } as { toString: () => string })
            : restOfYearForecastGross(app, coreTxns, summary, display, year, now);
        const forecast = await pfForecast;
        return {
          portfolioId: p.id,
          allocated: p.taxAllowanceAnnual,
          log,
          metaById,
          coreTxns,
          deTxns,
          portfolioCountry: p.country,
          cryptoTaxVenue: p.cryptoTaxVenue,
          forecast: Number(forecast.toString()),
          rateByCcy: pFxRates as Record<string, string>,
        };
      });
      const logs: TradeLog[] = perPortfolio.map((r) => r.log);
      const meta = new Map<string, InstrumentMeta>();
      let totalForecastGross = 0;
      if (regime !== "ID") {
        for (const { metaById, forecast } of perPortfolio) {
          for (const [k, v] of metaById) meta.set(k, v);
          totalForecastGross += forecast;
        }
      } else {
        for (const { metaById } of perPortfolio) {
          for (const [k, v] of metaById) meta.set(k, v);
        }
      }
      const mergedLog = mergeTradeLogs(logs, display, "fifo");

      // Indonesian final tax: 0.1% of the gross sale value (quantity × price, fees
      // excluded; a recorded sell withholding wins) + a final rate per income type on
      // the income GROSS (`classifyIdIncome`; foreign income kept apart). No
      // Sparerpauschbetrag / harvesting / realized-gain computation. Computed against the
      // holder's MERGED trade log across all their portfolios, so the per-holder ID total
      // includes proceeds from every depot. (W2: previously /networth/tax filtered out
      // holders with no FSA allocation, which silently zeroed the ID payload for ID users
      // — now it surfaces directly.)
      if (regime === "ID") {
        // The per-portfolio loadValuation returned fxRates for each portfolio's display
        // (its baseCurrency), not the networth-level `display`. Re-derive a display→
        // native→display map that covers every distinct native currency across all the
        // holder's portfolios. (mergeTradeLogs already folded the legs into display.)
        const displayRates = new Map<string, number>();
        for (const { rateByCcy } of perPortfolio) {
          for (const [k, v] of Object.entries(rateByCcy ?? {})) displayRates.set(k, Number(v));
        }
        // Per portfolio: cash interest is classified by its own portfolio's country, and
        // its Rp7.5M exemption judged by its own portfolio's balance (one portfolio =
        // one bank).
        const incomeSources = perPortfolio.map((p) => ({
          portfolioId: p.portfolioId,
          coreTxns: p.coreTxns,
          portfolioCountry: p.portfolioCountry,
        }));
        const fxProvider = isReadOnlyPat(request) ? null : undefined;
        const idTax = computeIndonesianFinalTaxFromTradeLog({
          tradeLog: mergedLog,
          incomeSources,
          cryptoBooks: perPortfolio.map((p) => ({
            tradeLog: p.log,
            cryptoTaxVenue: p.cryptoTaxVenue,
            portfolioCountry: p.portfolioCountry,
          })),
          depositFxAt: await loadIdDepositFx(app, incomeSources, fxProvider),
          fxAt: await loadIdReportFx(app, incomeSources, [mergedLog], display, fxProvider),
          idrAt: await loadIdGoldFx(app, incomeSources, meta, display, fxProvider),
          year,
          metaById: meta,
          displayCurrency: display,
          fxRates: displayRates,
        });
        return {
          holder: {
            id: holder.id,
            name: holder.name,
            taxAllowanceAnnual: holder.taxAllowanceAnnual,
            capitalGainsTaxRate: holder.capitalGainsTaxRate,
            churchTax: holder.churchTax,
            taxResidence: holder.taxResidence,
          },
          year,
          regime: "ID" as const,
          currency: display,
          indonesianFinalTax: idTax,
          harvestSuggestions: [],
        };
      }

      const tfRates = buildTfRates(mergedLog.trades, meta);
      const assetClasses = Object.fromEntries(
        [...meta.entries()].map(([iid, m]) => [iid, m.assetClass]),
      );
      const taxRate = effectiveCapitalGainsTaxRate(holder);
      const forecastIncomeRestOfYear = totalForecastGross > 0 ? totalForecastGross.toFixed(2) : "0";
      // Euro amounts (cap, FSA slices, carry-forward): the distribution compares them
      // in EUR; the trade log is in `display`, so what is netted against it is converted
      // (no rate → unavailable, reported as fxMissing — never €1,000 read as 1,000 IDR).
      const lossCarryForwardEur = await lossCarryForwardFor(app, holder.id, year);
      const holderAllowanceCap = new Decimal(
        holder.taxAllowanceAnnual ?? DE_TAX_ALLOWANCE_DEFAULT_EUR,
      );
      const remainingToDistribute = Decimal.max(
        new Decimal(0),
        holderAllowanceCap.minus(totalAllocated),
      );
      const overAllocated = totalAllocated.gt(holderAllowanceCap);

      const allowanceAnnual = toLog
        ? new Decimal(toLog(holderAllowanceCap.toString())).toFixed(2)
        : "0";
      const lossCarryForward = convertLossCarryForward(lossCarryForwardEur, toLog);

      // German rows read the same convertible transactions the trade logs were built from.
      const books: DeTaxBook[] = perPortfolio.map((p) => ({
        coreTxns: p.deTxns,
        portfolioCountry: p.portfolioCountry,
        metaById: p.metaById,
        fxRates: p.rateByCcy,
      }));
      const usageInput = {
        tradeLog: mergedLog,
        tfRates,
        allowanceAnnual,
        taxRate,
        year,
        forecastIncomeRestOfYear,
        assetClasses,
        lossCarryForward,
      };
      let yearSummary: DeTaxYearSummary | null = null;
      let usage: AllowanceUsage;
      if (withSummary) {
        // One read of the year's source documents for the withheld taxes and the foreign
        // credit; `deTaxYearSummary` returns the allowance usage it is built on, with the
        // credit summed from the same rows `foreignTaxCreditForYear` sums.
        const itemised = await loadItemisedTaxes(app, yearTransactionIds(books, year));
        const result = deTaxYearSummary({
          ...usageInput,
          rateSettings: holder,
          income: deIncomeRows(books, display, year),
          withholding: deWithholdingRows(books, itemised, display, year),
          foreign: foreignWithholdingRows(books, itemised, display, year, tfRates),
        });
        usage = result.usage;
        yearSummary = result.summary;
      } else {
        usage = allowanceUsageYTD({
          ...usageInput,
          foreignTaxCredit: await foreignTaxCreditForYear(app, books, display, year, tfRates),
        });
      }
      // Per-depot FSA usage (docs/tax.md): each depot's own trade log against its own
      // allocation. The holder's carry-forward reaches a depot only when it is the only one.
      const depots = depotAllowanceUsage({
        depots: perPortfolio.map((p) => ({
          portfolioId: p.portfolioId,
          allocated: p.allocated,
          tradeLog: p.log,
        })),
        tfRates,
        assetClasses,
        year,
        ...(carryForwardAppliesToDepot(pfs.length) && lossCarryForward ? { lossCarryForward } : {}),
        fx: eurTaxRoundTrip(toLog),
      });
      const distribution = {
        currency: DE_TAX_AMOUNT_CURRENCY,
        holderAllowanceCap: holderAllowanceCap.toFixed(2),
        totalAllocated: totalAllocated.toFixed(2),
        remainingToDistribute: remainingToDistribute.toFixed(2),
        overAllocated,
        depots,
      };
      if (yearSummary) {
        return {
          holder: summaryHolder(holder),
          year,
          regime: "DE" as const,
          currency: display,
          allowanceUsage: usage,
          carryForwardApplied: true,
          distribution,
          summary: yearSummary,
        };
      }
      const suggestions = harvestSuggestions({
        tradeLog: mergedLog,
        tfRates,
        allowanceAnnual,
        taxRate,
        year,
        assetClasses,
        usage,
      });

      return {
        holder: {
          id: holder.id,
          name: holder.name,
          taxAllowanceAnnual: holder.taxAllowanceAnnual,
          capitalGainsTaxRate: holder.capitalGainsTaxRate,
          churchTax: holder.churchTax,
          taxResidence: holder.taxResidence,
        },
        year,
        currency: display,
        allowanceUsage: usage,
        harvestSuggestions: suggestions.map((s) => ({
          ...s,
          instrument: meta.get(s.instrumentId) ?? null,
        })),
        tfRatesByInstrument: tfRates,
        carryForwardApplied: true,
        distribution,
      };
    },
  );
  // The response is an array, so the `fxMissingCurrencies` the hook adds to object
  // bodies never reaches it — carry the request's list on each entry for the web's FX
  // banner (e.g. "EUR" when the allowance could not be converted). NOTE: request-wide,
  // not holder-specific (it includes every depot's valuation misses), and one shared
  // array — fine for a page-level banner; don't read it as a per-holder figure.
  const fxMissingCurrencies = currentFxMissing();
  const result = perHolderResults
    .filter((r): r is NonNullable<typeof r> => r != null)
    .map((r) => ({ ...r, fxMissingCurrencies }));

  request.timingName = "GET /networth/tax";
  request.timingMeta = {
    holderCount: holderRows.length,
    year,
  };
  return result;
}

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  accountHolders,
  holderTaxSettingsYear,
  portfolioTaxAllocationYear,
  portfolios,
  users,
  userPreferences,
} from "@portfolio/db";
import type { AllowanceUsage, DeTaxYearSummary } from "@portfolio/core";
import {
  allowanceUsageYTD,
  deTaxYearSummary,
  depotAllowanceUsage,
  effectiveCapitalGainsTaxRate,
  harvestSuggestions,
  taxSettingsFor,
  taxYearDetail,
  type TradeLog,
} from "@portfolio/core";
import { Decimal } from "decimal.js";
import {
  derivationCacheKey,
  getCachedFifoTradeLog,
  type InstrumentMeta,
} from "../../services/valuation.js";
import { loadEstimatedVorabRows } from "../../services/vorab-estimate.js";
import { mapPool } from "../../lib/promise-pool.js";
import { toDecimalSafe } from "../../lib/decimal-safe.js";
import { currentFxMissing } from "../../lib/fx-missing.js";
import { valuationNow } from "../../lib/valuation-now.js";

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
  instrumentMeta,
  loadValuation,
  parseYear,
  PORTFOLIO_VALUATION_CONCURRENCY,
  resolveCostBasisMode,
  resolveTaxRegime,
  type PortfolioParams,
} from "./shared.js";
import { incomeYearRows } from "./income.js";
import { networthTradeLog, portfolioTradeLog } from "./trades.js";
import {
  DE_TAX_AMOUNT_CURRENCY,
  carryForwardAppliesToDepot,
  convertLossCarryForward,
  eurTaxAmountsIn,
  eurTaxRoundTrip,
  lossCarryForwardFor,
  restOfYearForecastGross,
  buildTfRates,
  computeIndonesianFinalTaxFromTradeLog,
  idExpectedForSources,
  loadIdDepositFx,
  loadIdReportFx,
  loadIdGoldFx,
  foreignTaxCreditForYear,
  foreignWithholdingRows,
  deIncomeRows,
  deWithholdingRows,
  loadItemisedTaxes,
  yearTransactionIds,
} from "./tax-helpers.js";
import { isReadOnlyPat } from "../../plugins/auth.js";
import {
  deTaxInputs,
  deUsageForYear,
  depotAllocationFor,
  idTaxForYear,
  loadNetworthTaxPlans,
} from "./tax-plans.js";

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

      const now = valuationNow();
      const parsedYear = parseYear(request.query.year);
      if (parsedYear === "invalid") return reply.code(400).send({ error: "invalid_year" });
      const year = parsedYear ?? now.getUTCFullYear();

      // Tax regime comes from userPreferences; default is "DE". The Indonesian path does
      // NOT require the holder/portfolio FSA allocation that the DE Sparerpauschbetrag
      // path needs — ID is a flat, withheld-at-source regime with no annual allowance.
      const [prefs] = await app.db
        .select({ taxRegime: userPreferences.taxRegime })
        .from(userPreferences)
        .where(eq(userPreferences.userId, id))
        .limit(1);
      const regime: "DE" | "ID" = prefs?.taxRegime === "ID" ? "ID" : "DE";

      // The depot's own allocation for the requested year (docs/tax.md "Per-depot FSA usage"):
      // the year's row when there is one, else today's `portfolios.taxAllowanceAnnual`.
      let allocationYearRow: typeof portfolioTaxAllocationYear.$inferSelect | undefined;
      if (regime === "DE") {
        [allocationYearRow] = await app.db
          .select()
          .from(portfolioTaxAllocationYear)
          .where(
            and(
              eq(portfolioTaxAllocationYear.portfolioId, portfolioId),
              eq(portfolioTaxAllocationYear.taxYear, year),
            ),
          )
          .limit(1);
      }
      const allocationAnnual = depotAllocationFor(portfolio, allocationYearRow, year);

      if (regime === "DE" && !allocationAnnual) {
        return reply.code(422).send({ error: "tax_allowance_not_configured" });
      }

      const holderId = portfolio.accountHolderId;
      let holderProfile: {
        taxAllowanceAnnual: string | null;
        capitalGainsTaxRate: string | null;
        churchTax: boolean | null;
      } | null = null;
      let totalAllocatedForHolder = toDecimalSafe(allocationAnnual);
      // Each depot's allocation for the requested year, by portfolio id. Starts with this
      // depot's own row; the holder's siblings add theirs below.
      const allocationYearsByPortfolio = new Map<
        string,
        typeof portfolioTaxAllocationYear.$inferSelect
      >();
      if (allocationYearRow) allocationYearsByPortfolio.set(portfolioId, allocationYearRow);
      // Every depot of the holder (only this one without a holder), for the per-depot FSA usage.
      let siblings: { id: string; taxAllowanceAnnual: string | null; cashCounted: boolean }[] = [
        {
          id: portfolioId,
          taxAllowanceAnnual: portfolio.taxAllowanceAnnual,
          cashCounted: portfolio.cashCounted,
        },
      ];
      let yearRow: typeof holderTaxSettingsYear.$inferSelect | undefined;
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
        if (holder) {
          holderProfile = holder;
          // Only for a holder the owner filter above returned.
          [yearRow] = await app.db
            .select()
            .from(holderTaxSettingsYear)
            .where(
              and(
                eq(holderTaxSettingsYear.holderId, holderId),
                eq(holderTaxSettingsYear.taxYear, year),
              ),
            )
            .limit(1);
        }

        const siblingIds = siblingRows.map((p) => p.id);
        const siblingAllocationRows =
          regime === "DE" && siblingIds.length > 0
            ? await app.db
                .select()
                .from(portfolioTaxAllocationYear)
                .where(
                  and(
                    inArray(portfolioTaxAllocationYear.portfolioId, siblingIds),
                    eq(portfolioTaxAllocationYear.taxYear, year),
                  ),
                )
            : [];
        for (const row of siblingAllocationRows) {
          allocationYearsByPortfolio.set(row.portfolioId, row);
        }
        siblings = siblingRows;
        totalAllocatedForHolder = siblingRows.reduce(
          (sum, p) =>
            sum.plus(
              toDecimalSafe(depotAllocationFor(p, allocationYearsByPortfolio.get(p.id), year)),
            ),
          new Decimal(0),
        );

        if (carryForwardAppliesToDepot(siblingRows.length)) {
          lossCarryForwardInput = lossCarryForwardResult;
          carryForwardApplied = true;
        }
      }

      // The distribution helper compares euro amounts with euro amounts (cap vs per-depot
      // FSA slices), so it stays in EUR — see `holderDistribution.currency`.
      const rateSettings = taxSettingsFor(holderProfile ?? {}, yearRow, year);
      const holderAllowanceCap = new Decimal(rateSettings.taxAllowanceAnnual);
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
                valuationNow(),
                cas,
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
        idTax.expected = await idExpectedForSources(
          app,
          [
            {
              portfolioId,
              coreTxns,
              summary: valuation.summary,
              portfolioCountry: portfolio.country,
            },
          ],
          metaById,
          portfolio.baseCurrency,
          makeIdFxRateMap(fxRates),
          year,
        );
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

      // DE path — all the FSA/Harvest/Tf computations need the depot's allocation for the
      // year to be set (guarded by the regime==="DE" 422 above; its year row, else today's
      // `portfolio.taxAllowanceAnnual`). The FSA slice and the
      // carry-forward are euro amounts; the trade log is in the portfolio's base currency, so
      // they are converted first (no rate → unavailable, reported as fxMissing, never 1:1).
      const toLog = await eurTaxAmountsIn(app, portfolio.baseCurrency, now);
      const allowanceAnnual = toLog ? toLog(allocationAnnual as string) : "0";
      const taxRate = effectiveCapitalGainsTaxRate(rateSettings);

      const usage = allowanceUsageYTD({
        tradeLog,
        tfRates,
        allowanceAnnual,
        taxRate,
        rateSettings,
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
        portfolioId,
      });

      // Per-depot FSA usage for every depot of the holder (docs/tax.md): each depot's own
      // trade log against its own allocation, in this portfolio's currency like the rest of the
      // response. A sibling's log comes from the same cached valuation/trade-log path, built in
      // this portfolio's currency: it matches the sibling's own `/portfolios/:id/tax` figure when
      // the two base currencies match (otherwise up to cross-rate differences).
      const depotLogs = await mapPool(siblings, PORTFOLIO_VALUATION_CONCURRENCY, async (s) => {
        if (s.id === portfolioId) {
          return {
            portfolioId,
            allocated: depotAllocationFor(s, allocationYearsByPortfolio.get(s.id), year),
            tradeLog,
            metaById,
          };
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
          allocated: depotAllocationFor(s, allocationYearsByPortfolio.get(s.id), year),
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
          portfolioId: s.portfolioId ?? portfolioId,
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
   * GET /portfolios/:portfolioId/tax/detail
   * The sales and investment income behind one depot's tax year (docs/tax.md "Year detail").
   * No Freistellungsauftrag is needed: nothing here reads an allowance.
   */
  app.get<{ Params: PortfolioParams; Querystring: { year?: string } }>(
    "/portfolios/:portfolioId/tax/detail",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const id = request.userId;
      const portfolio = request.portfolio;
      const parsedYear = parseYear(request.query.year);
      if (parsedYear === "invalid") return reply.code(400).send({ error: "invalid_year" });
      const year = parsedYear ?? valuationNow().getUTCFullYear();
      const regime = await resolveTaxRegime(app, id);
      const log = await portfolioTradeLog(app, {
        portfolio,
        method: "fifo",
        costBasisMode: await resolveCostBasisMode(app, id),
        regime,
      });
      const detail = await yearDetail(app, { log, portfolioIds: [portfolio.id], year, regime });
      request.timingName = "GET /portfolios/:id/tax/detail";
      request.timingMeta = { portfolioId: portfolio.id, year, regime };
      return { ...detail, fxMissingCurrencies: currentFxMissing() };
    },
  );

  /**
   * GET /networth/tax/detail
   * The same per holder entry, in the user's display currency. With `holderId`, that holder's
   * depots. Without it: under DE one entry per holder with a Freistellungsauftrag (the holders
   * of `/networth/tax`), under ID one entry over all depots (`holderId: null`), which is what
   * the Indonesian Tax page shows.
   */
  app.get<{ Querystring: { year?: string; holderId?: string } }>(
    "/networth/tax/detail",
    { preHandler: app.authenticate },
    (request, reply) => networthTaxDetail(app, request, reply),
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

/** The `taxYearDetail` figures of one trade log plus the income of the depots it covers. */
async function yearDetail(
  app: FastifyInstance,
  ctx: {
    log: TradeLog;
    /** Owned by the caller: the income query filters on these alone. */
    portfolioIds: string[];
    year: number;
    regime: "DE" | "ID";
  },
) {
  const { log, portfolioIds, year, regime } = ctx;
  // Both trade-log loaders attach each trade's instrument (`attachInstruments`); `TradeLog`
  // does not type it.
  const trades = log.trades as (TradeLog["trades"][number] & {
    instrument: InstrumentMeta | null;
  })[];
  // Depot by depot, newest first within each; `taxYearDetail` keeps the taxed types.
  const rows = (
    await mapPool(portfolioIds, PORTFOLIO_VALUATION_CONCURRENCY, (pid) =>
      incomeYearRows(app, pid, year),
    )
  ).flat();
  const meta = await instrumentMeta(
    app,
    rows.map((r) => r.instrumentId),
  );
  // Teilfreistellung is a German rule: under ID every rate is 0.
  const tfRates =
    regime === "DE"
      ? buildTfRates(
          trades,
          new Map(trades.flatMap((t) => (t.instrument ? [[t.instrumentId, t.instrument]] : []))),
        )
      : {};
  return {
    currency: log.displayCurrency,
    ...taxYearDetail({
      trades,
      incomeTransactions: rows.map((r) => ({
        ...r,
        instrument: r.instrumentId ? (meta.get(r.instrumentId) ?? null) : null,
      })),
      year,
      tfRates,
    }),
  };
}

/** GET /networth/tax/detail (see the route's comment). */
async function networthTaxDetail(
  app: FastifyInstance,
  request: NetworthTaxRequest,
  reply: FastifyReply,
) {
  const id = request.userId;
  const { holderId } = request.query;
  const parsedYear = parseYear(request.query.year);
  if (parsedYear === "invalid") return reply.code(400).send({ error: "invalid_year" });
  const year = parsedYear ?? valuationNow().getUTCFullYear();

  if (holderId != null) {
    const [holder] = await app.db
      .select({ id: accountHolders.id })
      .from(accountHolders)
      .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, id)))
      .limit(1);
    if (!holder) return reply.status(404).send({ error: "holder_not_found" });
  }

  const regime = await resolveTaxRegime(app, id);
  const costBasisMode = await resolveCostBasisMode(app, id);
  const owned = await app.db
    .select({
      id: portfolios.id,
      cashCounted: portfolios.cashCounted,
      accountHolderId: portfolios.accountHolderId,
      taxAllowanceAnnual: portfolios.taxAllowanceAnnual,
    })
    .from(portfolios)
    .where(eq(portfolios.userId, id))
    .orderBy(asc(portfolios.sortOrder), asc(portfolios.createdAt), asc(portfolios.id));
  // The requested year's depot allocations (a year without a row falls back to today's).
  const ownedAllocationRows =
    owned.length > 0
      ? await app.db
          .select()
          .from(portfolioTaxAllocationYear)
          .where(
            and(
              inArray(
                portfolioTaxAllocationYear.portfolioId,
                owned.map((p) => p.id),
              ),
              eq(portfolioTaxAllocationYear.taxYear, year),
            ),
          )
      : [];
  const allocationYearByPortfolio = new Map(ownedAllocationRows.map((r) => [r.portfolioId, r]));

  let entries: { holderId: string | null; pfs: typeof owned }[];
  if (holderId != null) {
    entries = [{ holderId, pfs: owned.filter((p) => p.accountHolderId === holderId) }];
  } else if (regime === "ID") {
    entries = [{ holderId: null, pfs: owned }];
  } else {
    const holders = await app.db
      .select({ id: accountHolders.id })
      .from(accountHolders)
      .where(eq(accountHolders.userId, id));
    entries = holders
      .map((h) => ({ holderId: h.id, pfs: owned.filter((p) => p.accountHolderId === h.id) }))
      .filter((e) =>
        e.pfs.some(
          (p) =>
            !toDecimalSafe(
              depotAllocationFor(p, allocationYearByPortfolio.get(p.id), year),
            ).isZero(),
        ),
      );
  }

  const details = await mapPool(
    entries.filter((e) => e.pfs.length > 0),
    2,
    async (entry) => {
      const log = await networthTradeLog(app, {
        userId: id,
        holderId: entry.holderId ?? undefined,
        pfs: entry.pfs,
        method: "fifo",
        costBasisMode,
        regime,
      });
      const portfolioIds = entry.pfs.map((p) => p.id);
      return {
        holderId: entry.holderId,
        ...(await yearDetail(app, { log, portfolioIds, year, regime })),
      };
    },
  );
  // Request-wide, like `/networth/tax`'s: the list belongs to the page, not to one holder.
  const fxMissingCurrencies = currentFxMissing();

  request.timingName = "GET /networth/tax/detail";
  request.timingMeta = { holderCount: details.length, year };
  return details.map((d) => ({ ...d, fxMissingCurrencies }));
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
  const parsedYear = parseYear(request.query.year);
  if (parsedYear === "invalid") return reply.code(400).send({ error: "invalid_year" });
  const year = parsedYear ?? valuationNow().getUTCFullYear();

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

  const now = valuationNow();
  const costBasisMode = await resolveCostBasisMode(app, id);
  const plans = await loadNetworthTaxPlans(app, {
    userId: id,
    holderId: filterHolderId,
    holderRows,
    display,
    regime,
    costBasisMode,
    now,
    year,
  });

  // Euro tax amounts → `display`: one FX lookup for the whole request (DE only).
  const toLog = regime === "DE" ? await eurTaxAmountsIn(app, display, now) : null;

  // Per holder: this year's tax figures from the holder's year-independent plan.
  const perHolderResults = await mapPool(plans, 2, async (plan) => {
    const { holder, pfs, perPortfolio, mergedLog, meta } = plan;
    // The holder's total allocated across depots for the requested year (docs/tax.md): each
    // depot's year row, else today's `portfolios.taxAllowanceAnnual`.
    const totalAllocated = pfs.reduce(
      (sum, p) => sum.plus(toDecimalSafe(depotAllocationFor(p, p.allocationYears.get(year), year))),
      new Decimal(0),
    );

    // Indonesian final tax: 0.1% of the gross sale value (quantity × price, fees
    // excluded; a recorded sell withholding wins) + a final rate per income type on
    // the income GROSS (`classifyIdIncome`; foreign income kept apart). No
    // Sparerpauschbetrag / harvesting / realized-gain computation. Computed against the
    // holder's MERGED trade log across all their portfolios, so the per-holder ID total
    // includes proceeds from every depot. (W2: previously /networth/tax filtered out
    // holders with no FSA allocation, which silently zeroed the ID payload for ID users
    // — now it surfaces directly.)
    if (regime === "ID") {
      const idTax = await idTaxForYear(
        app,
        plan,
        year,
        display,
        isReadOnlyPat(request) ? null : undefined,
        true,
      );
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

    const inputs = deTaxInputs(plan, toLog);
    const { tfRates, assetClasses, books } = inputs;
    const { rateSettings, taxRate, holderAllowanceCap, allowanceAnnual } = inputs.settingsFor(year);
    // The rest-of-year income forecast feeds only the projected fields.
    let totalForecastGross = 0;
    for (const p of perPortfolio) {
      totalForecastGross += Number(
        (
          await restOfYearForecastGross(
            app,
            p.coreTxns,
            p.summary,
            display,
            year,
            now,
            p.corporateActions,
          )
        ).toString(),
      );
    }
    const forecastIncomeRestOfYear = totalForecastGross > 0 ? totalForecastGross.toFixed(2) : "0";
    const remainingToDistribute = Decimal.max(
      new Decimal(0),
      holderAllowanceCap.minus(totalAllocated),
    );
    const overAllocated = totalAllocated.gt(holderAllowanceCap);

    const lossCarryForward = convertLossCarryForward(
      await lossCarryForwardFor(app, holder.id, year),
      toLog,
    );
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
        rateSettings,
        holderSettings: rateSettings.source,
        income: deIncomeRows(books, display, year),
        withholding: deWithholdingRows(books, itemised, display, year),
        foreign: foreignWithholdingRows(books, itemised, display, year, tfRates),
      });
      usage = result.usage;
      yearSummary = result.summary;
    } else {
      ({ usage } = await deUsageForYear(
        app,
        plan,
        inputs,
        year,
        display,
        toLog,
        forecastIncomeRestOfYear,
      ));
    }
    // Per-depot FSA usage (docs/tax.md): each depot's own trade log against its own
    // allocation. The holder's carry-forward reaches a depot only when it is the only one.
    const depots = depotAllowanceUsage({
      depots: perPortfolio.map((p) => ({
        portfolioId: p.portfolioId,
        allocated: depotAllocationFor(p, p.allocationYears.get(year), year),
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
        // The settings this year's figures use, so the page's custom-rate line names the
        // rate the estimate was computed with. The cap stays null when neither sets one.
        holder: summaryHolder({
          ...holder,
          taxAllowanceAnnual:
            plan.yearSettings.get(year)?.taxAllowanceAnnual ?? holder.taxAllowanceAnnual,
          capitalGainsTaxRate: rateSettings.capitalGainsTaxRate,
          churchTax: rateSettings.churchTax,
        }),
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
      harvestSuggestions: suggestions.map((s) => {
        if (!s.portfolioId) {
          throw new Error(
            `harvestSuggestions returned a suggestion without portfolioId for instrument ${s.instrumentId}`,
          );
        }
        return {
          ...s,
          portfolioId: s.portfolioId,
          instrument: meta.get(s.instrumentId) ?? null,
        };
      }),
      tfRatesByInstrument: tfRates,
      carryForwardApplied: true,
      distribution,
    };
  });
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

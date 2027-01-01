import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { Decimal } from "decimal.js";
import { accountHolders, portfolios, userPreferences, users } from "@portfolio/db";
import {
  mergeContributionStats,
  type ContributionStats,
  toDateKey,
  type FeeTotals,
  type TradeLog,
} from "@portfolio/core";
import { createStore, withDerivationCache } from "../../lib/derivation-cache.js";
import { currentFxMissing } from "../../lib/fx-missing.js";
import { valuationNow } from "../../lib/valuation-now.js";
import { mapPool } from "../../lib/promise-pool.js";
import { isReadOnlyPat } from "../../plugins/auth.js";
import { cacheKey } from "../helpers.js";
import { networthContributionStats } from "./contributions.js";
import { networthIncomeStats } from "./income.js";
import { feesReportFor } from "./fees.js";
import { buildIncomeStats } from "./income-helpers.js";
import {
  computeInsightsYearlyReturns,
  loadBoundaryFlowsForUser,
} from "./insights/yearly-returns.js";
import {
  buildContributions,
  loadValuation,
  resolveCostBasisMode,
  resolveTaxRegime,
  type PortfolioParams,
} from "./shared.js";
import { loadSnapshotSeries } from "./shared/snapshot-series.js";
import { deTaxInputs, deUsageForYear, idTaxForYear, loadNetworthTaxPlans } from "./tax-plans.js";
import { eurTaxAmountsIn } from "./tax-helpers.js";
import { networthTradeLog, portfolioTradeLog } from "./trades.js";

/** One calendar year of the ledger (docs/years.md). Money is a decimal string in `currency`. */
export interface YearRow {
  year: number;
  /** The current calendar year: every figure is year to date. */
  ytd: boolean;
  netContributed: string;
  /** `/income`'s `byYear` (docs/years.md): every income row, cash interest included. */
  income: {
    net: string;
    taxWithheld: string;
    gross: string;
    payments: number;
    /** Of `net`: account interest (no paying instrument). Already inside `net`. */
    cashInterest: string;
    /** `/income`'s `forecastRestOfYear`: income still expected by 31 Dec, on top of `net`. Null
     *  for every finished year. Its bond-coupon part is before withholding (docs/years.md). */
    expectedRestOfYear: string | null;
  };
  realizedGains: string;
  /** The year's costs by kind (`/fees`' `byYear`; all zero in a year without any). */
  fees: FeeTotals;
  tax: {
    estimated: string | null;
    /** DE: the Sparerpauschbetrag the year used, summed over the holders in scope
     *  (`allowanceUsage.usedYtd`, on the year's holder settings where that year has its own row,
     *  else today's; an unset cap follows the tax year; see `basis.currentSettings`); null
     *  under the ID regime and whenever `estimated` is unavailable. */
    allowanceUsed: string | null;
    /** Why `estimated` is null: no portfolio in scope has an FSA allocation (DE), or a
     *  single portfolio's ledger (tax is a holder figure). */
    unavailable: "no_tax_allowance" | "holder_level" | null;
    /** Some portfolios in scope are outside every holder the tax covers (DE: no holder or no
     *  FSA allocation), so `estimated` leaves their gains and income out. */
    partial: boolean;
  };
  netWorthYearEnd: { value: string; date: string } | null;
  /** The last snapshot before 1 Jan, from the same series as `netWorthYearEnd`. */
  netWorthYearStart: { value: string; date: string } | null;
  /** `end − start − the year's net external flows` (docs/years.md); null when unmeasured. */
  gain: string | null;
  twr: string | null;
  xirr: string | null;
}

export interface YearLedger {
  currency: string;
  regime: "DE" | "ID";
  years: YearRow[];
  basis: {
    costBasisMode: string;
    /** Realized gains use the average-cost method (as `/trades` by default); the German tax
     *  module nets FIFO legs. */
    realizedMethod: "average";
    /** Tax uses the tax regime as it is today, and each year's holder settings where that year
     *  has its own row, else the holder's settings as they are today; only the default for an
     *  unset allowance cap follows the tax year. The flag is constant: it does not say whether a
     *  year had its own settings (docs/years.md). */
    currentSettings: true;
  };
}

const yearsCache = createStore<YearLedger>();

const sumWhere = <T>(items: T[], pick: (t: T) => string | null | undefined) =>
  items.reduce((acc, t) => acc.add(pick(t) ?? "0"), new Decimal(0));

interface Sources {
  currency: string;
  regime: "DE" | "ID";
  costBasisMode: string;
  /** Inclusive: the year of the first transaction in scope, else none. */
  firstYear: number | null;
  contributions: Pick<ContributionStats, "series">;
  incomeByYear: {
    year: string;
    total: string;
    paymentCount: number;
    taxWithheld: string;
    cashInterest: string;
  }[];
  /** `/income`'s `forecastRestOfYear`, from the same stats as `incomeByYear`. */
  forecastRestOfYear: string;
  tradeLog: Pick<TradeLog, "realizedByYear">;
  feesByYear: (FeeTotals & { year: number })[];
  /** Tax for a year, or null with a reason. */
  taxFor: (year: number) => Promise<YearRow["tax"]>;
  netWorth: { date: string; netWorth: string }[];
  /** Boundary flows in `currency`, XIRR-signed (money put in is negative), each at its own date. */
  flows: { amount: string; date: Date }[];
  yearly: { year: number; portfolioTwr: string | null; portfolioXirr: string | null }[];
}

const FEE_KEYS = ["order", "savingsPlan", "account", "financing", "other", "total"] as const;
const feeTotalsOf = (f: FeeTotals | undefined): FeeTotals =>
  Object.fromEntries(FEE_KEYS.map((k) => [k, f?.[k] ?? "0"])) as FeeTotals;

async function assemble(s: Sources): Promise<YearLedger> {
  const now = valuationNow();
  const current = now.getUTCFullYear();
  const years: YearRow[] = [];
  if (s.firstYear !== null) {
    const span = Array.from({ length: current - s.firstYear + 1 }, (_, i) => s.firstYear! + i);
    // Years are independent once the plans are loaded: a bounded pool, not one at a time.
    const taxes = new Map(await mapPool(span, 4, async (y) => [y, await s.taxFor(y)] as const));
    // A currency without a rate drops rows from the flows but not necessarily from the stored
    // snapshots, so the two sides may not pair: every gain is then unmeasured.
    const fxComplete = currentFxMissing().length === 0;
    for (const year of span) {
      const prefix = `${year}-`;
      const income = s.incomeByYear.find((y) => y.year === String(year));
      const net = new Decimal(income?.total ?? "0");
      const tax = new Decimal(income?.taxWithheld ?? "0");
      const lastPoint = [...s.netWorth].reverse().find((p) => p.date.startsWith(prefix));
      const startPoint = [...s.netWorth].reverse().find((p) => p.date < prefix);
      const end = lastPoint ? { value: lastPoint.netWorth, date: lastPoint.date } : null;
      const start = startPoint ? { value: startPoint.netWorth, date: startPoint.date } : null;
      const yearly = s.yearly.find((y) => y.year === year);
      years.push({
        year,
        ytd: year === current,
        netContributed: sumWhere(
          s.contributions.series.filter((m) => m.month.startsWith(prefix)),
          (m) => m.contributed,
        ).toString(),
        income: {
          net: net.toString(),
          taxWithheld: tax.toString(),
          gross: net.add(tax).toString(),
          payments: income?.paymentCount ?? 0,
          cashInterest: income?.cashInterest ?? "0",
          expectedRestOfYear: year === current ? s.forecastRestOfYear : null,
        },
        realizedGains: s.tradeLog.realizedByYear.find((r) => r.year === year)?.amount ?? "0",
        fees: feeTotalsOf(s.feesByYear.find((f) => f.year === year)),
        tax: taxes.get(year)!,
        netWorthYearEnd: end,
        netWorthYearStart: start,
        gain: start && end && fxComplete ? gainOf(start, end, s.flows) : null,
        twr: yearly?.portfolioTwr ?? null,
        xirr: yearly?.portfolioXirr ?? null,
      });
    }
  }
  return {
    currency: s.currency,
    regime: s.regime,
    years,
    basis: { costBasisMode: s.costBasisMode, realizedMethod: "average", currentSettings: true },
  };
}

/**
 * Value change minus the net external flows between the two snapshots. The flows are XIRR-signed
 * (money put in is negative), so adding them takes contributions out of the change and puts money
 * taken out back. The window is the snapshots' own, not the calendar year: a flow dated after a
 * year's last snapshot is not in that end value, and is in the next year's.
 */
function gainOf(
  start: { value: string; date: string },
  end: { value: string; date: string },
  flows: Sources["flows"],
): string {
  return flows
    .filter((f) => {
      const day = toDateKey(f.date);
      return day > start.date && day <= end.date;
    })
    .reduce((acc, f) => acc.add(f.amount), new Decimal(end.value).sub(start.value))
    .toString();
}

/** Each portfolio's flows on its own boundary, at their own dates: what the per-year XIRR and
 *  the gain on the year both read. */
async function ledgerFlows(
  app: FastifyInstance,
  userId: string,
  pfs: { id: string; cashCounted: boolean }[],
  currency: string,
  readOnly: boolean,
) {
  const fxProvider = readOnly ? null : undefined;
  const ids = (inside: boolean) => pfs.filter((p) => p.cashCounted === inside).map((p) => p.id);
  const [insideFlows, outsideFlows] = await Promise.all([
    loadBoundaryFlowsForUser(app, userId, ids(true), currency, "inside", fxProvider),
    loadBoundaryFlowsForUser(app, userId, ids(false), currency, "outside", fxProvider),
  ]);
  return [...insideFlows, ...outsideFlows];
}

/** The per-year TWR and XIRR exactly as `/insights` reports them (range all), without benchmarks. */
async function yearlyReturns(
  app: FastifyInstance,
  userId: string,
  currency: string,
  series: Awaited<ReturnType<typeof loadSnapshotSeries>>,
  boundaryFlows: Sources["flows"],
  readOnly: boolean,
) {
  if (series.dates.length === 0) return [];
  return computeInsightsYearlyReturns({
    app,
    userId,
    displayCurrency: currency,
    fx: { ratesByDate: series.ratesByDate, currencies: series.currencies },
    aggregatedFlows: series.aggregated,
    perPortfolio: [...series.perPortfolio.entries()].map(([id, rows]) => ({
      id,
      flows: rows.map((r) => ({ date: r.date, marketValue: r.netWorth, currency })),
    })),
    boundaryFlows,
    readOnly,
    benchmarks: false,
  });
}

const firstYearOf = (txnLists: { executedAt: Date }[][]): number | null => {
  let min: number | null = null;
  for (const list of txnLists) {
    for (const t of list) {
      const y = t.executedAt.getUTCFullYear();
      if (min === null || y < min) min = y;
    }
  }
  return min;
};

export function registerYearsRoutes(app: FastifyInstance) {
  /**
   * GET /networth/years?holderId=&costBasis=
   * One row per calendar year since the first transaction (docs/years.md), each figure the one
   * its own endpoint reports for that year: net contributed (`/networth/contributions`), income
   * (`/networth/income`), realized gains (`/networth/trades`), estimated tax (`/networth/tax`),
   * year-end net worth (`/networth/history`) and TWR/XIRR (`/insights`). Read-only.
   */
  app.get<{ Querystring: { holderId?: string; costBasis?: string } }>(
    "/networth/years",
    { preHandler: app.authenticate },
    async (request, reply) => {
      request.timingName = "GET /networth/years";
      const id = request.userId;
      const { holderId } = request.query;
      const [u] = await app.db
        .select({ displayCurrency: users.displayCurrency })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      const display = u?.displayCurrency ?? "IDR";
      if (holderId != null) {
        const [holder] = await app.db
          .select({ id: accountHolders.id })
          .from(accountHolders)
          .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, id)))
          .limit(1);
        if (!holder) return reply.code(404).send({ error: "holder_not_found" });
      }
      const pfs = await app.db
        .select({ id: portfolios.id, cashCounted: portfolios.cashCounted })
        .from(portfolios)
        .where(
          holderId != null
            ? and(eq(portfolios.userId, id), eq(portfolios.accountHolderId, holderId))
            : eq(portfolios.userId, id),
        );
      const costBasisMode = await resolveCostBasisMode(app, id, request.query);
      const regime = await resolveTaxRegime(app, id);
      const readOnly = isReadOnlyPat(request);

      const ledger = await withDerivationCache(
        yearsCache,
        cacheKey("networth", id, holderId ?? "", display, costBasisMode ?? "", regime),
        async () => {
          const now = valuationNow();
          const [contrib, incomeStats, tradeLog, series, fees, flows] = await Promise.all([
            networthContributionStats(app, pfs, display, costBasisMode),
            // The contributions step's valuations (same mode): one load per portfolio.
            networthIncomeStats(app, pfs, display, costBasisMode),
            networthTradeLog(app, {
              userId: id,
              holderId,
              pfs,
              method: "average",
              costBasisMode,
              regime,
            }),
            loadSnapshotSeries(
              app,
              pfs.map((p) => p.id),
              display,
              { fxProvider: readOnly ? null : undefined },
            ),
            feesReportFor(
              app,
              pfs.map((p) => p.id),
              display,
            ),
            ledgerFlows(app, id, pfs, display, readOnly),
          ]);
          const holderRows = await app.db
            .select()
            .from(accountHolders)
            .where(
              holderId != null
                ? and(eq(accountHolders.userId, id), eq(accountHolders.id, holderId))
                : eq(accountHolders.userId, id),
            );
          const plans = await loadNetworthTaxPlans(app, {
            userId: id,
            holderId,
            holderRows,
            display,
            regime,
            costBasisMode,
            now,
          });
          const covered = new Set(plans.flatMap((p) => p.pfs.map((x) => x.id)));
          const partial = pfs.some((p) => !covered.has(p.id));
          const toLog = regime === "DE" ? await eurTaxAmountsIn(app, display, now) : null;
          const deInputs = new Map(plans.map((p) => [p, deTaxInputs(p, toLog)]));
          const taxFor = async (year: number): Promise<YearRow["tax"]> => {
            if (plans.length === 0) {
              return {
                estimated: null,
                allowanceUsed: null,
                unavailable: regime === "DE" ? "no_tax_allowance" : null,
                partial,
              };
            }
            let total = new Decimal(0);
            let used = new Decimal(0);
            for (const plan of plans) {
              if (regime === "DE") {
                const { usage } = await deUsageForYear(
                  app,
                  plan,
                  deInputs.get(plan)!,
                  year,
                  display,
                  toLog,
                );
                total = total.add(usage.estimatedTax);
                used = used.add(usage.usedYtd);
              } else {
                const id = await idTaxForYear(
                  app,
                  plan,
                  year,
                  display,
                  readOnly ? null : undefined,
                );
                total = total.add(id.estimatedTax);
              }
            }
            // Each holder's figures are in cents, as /networth/tax reports them.
            return {
              estimated: total.toFixed(2),
              allowanceUsed: regime === "DE" ? used.toFixed(2) : null,
              unavailable: null,
              partial,
            };
          };
          return assemble({
            currency: display,
            regime,
            costBasisMode: costBasisMode ?? "purchase_price",
            // From every confirmed transaction, not the FX-filtered set (which depends on today's
            // rate): a year whose rows all lack a rate still has its row.
            firstYear: firstYearOf([contrib.allTxns]),
            contributions: mergeContributionStats(contrib.perPortfolio, display),
            incomeByYear: incomeStats.byYear,
            forecastRestOfYear: incomeStats.forecastRestOfYear,
            tradeLog,
            feesByYear: fees.byYear,
            taxFor,
            netWorth: series.netWorth,
            flows,
            yearly: await yearlyReturns(app, id, display, series, flows, readOnly),
          });
        },
      );
      request.timingMeta = { portfolioCount: pfs.length, years: ledger.years.length };
      return { ...ledger, fxMissingCurrencies: currentFxMissing() };
    },
  );

  /**
   * GET /portfolios/:portfolioId/years?costBasis=
   * The same for one portfolio, in its base currency, from the per-portfolio endpoints. Tax is a
   * holder figure (`tax.unavailable: "holder_level"`): see `/networth/years?holderId=`.
   */
  app.get<{ Params: PortfolioParams; Querystring: { costBasis?: string } }>(
    "/portfolios/:portfolioId/years",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request) => {
      request.timingName = "GET /portfolios/:id/years";
      const id = request.userId;
      const portfolio = request.portfolio;
      const base = portfolio.baseCurrency;
      const costBasisMode = await resolveCostBasisMode(app, id, request.query);
      const regime = await resolveTaxRegime(app, id);
      const readOnly = isReadOnlyPat(request);
      const ledger = await withDerivationCache(
        yearsCache,
        cacheKey("portfolio", portfolio.id, costBasisMode ?? "", regime),
        async () => {
          const [pref] = await app.db
            .select({ retirementAge: userPreferences.retirementAge })
            .from(userPreferences)
            .where(eq(userPreferences.userId, id))
            .limit(1);
          const { coreTxns, summary, corporateActions } = await loadValuation(
            app,
            portfolio.id,
            base,
            costBasisMode,
            portfolio.cashCounted,
          );
          const [contrib, incomeStats, tradeLog, series, fees, flows] = await Promise.all([
            buildContributions(
              app,
              coreTxns,
              summary,
              base,
              portfolio.birthYear,
              portfolio.portfolioType === "child" ? "child" : "standard",
              portfolio.cashCounted ? "inside" : "outside",
              pref?.retirementAge ?? null,
              corporateActions,
            ),
            buildIncomeStats(app, coreTxns, summary, base, () => portfolio.id),
            portfolioTradeLog(app, { portfolio, method: "average", costBasisMode, regime }),
            loadSnapshotSeries(app, [portfolio.id], base, {
              fxProvider: readOnly ? null : undefined,
            }),
            feesReportFor(app, [portfolio.id], base),
            ledgerFlows(
              app,
              id,
              [{ id: portfolio.id, cashCounted: portfolio.cashCounted }],
              base,
              readOnly,
            ),
          ]);
          return assemble({
            currency: base,
            regime,
            costBasisMode: costBasisMode ?? "purchase_price",
            firstYear: firstYearOf([coreTxns]),
            contributions: contrib,
            incomeByYear: incomeStats.byYear,
            forecastRestOfYear: incomeStats.forecastRestOfYear,
            // The per-portfolio trades cache stores the attached log loosely typed.
            tradeLog: tradeLog as unknown as Pick<TradeLog, "realizedByYear">,
            feesByYear: fees.byYear,
            taxFor: async () => ({
              estimated: null,
              allowanceUsed: null,
              unavailable: "holder_level",
              partial: false,
            }),
            netWorth: series.netWorth,
            flows,
            yearly: await yearlyReturns(app, id, base, series, flows, readOnly),
          });
        },
      );
      return { ...ledger, fxMissingCurrencies: currentFxMissing() };
    },
  );
}

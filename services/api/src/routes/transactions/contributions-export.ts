import type { FastifyInstance, FastifyReply } from "fastify";
import { and, asc, eq } from "drizzle-orm";
import { Decimal } from "decimal.js";
import { accountHolders, portfolios, users } from "@portfolio/db";
import { mergeContributionStats } from "@portfolio/core";
import { currentFxMissing, recordFxMissing } from "../../lib/fx-missing.js";
import { isReadOnlyPat } from "../../plugins/auth.js";
import { CSV_BOM, csvLine, formulaGuard } from "../../services/transactions-csv.js";
import { networthContributionStats } from "./contributions.js";
import { resolveCostBasisMode, type PortfolioParams } from "./shared.js";
import { loadSnapshotSeries } from "./shared/snapshot-series.js";

/** As the transactions export: each request values every depot in scope. */
const EXPORT_RATE_LIMIT = { rateLimit: { max: 10, timeWindow: "1 minute" } };

const BASIS_NOTE =
  "# net contributed on each depot's own cash boundary at today's FX rate; value is the month's last snapshot at that snapshot's rate";

/** Every month (`YYYY-MM`) from `first` through `last`, ascending; empty when `first` is later. */
function monthRange(first: string, last: string): string[] {
  const months: string[] = [];
  let [y, m] = first.split("-").map(Number) as [number, number];
  for (let key = first; key <= last; key = `${y}-${String(m).padStart(2, "0")}`) {
    months.push(key);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return months;
}

const byMonth = (series: { month: string; contributed: string }[]) =>
  new Map(series.map((p) => [p.month, p.contributed]));

/** Money as a plain decimal string, never exponent form. */
const plain = (v: string) => new Decimal(v).toFixed();

/**
 * The monthly contributions file (docs/contributions-export.md) for `pfs`, in `currency`. The
 * contributed figures are `/networth/contributions`' (`networthContributionStats`), the values
 * the snapshot series `/networth/history` reads.
 */
async function sendContributionsCsv(
  app: FastifyInstance,
  reply: FastifyReply,
  opts: {
    userId: string;
    pfs: { id: string; name: string; cashCounted: boolean }[];
    currency: string;
    readOnly: boolean;
  },
) {
  const { pfs, currency } = opts;
  const costBasisMode = await resolveCostBasisMode(app, opts.userId);
  const [contrib, snapshots] = await Promise.all([
    networthContributionStats(app, pfs, currency, costBasisMode),
    loadSnapshotSeries(
      app,
      pfs.map((p) => p.id),
      currency,
      { fxProvider: opts.readOnly ? null : undefined },
    ),
  ]);
  const scope = byMonth(mergeContributionStats(contrib.perPortfolio, currency).series);
  // A depot with a currency lacking a rate has no complete series: its cells stay empty.
  const depots = contrib.perPortfolio.map((stats, i) =>
    contrib.byPortfolio[i]!.fxMissingCurrencies.length > 0 ? null : byMonth(stats.series),
  );
  // Date-ascending, so the last write per month is that month's last snapshot.
  const values = new Map(snapshots.netWorth.map((p) => [p.date.slice(0, 7), p.netWorth]));

  const first = [...scope.keys()].sort()[0];
  const months = first ? monthRange(first, new Date().toISOString().slice(0, 7)) : [];
  let cumulative = new Decimal(0);
  const rows = months.map((month) => {
    const contributed = new Decimal(scope.get(month) ?? "0");
    cumulative = cumulative.add(contributed);
    const value = values.get(month);
    return csvLine([
      month,
      contributed.toFixed(),
      cumulative.toFixed(),
      value === undefined ? "" : plain(value),
      currency,
      ...depots.map((d) => (d ? plain(d.get(month) ?? "0") : "")),
    ]);
  });
  const header = csvLine([
    "month",
    "net_contributed",
    "cumulative_net_contributed",
    "value",
    "currency",
    // The name is guarded on its own: behind the prefix, `csvCell` would not see it.
    ...pfs.map((p) => `net_contributed:${formulaGuard(p.name)}`),
  ]);

  recordFxMissing(contrib.byPortfolio.flatMap((p) => p.fxMissingCurrencies));
  const missing = currentFxMissing();
  const notes = [BASIS_NOTE];
  if (missing.length > 0) {
    notes.push(`# no FX rate, amounts excluded: ${missing.join(" ")}`);
    // A string payload skips the app's preSerialization hook, which sets this elsewhere.
    reply.header("x-fx-missing-currencies", missing.join(","));
  }

  const day = new Date().toISOString().slice(0, 10);
  return reply
    .header("content-type", "text/csv; charset=utf-8")
    .header("content-disposition", `attachment; filename="contributions-${day}.csv"`)
    .header("cache-control", "no-store")
    .send(`${CSV_BOM}${header}${rows.join("")}${notes.map((n) => `${n}\r\n`).join("")}`);
}

export function registerContributionsExportRoutes(app: FastifyInstance) {
  /**
   * GET /networth/contributions/export?holderId=
   * Net contributed and month-end value per month, one column per depot, as CSV. A read-scoped
   * token may read it.
   */
  app.get<{ Querystring: { holderId?: string } }>(
    "/networth/contributions/export",
    { preHandler: app.authenticate, config: EXPORT_RATE_LIMIT },
    async (request, reply) => {
      request.timingName = "GET /networth/contributions/export";
      const userId = request.userId;
      const { holderId } = request.query;
      if (holderId != null) {
        const [holder] = await app.db
          .select({ id: accountHolders.id })
          .from(accountHolders)
          .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, userId)))
          .limit(1);
        if (!holder) return reply.code(404).send({ error: "holder_not_found" });
      }
      const [u] = await app.db
        .select({ displayCurrency: users.displayCurrency })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      const pfs = await app.db
        .select({ id: portfolios.id, name: portfolios.name, cashCounted: portfolios.cashCounted })
        .from(portfolios)
        .where(
          holderId != null
            ? and(eq(portfolios.userId, userId), eq(portfolios.accountHolderId, holderId))
            : eq(portfolios.userId, userId),
        )
        .orderBy(asc(portfolios.name), asc(portfolios.id));
      return sendContributionsCsv(app, reply, {
        userId,
        pfs,
        currency: u?.displayCurrency ?? "IDR",
        readOnly: isReadOnlyPat(request),
      });
    },
  );

  /**
   * GET /portfolios/:portfolioId/contributions/export
   * The same file for one depot, in its base currency.
   */
  app.get<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/contributions/export",
    { preHandler: [app.authenticate, app.requirePortfolio], config: EXPORT_RATE_LIMIT },
    async (request, reply) => {
      request.timingName = "GET /portfolios/:id/contributions/export";
      const { id, name, cashCounted, baseCurrency } = request.portfolio;
      return sendContributionsCsv(app, reply, {
        userId: request.userId,
        pfs: [{ id, name, cashCounted }],
        currency: baseCurrency,
        readOnly: isReadOnlyPat(request),
      });
    },
  );
}

import type { FastifyInstance } from "fastify";
import { and, asc, gte, inArray } from "drizzle-orm";
import { Decimal } from "decimal.js";
import { portfolioSnapshots } from "@portfolio/db";
import { aggregateValueFlows, convert, fxAvailable } from "@portfolio/core";
import { getFxRatesForDates, makeFxRateFn, type FxProvider } from "../../../services/fx.js";

export interface ConvertedSnapshot {
  date: string;
  marketValue: string;
  effectiveFlow: string;
  netWorth: string;
}

/**
 * The stored daily snapshots of `pfIds` in `display`, the one conversion `/networth/history`,
 * `/insights` and the year ledger share. Each row converts at its own date's rate (one
 * `getFxRatesForDates` load, which also covers `extraCurrencies`, e.g. the benchmark's); a row
 * whose currency has no rate is left out (never 1:1, audit B2) and the currency is reported as
 * fxMissingCurrencies. Rates carry forward/back over the whole date grid, so this drops a
 * portfolio's whole leg consistently, never single days of it.
 *
 * `netWorth` is the aggregate net worth per date with `/networth/history`'s rule: a portfolio
 * with no snapshot on a date keeps its last known value from the day it first has one (#1172),
 * and such a date is flagged `carried`.
 */
export async function loadSnapshotSeries(
  app: FastifyInstance,
  pfIds: string[],
  display: string,
  opts: { start?: string | null; extraCurrencies?: string[]; fxProvider?: FxProvider | null },
) {
  const conds = [inArray(portfolioSnapshots.portfolioId, pfIds)];
  if (opts.start) conds.push(gte(portfolioSnapshots.date, opts.start));
  const snapRows =
    pfIds.length === 0
      ? []
      : await app.db
          .select()
          .from(portfolioSnapshots)
          .where(and(...conds))
          .orderBy(asc(portfolioSnapshots.date));

  const currencies = [
    ...new Set([...snapRows.map((r) => r.currency), ...(opts.extraCurrencies ?? [])]),
  ];
  const dates = [...new Set(snapRows.map((r) => r.date))];
  const ratesByDate = await getFxRatesForDates(app.db, currencies, display, dates, opts.fxProvider);
  const rows = snapRows.filter((r) =>
    fxAvailable(r.currency, display, makeFxRateFn(ratesByDate.get(r.date) ?? {}, display)),
  );

  const perPortfolio = new Map<string, ConvertedSnapshot[]>();
  for (const r of rows) {
    const fx = makeFxRateFn(ratesByDate.get(r.date) ?? {}, display);
    const list = perPortfolio.get(r.portfolioId) ?? [];
    list.push({
      date: r.date,
      marketValue: convert(r.marketValue ?? "0", r.currency, display, fx),
      effectiveFlow: convert(r.effectiveFlow ?? "0", r.currency, display, fx),
      netWorth: convert(r.netWorth ?? "0", r.currency, display, fx),
    });
    perPortfolio.set(r.portfolioId, list);
  }

  const aggregated = aggregateValueFlows(
    [...perPortfolio.values()].map((list) =>
      list.map((c) => ({
        date: c.date,
        marketValue: c.marketValue,
        effectiveFlow: c.effectiveFlow,
      })),
    ),
  );

  // A portfolio missing a date keeps its last known value from the day it first has one, so
  // the aggregate does not dip by the whole portfolio (#1172).
  const nwByDate = new Map<string, Decimal>();
  const carriedDates = new Set<string>();
  for (const list of perPortfolio.values()) {
    const own = new Map<string, Decimal>();
    for (const r of list) own.set(r.date, (own.get(r.date) ?? new Decimal(0)).add(r.netWorth));
    let last: Decimal | null = null;
    for (const p of aggregated) {
      const nw = own.get(p.date);
      if (nw !== undefined) last = nw;
      else if (last !== null) carriedDates.add(p.date);
      const v = nw ?? last;
      if (v !== null) nwByDate.set(p.date, (nwByDate.get(p.date) ?? new Decimal(0)).add(v));
    }
  }
  const netWorth = aggregated.map((p) => ({
    date: p.date,
    netWorth: (nwByDate.get(p.date) ?? new Decimal(0)).toFixed(),
    carried: carriedDates.has(p.date),
  }));

  return { ratesByDate, currencies, dates, perPortfolio, aggregated, netWorth };
}

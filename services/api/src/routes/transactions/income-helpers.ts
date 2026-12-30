import type { FastifyInstance } from "fastify";
import { Decimal } from "decimal.js";
import { and, eq, inArray } from "drizzle-orm";
import { dividendEvents, instruments } from "@portfolio/db";
import {
  computeHoldings,
  trailingIncomeByInstrument,
  trailingYield,
  aggregateIncome,
  projectCoupons,
  projectDividends,
  projectNextYearDividends,
  blendAnnouncedDividends,
  dividendIntervalMonths,
  dividendRunRateSamples,
  toDateKey,
  toMonthKey,
  incomeFlow,
  type CoreTransaction,
  type PortfolioSummary,
  convert,
  excludeMissingFx,
} from "@portfolio/core";
import { getFxRates, makeFxRateFn } from "../../services/fx.js";
import { parseCouponRateSchedule } from "../../services/instruments.js";
import { corporateActionsFor, instrumentMeta } from "./shared.js";
import { valuationNow } from "../../lib/valuation-now.js";

export async function buildIncomeStats(
  app: FastifyInstance,
  coreTxns: CoreTransaction[],
  summary: PortfolioSummary,
  display: string,
  /** The depot of each transaction: depot-scoped corporate actions apply to that depot only. */
  portfolioIdOf: (txId: string) => string | undefined,
) {
  const now = valuationNow();
  const incomeTxns = coreTxns.filter((t) => t.type === "dividend" || t.type === "coupon");
  const interestTxns = coreTxns.filter((t) => t.type === "interest");
  // Non-instrument income that still counts toward the totals (see `otherEvents` below).
  const otherTxns = coreTxns.filter(
    (t) => t.type === "interest" || t.type === "bonus_cash" || t.type === "tax",
  );

  const ccys = [...new Set([...incomeTxns, ...otherTxns].map((t) => t.currency))];
  const rates = await getFxRates(app.db, ccys, display);
  // Income figures are pure sums: an amount with no FX rate is excluded (contributes 0)
  // and its currency reported as fxMissingCurrencies — never 1:1, never a failed request.
  // That includes the monthly/byYear buckets: each is a SUM over income events, so a
  // 0-converted event is excluded from its bucket, not shown as a point of its own
  // (excludeMissingFx's constraint is about single-source points and per-item values).
  const fx = excludeMissingFx(makeFxRateFn(rates, display));

  const meta = await instrumentMeta(app, [
    ...incomeTxns.map((t) => t.instrumentId),
    ...summary.holdings.map((h) => h.instrumentId),
  ]);

  const enriched = incomeTxns
    .map((t) => {
      const im = t.instrumentId ? meta.get(t.instrumentId) : undefined;
      return {
        transactionId: t.id ?? null,
        portfolioId: (t.id && portfolioIdOf(t.id)) ?? null,
        instrumentId: t.instrumentId,
        symbol: im?.symbol ?? null,
        name: im?.name ?? null,
        displayName: im?.displayName ?? null,
        assetClass: im?.assetClass ?? null,
        type: t.type,
        date: toDateKey(t.executedAt),
        // The row's net cash amount (`incomeFlow`: per-unit rows scaled by quantity, minus fees):
        // the same figure the summary's income is built from, so the two cannot disagree.
        price: incomeFlow(t).toString(),
        tax: t.tax ?? "0",
        currency: t.currency,
        executedAt: t.executedAt,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const since = new Date(now);
  since.setUTCFullYear(since.getUTCFullYear() - 1);
  const trailing = trailingIncomeByInstrument(coreTxns, since, display, fx);

  const sumInterest = (rows: typeof interestTxns) =>
    rows
      .reduce(
        (sum, t) =>
          sum.plus(new Decimal(convert(incomeFlow(t).toString(), t.currency, display, fx))),
        new Decimal(0),
      )
      .toString();
  const interest = {
    ytd: sumInterest(
      interestTxns.filter((t) => t.executedAt.getUTCFullYear() === now.getUTCFullYear()),
    ),
    ttm: sumInterest(interestTxns.filter((t) => t.executedAt >= since)),
    lifetime: sumInterest(interestTxns),
    currency: display,
  };

  type Holding = PortfolioSummary["holdings"][number];
  type PricedHolding = Holding & { marketValueDisplay: string; costBasisDisplay: string };
  const yields = summary.holdings
    .filter(
      (h): h is PricedHolding =>
        h.marketValueDisplay !== null &&
        h.costBasisDisplay !== null &&
        Number(h.marketValueDisplay) !== 0 &&
        Number(trailing[h.instrumentId] ?? 0) > 0,
    )
    .map((h) => {
      const trailingIncome = trailing[h.instrumentId] ?? "0";
      const im = meta.get(h.instrumentId);
      const marketValue = h.marketValueDisplay;
      const costBasis = h.costBasisDisplay;
      return {
        instrumentId: h.instrumentId,
        symbol: im?.symbol ?? "—",
        name: im?.name ?? null,
        displayName: im?.displayName ?? null,
        assetClass: im?.assetClass ?? null,
        market: im?.market ?? null,
        trailingIncome,
        marketValue,
        costBasis,
        yield: trailingYield(trailingIncome, marketValue),
        yieldOnCost: trailingYield(trailingIncome, costBasis),
        currency: display,
      };
    })
    .sort((a, b) => Number(b.yield ?? 0) - Number(a.yield ?? 0));

  const heldIds = summary.holdings.map((h) => h.instrumentId);
  const bondRows = heldIds.length
    ? await app.db
        .select()
        .from(instruments)
        .where(and(inArray(instruments.id, heldIds), eq(instruments.assetClass, "bond")))
    : [];
  const qtyById = new Map(summary.holdings.map((h) => [h.instrumentId, h.quantity]));
  // A floating-rate bond (SBR/ST) may carry NO flat coupon rate at all — its schedule's
  // floor rate is then the base rate. Bonds with neither are not projected (same as
  // before #752).
  const positions = bondRows
    .map((b) => ({ b, schedule: parseCouponRateSchedule(b.couponRateSchedule) }))
    .filter(({ b, schedule }) => b.faceValue && b.maturityDate && (b.couponRate || schedule))
    .map(({ b, schedule }) => ({
      instrumentId: b.id,
      symbol: b.symbol,
      name: b.name,
      quantity: qtyById.get(b.id) ?? "0",
      faceValue: b.faceValue as string,
      couponRate: (b.couponRate ?? schedule?.floorRate) as string,
      couponSchedule: b.couponSchedule,
      couponRateSchedule: schedule,
      maturityDate: b.maturityDate as string,
      currency: b.currency,
    }));
  const upcomingCoupons12mo = projectCoupons(positions, 12, now);
  const yearEnd = new Date(Date.UTC(now.getUTCFullYear(), 11, 31, 23, 59, 59, 999));
  const restOfYearCoupons = projectCoupons(positions, yearEnd, now).filter(
    (c) => c.date > toDateKey(now),
  );

  const heldQtyMap = new Map(
    summary.holdings.filter((h) => Number(h.quantity) > 0).map((h) => [h.instrumentId, h.quantity]),
  );
  // Held quantity at a date, computed PER PORTFOLIO and summed — never one computeHoldings
  // over every portfolio's pooled rows: the cost-basis walk throws when one instrument is
  // booked in different currencies in different depots (valid per depot), which used to
  // 500 the aggregate income route (audit B13).
  const txnsByPortfolio = new Map<string, CoreTransaction[]>();
  // Every row must resolve to its depot — a silent fallback bucket would re-pool unattributed
  // rows (bringing back the mixed-currency throw this split exists to avoid).
  for (const t of coreTxns) {
    const pfKey = t.id ? portfolioIdOf(t.id) : undefined;
    if (pfKey === undefined) {
      throw new Error(
        `buildIncomeStats: transaction ${t.id ?? "(no id)"} has no portfolio attribution`,
      );
    }
    const list = txnsByPortfolio.get(pfKey) ?? [];
    list.push(t);
    txnsByPortfolio.set(pfKey, list);
  }
  const corpActions = await corporateActionsFor(app, heldIds, [...txnsByPortfolio.keys()]);
  const corpActionsOf = (pfId: string) =>
    corpActions.filter((ca) => ca.portfolioId == null || ca.portfolioId === pfId);
  const holdingsCache = new Map<number, Map<string, string>>();
  const qtyAt = (instrumentId: string, at: Date): string => {
    const key = at.getTime();
    if (!holdingsCache.has(key)) {
      const pooled = new Map<string, Decimal>();
      for (const [pfId, txns] of txnsByPortfolio) {
        for (const h of computeHoldings(txns, corpActionsOf(pfId), at)) {
          pooled.set(
            h.instrumentId,
            (pooled.get(h.instrumentId) ?? new Decimal(0)).add(h.quantity),
          );
        }
      }
      holdingsCache.set(key, new Map([...pooled].map(([id, q]) => [id, q.toString()])));
    }
    return holdingsCache.get(key)!.get(instrumentId) ?? "0";
  };

  // Keep one upcoming row per (instrument, date) so totals, the calendar and Coming up keep
  // their combined amounts, and attach `portfolioIds` from the per-portfolio holdings at `now`.
  const portfoliosByInstrument = new Map<string, string[]>();
  for (const [pfId, txns] of txnsByPortfolio) {
    for (const h of computeHoldings(txns, corpActionsOf(pfId), now)) {
      if (new Decimal(h.quantity).gt(0)) {
        const list = portfoliosByInstrument.get(h.instrumentId) ?? [];
        list.push(pfId);
        portfoliosByInstrument.set(h.instrumentId, list);
      }
    }
  }
  const pastDivs = enriched.filter((e) => e.type === "dividend");

  const accCutoff = new Date(now);
  accCutoff.setUTCFullYear(accCutoff.getUTCFullYear() - 1);
  const sharesAccumulated = new Map<string, number>();
  for (const t of coreTxns) {
    if (
      (t.type !== "buy" && t.type !== "savings_plan") ||
      t.kind === "saveback" ||
      !t.instrumentId ||
      t.executedAt < accCutoff
    )
      continue;
    sharesAccumulated.set(
      t.instrumentId,
      (sharesAccumulated.get(t.instrumentId) ?? 0) + Number(t.quantity),
    );
  }
  const accumulation = new Map<string, string>(
    [...sharesAccumulated.entries()].map(([id, total]) => [id, String(total / 12)]),
  );

  const projectedDividends = projectDividends(pastDivs, heldQtyMap, qtyAt, now, {
    accumulation,
  });

  const projectedNextYear = projectNextYearDividends(pastDivs, heldQtyMap, qtyAt, now, {
    accumulation,
    applyGrowth: true,
  });

  const todayStr = toDateKey(now);
  const nextYearEndStr = toDateKey(new Date(Date.UTC(now.getUTCFullYear() + 1, 11, 31)));
  const announcedRows =
    heldIds.length > 0
      ? await app.db
          .select()
          .from(dividendEvents)
          .where(inArray(dividendEvents.instrumentId, heldIds))
      : [];

  const futureAnnouncedByInstrument = new Map<
    string,
    {
      exDate: string;
      /** Matching date against projections: the pay date when known, else the ex-date. */
      payDate: string;
      amount: string;
      currency: string;
      status: "announced" | "paid";
      perShare: string;
      quantity: string;
    }[]
  >();
  for (const row of announcedRows) {
    const qty = heldQtyMap.get(row.instrumentId);
    if (!qty) continue;
    const totalAmount = String(Number(row.amountPerShare) * Number(qty));
    const list = futureAnnouncedByInstrument.get(row.instrumentId) ?? [];
    list.push({
      exDate: row.exDate,
      payDate: row.payDate ?? row.exDate,
      amount: totalAmount,
      currency: row.currency,
      status: row.status,
      perShare: row.amountPerShare,
      quantity: qty,
    });
    futureAnnouncedByInstrument.set(row.instrumentId, list);
  }

  const yearEndStr = toDateKey(new Date(Date.UTC(now.getUTCFullYear(), 11, 31)));
  // Cadence per instrument (bucketed the way the projection engines do) sets how close an
  // announced payment must be to a projected one to replace it.
  const intervalFor = dividendIntervalMonths(pastDivs, now);
  const announcedIn = (from: string, to: string) =>
    [...futureAnnouncedByInstrument.entries()].flatMap(([instrumentId, rows]) =>
      rows
        .filter((r) => r.exDate > from && r.exDate <= to)
        .map((r) => ({
          instrumentId,
          date: r.payDate,
          perShare: r.perShare,
          currency: r.currency,
        })),
    );
  // Announced rows are windowed by ex-date (amounts below) but matched to projections by pay
  // date, and the two can fall in different years (Dec ex / Jan pay). Blend them against both
  // years' projections at once, so the slot a row covers is removed from whichever year it is
  // in, then split the survivors back by date. A row near the year boundary can therefore
  // consume a slot in the other year than its ex-date window (its amount is counted once, in
  // its own window): the announcement replaces the payment it stands for, wherever that was.
  const survivingProjected = blendAnnouncedDividends(
    [...projectedDividends, ...projectedNextYear],
    announcedIn(todayStr, nextYearEndStr),
    intervalFor,
    dividendRunRateSamples(pastDivs, qtyAt, now),
  );
  const blendedProjected = survivingProjected.filter((d) => d.date <= yearEndStr);
  const futureAnnouncedRestOfYear = [...futureAnnouncedByInstrument.values()]
    .flat()
    .filter((d) => d.exDate > todayStr && d.exDate <= yearEndStr);
  const allRestOfYearDividends = [
    ...blendedProjected.map((d) => ({ amount: d.amount, currency: d.currency })),
    ...futureAnnouncedRestOfYear.map((d) => ({ amount: d.amount, currency: d.currency })),
  ];

  const blendedNextYear = survivingProjected.filter((d) => d.date > yearEndStr);
  const futureAnnouncedNextYear = [...futureAnnouncedByInstrument.values()]
    .flat()
    .filter((d) => d.exDate > yearEndStr && d.exDate <= nextYearEndStr);
  const allNextYearDividends = [
    ...blendedNextYear.map((d) => ({ amount: d.amount, currency: d.currency })),
    ...futureAnnouncedNextYear.map((d) => ({ amount: d.amount, currency: d.currency })),
  ];

  // Income that is not an instrument's payment: account interest, a broker bonus, and the
  // standalone tax debit (Vorabpauschale) that reduces income. It belongs in the TOTALS, so this
  // page agrees with the summary's income, and (as a trailing-twelve-month carry-forward, interest only) in the forecasts, but not in the per-instrument bars or yields.
  const otherEvents = otherTxns
    .map((t) => ({
      type: t.type,
      amount: incomeFlow(t).toString(),
      // A tax debit's amount IS tax (its own fee is not); a payment's is its withholding.
      tax: t.type === "tax" ? t.price : (t.tax ?? "0"),
      currency: t.currency,
      executedAt: t.executedAt,
      instrumentId: t.instrumentId,
    }))
    .filter((e) => Number(e.amount) !== 0);

  const stats = aggregateIncome({
    events: enriched,
    otherEvents,
    displayCurrency: display,
    fx,
    now,
    forecastCoupons: upcomingCoupons12mo,
    restOfYearCoupons,
    projectedDividends: allRestOfYearDividends,
    projectedDividendsNextYear: allNextYearDividends,
    heldQty: heldQtyMap,
    qtyAt,
  });

  const threeYearsAgo = new Date(now);
  threeYearsAgo.setUTCFullYear(threeYearsAgo.getUTCFullYear() - 3);
  const events = enriched
    .filter((e) => e.executedAt >= threeYearsAgo)
    .map((e) => {
      let perShare: string | undefined;
      let quantity: string | undefined;
      if (e.type === "dividend" && e.instrumentId) {
        const q = qtyAt(e.instrumentId, e.executedAt);
        const qNum = Number(q);
        if (qNum > 0) {
          perShare = String(Number(e.price) / qNum);
          quantity = q;
        }
      }
      return {
        transactionId: e.transactionId,
        portfolioId: e.portfolioId,
        instrumentId: e.instrumentId,
        symbol: e.symbol,
        name: e.name,
        displayName: e.displayName ?? null,
        type: e.type,
        date: e.date,
        amount: e.price,
        // Native currency; omitted when the row stored no tax (or zero).
        tax: new Decimal(e.tax).isZero() ? undefined : e.tax,
        currency: e.currency,
        perShare,
        quantity,
      };
    });

  const upcomingAnnounced: {
    instrumentId: string;
    symbol: string;
    name: string | null;
    displayName: string | null;
    date: string;
    amount: string;
    currency: string;
    kind: "dividend";
    status: "announced" | "paid";
    perShare: string;
    quantity: string;
  }[] = [];
  for (const [instrumentId, entries] of futureAnnouncedByInstrument) {
    const im = meta.get(instrumentId);
    for (const entry of entries) {
      if (entry.exDate <= todayStr || entry.exDate > nextYearEndStr) continue;
      upcomingAnnounced.push({
        instrumentId,
        symbol: im?.symbol ?? "",
        name: im?.name ?? null,
        displayName: im?.displayName ?? null,
        date: entry.exDate,
        amount: entry.amount,
        currency: entry.currency,
        kind: "dividend",
        status: entry.status,
        perShare: entry.perShare,
        quantity: entry.quantity,
      });
    }
  }

  // Every `upcoming` row needs the same displayName/market/assetClass triple from
  // instrument metadata (see `UpcomingPayment.displayName`/`.market`/`.assetClass`)
  // — one lookup shared by all four sources below instead of repeating
  // `meta.get(...) ?? null` per branch. `displayName` matters here as much as
  // market/assetClass: `ProjectedCoupon`/`ProjectedDividend` only carry `name`, so
  // without this every coupon/projected-dividend row would show the raw,
  // uncleaned instrument name instead of the display-cleaned one.
  const instrumentDisplayMeta = (instrumentId: string | null | undefined) => {
    const im = instrumentId ? meta.get(instrumentId) : undefined;
    return {
      displayName: im?.displayName ?? null,
      market: im?.market ?? null,
      assetClass: im?.assetClass ?? null,
      portfolioIds: instrumentId ? (portfoliosByInstrument.get(instrumentId) ?? []) : [],
    };
  };

  const upcoming = [
    ...upcomingCoupons12mo.map((c) => ({
      instrumentId: c.instrumentId,
      symbol: c.symbol,
      name: c.name,
      date: c.date,
      amount: c.amount,
      currency: c.currency,
      kind: "coupon" as const,
      status: "scheduled" as const,
      growthApplied: undefined as number | undefined,
      assumesContributions: undefined as boolean | undefined,
      perShare: undefined as string | undefined,
      quantity: undefined as string | undefined,
      ...instrumentDisplayMeta(c.instrumentId),
    })),
    ...blendedProjected.map((d) => ({
      instrumentId: d.instrumentId,
      symbol: d.symbol ?? "",
      name: d.name,
      date: d.date,
      amount: d.amount,
      currency: d.currency,
      kind: "dividend" as const,
      status: "projected" as const,
      growthApplied: undefined as number | undefined,
      assumesContributions: d.assumesContributions,
      perShare: d.perShare,
      quantity: d.quantity,
      ...instrumentDisplayMeta(d.instrumentId),
    })),
    ...blendedNextYear.map((d) => ({
      instrumentId: d.instrumentId,
      symbol: d.symbol ?? "",
      name: d.name,
      date: d.date,
      amount: d.amount,
      currency: d.currency,
      kind: "dividend" as const,
      status: (d.source === "grown" ? "grown" : "projected") as "projected" | "grown",
      growthApplied: d.growthApplied,
      assumesContributions: d.assumesContributions,
      perShare: d.perShare,
      quantity: d.quantity,
      ...instrumentDisplayMeta(d.instrumentId),
    })),
    ...upcomingAnnounced.map((d) => ({
      ...d,
      growthApplied: undefined as number | undefined,
      assumesContributions: undefined as boolean | undefined,
      ...instrumentDisplayMeta(d.instrumentId),
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const threeYearsAgoStr = toMonthKey(threeYearsAgo);
  const monthly = stats.monthly.filter((m) => m.month >= threeYearsAgoStr);

  return { displayCurrency: display, ...stats, monthly, yields, upcoming, events, interest };
}

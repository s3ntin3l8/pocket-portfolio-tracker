import { and, eq } from "drizzle-orm";
import { Decimal } from "decimal.js";
import { lastPrices, prices, fxRates, corporateActions } from "@portfolio/db";
import type { SeedContext } from "./context.js";
import { LONG_SYMBOL_FUND, demoPriceSeries, isoDate, pseudoRandom } from "./helpers.js";
import { US_BASKET } from "./instruments.js";
import { GOLD_PLAN_PRICE } from "./pegadaian.js";

export async function seedMarketData(ctx: SeedContext): Promise<void> {
  const { db, now, daysAgo, basket, goldPlanInsts } = ctx;
  const {
    bbca,
    bbri,
    byon,
    goto_,
    tlkm,
    ori020,
    ori023,
    gsrt,
    sbr015t2,
    vwce,
    iwda,
    vfv,
    aapl,
    msft,
    xau,
    rdSaham,
    longFund,
  } = ctx.instruments;

  // --- Last prices (drives live valuation without hitting a market-data provider —
  // see MARKET_DATA_TTL_MS in the orchestrator env) + previous close for day-change. ---

  const asOf = now;

  // --- Corporate actions (stock splits, mergers, etc.) ---
  // The engine applies splits via this table — `ev.ca.ratio` in holdings.ts,
  // lots.ts, and trade-log/compute.ts — not via transaction rows. A `split`
  // transaction is a no-op (QTY_AFFECTING_TYPES in holdings.ts excludes it).
  // Without this row, AAPL would be 5 + 10 − 15 = 0 shares (position closed,
  // no partial position left for the report/trade-log screens to show).
  await db.insert(corporateActions).values({
    instrumentId: aapl.id,
    type: "split",
    ratio: "4",
    exDate: isoDate(daysAgo(1950)),
    terms: "4-for-1 stock split",
  });
  const lastPriceRows: (typeof lastPrices.$inferInsert)[] = [
    { instrumentId: bbca.id, price: "10150", previousClose: "10025", currency: "IDR", asOf },
    { instrumentId: bbri.id, price: "4850", previousClose: "4780", currency: "IDR", asOf },
    { instrumentId: byon.id, price: "1280", previousClose: "1250", currency: "IDR", asOf },
    { instrumentId: goto_.id, price: "210", previousClose: "205", currency: "IDR", asOf },
    { instrumentId: tlkm.id, price: "3980", previousClose: "4010", currency: "IDR", asOf },
    { instrumentId: ori020.id, price: "1000000", previousClose: "1000000", currency: "IDR", asOf },
    { instrumentId: ori023.id, price: "1005000", previousClose: "1004200", currency: "IDR", asOf },
    { instrumentId: gsrt.id, price: "1000000", previousClose: "1000000", currency: "IDR", asOf },
    {
      instrumentId: sbr015t2.id,
      price: "1000000",
      previousClose: "1000000",
      currency: "IDR",
      asOf,
    },
    { instrumentId: vwce.id, price: "118.40", previousClose: "117.10", currency: "EUR", asOf },
    { instrumentId: iwda.id, price: "89.75", previousClose: "89.20", currency: "EUR", asOf },
    { instrumentId: vfv.id, price: "142.50", previousClose: "141.20", currency: "CAD", asOf },
    { instrumentId: aapl.id, price: "228.90", previousClose: "231.50", currency: "USD", asOf },
    { instrumentId: msft.id, price: "412.30", previousClose: "408.60", currency: "USD", asOf },
    { instrumentId: xau.id, price: "1520000", previousClose: "1510000", currency: "IDR", asOf },
    { instrumentId: rdSaham.id, price: "1850", previousClose: "1842", currency: "IDR", asOf },
    { instrumentId: longFund.id, price: "1500", previousClose: "1500", currency: "IDR", asOf },
    ...basket.map((inst) => {
      const [, , price, previousClose] = US_BASKET.find(([symbol]) => symbol === inst.symbol)!;
      return { instrumentId: inst.id, price, previousClose, currency: "USD", asOf };
    }),
  ];
  await db.insert(lastPrices).values(lastPriceRows);

  // --- Daily closes (`prices`) for YTD change and sparklines (#1343) ---
  // Runs from 5 days before 1 January of the demo year through yesterday, ending verbatim
  // on each instrument's `lastPrices.previousClose`. `SHOP` starts on 2 January instead, so
  // "This year" also keeps a priced position with no pre-year close (hatched unmeasured).
  // `PRIVBOND` has neither `lastPrices` nor `prices` rows (valued at cost on every basis).
  const demoYear = now.getUTCFullYear();
  const seriesStart = `${demoYear - 1}-12-27`;
  const shopStart = `${demoYear}-01-02`;
  const seriesEnd = isoDate(daysAgo(1));
  const instMeta = new Map<string, { symbol: string; assetClass: string }>(
    [
      bbca,
      bbri,
      byon,
      goto_,
      tlkm,
      ori020,
      ori023,
      gsrt,
      sbr015t2,
      vwce,
      iwda,
      vfv,
      aapl,
      msft,
      xau,
      rdSaham,
      longFund,
      ...basket,
      ...goldPlanInsts,
    ].map((i) => [i.id, { symbol: i.symbol, assetClass: i.assetClass }]),
  );
  const priceSeriesInputs = [
    ...lastPriceRows,
    ...goldPlanInsts.map((i) => ({
      instrumentId: i.id,
      price: GOLD_PLAN_PRICE.price,
      previousClose: GOLD_PLAN_PRICE.previousClose,
      currency: i.currency,
      asOf,
    })),
  ];
  const priceRows: (typeof prices.$inferInsert)[] = [];
  for (const [idx, lp] of priceSeriesInputs.entries()) {
    const meta = instMeta.get(lp.instrumentId);
    if (!meta || !lp.previousClose) continue;
    // Leave SHOP without a pre-year close so "This year" renders an unmeasured priced cell.
    // On the first days of January (when `seriesEnd <= shopStart`), fall back to `seriesStart`
    // so SHOP still has at least 2 closes for a sparkline; PRIVBOND stays unmeasured (at cost).
    const start = meta.symbol === "SHOP" && seriesEnd > shopStart ? shopStart : seriesStart;
    if (start > seriesEnd) continue;
    const isFlat =
      meta.symbol === "ORI020" ||
      meta.symbol === "GSRT" ||
      meta.symbol === "SBR015T2" ||
      meta.symbol === LONG_SYMBOL_FUND;
    let ytdTarget = 0;
    let noise = 0;
    if (!isFlat) {
      if (meta.symbol === "ORI023") {
        ytdTarget = 0.008;
        noise = 0.001;
      } else if (meta.assetClass === "gold") {
        ytdTarget = 0.19;
        noise = 0.012;
      } else {
        const r = pseudoRandom(idx * 19 + meta.symbol.charCodeAt(0) * 7 + meta.symbol.length * 13);
        ytdTarget = idx % 3 === 1 ? -(0.03 + r * 0.19) : 0.04 + r * 0.34;
        noise = 0.018;
      }
    }
    const series = demoPriceSeries({
      start,
      end: seriesEnd,
      previousClose: lp.previousClose,
      ytdTarget,
      noise,
      seed: idx * 1000 + meta.symbol.charCodeAt(0) * 17,
    });
    for (const pt of series) {
      priceRows.push({
        instrumentId: lp.instrumentId,
        date: pt.date,
        close: pt.close,
        currency: lp.currency,
      });
    }
  }
  for (let i = 0; i < priceRows.length; i += 1000) {
    await db.insert(prices).values(priceRows.slice(i, i + 1000));
  }

  // --- FX rates — daily history 2020-today for every currency pair the
  // seeded holdings actually need. See fx.ts: rows are (base=from, quote=to,
  // date), read for `quote = displayCurrency`. IDR is the default aggregate
  // display currency; EUR/USD/CAD are the foreign currencies any holding has. EUR is
  // seeded as a display currency too (IDR→EUR, plus the USD/CAD→EUR legs): the DE tax
  // screenshots render in euros, and with FX_PROVIDER=none nothing else fills the pair.

  // Scope cleanup to only the pairs this seed owns — the table is global
  // reference data shared with other users/devs on a shared dev DB, so
  // `delete(fxRates)` would nuke everyone else's cache.
  const seededPairs = [
    { base: "EUR", quote: "IDR" },
    { base: "IDR", quote: "EUR" },
    { base: "USD", quote: "IDR" },
    { base: "USD", quote: "EUR" },
    { base: "CAD", quote: "IDR" },
    { base: "CAD", quote: "EUR" },
  ];
  for (const { base, quote } of seededPairs) {
    await db.delete(fxRates).where(and(eq(fxRates.base, base), eq(fxRates.quote, quote)));
  }

  // Quarterly anchors for the three IDR legs only; every other rate is derived, so all
  // conversion paths agree (USD→EUR × EUR→IDR == USD→IDR, same for CAD).
  const fxStartDate = new Date(Date.UTC(2020, 0, 1));
  const quartersSinceStart = (now.getUTCFullYear() - 2020) * 4 + Math.floor(now.getUTCMonth() / 3);
  const anchors: { date: Date; eurIdr: number; usdIdr: number; cadIdr: number }[] = [];
  for (let q = 0; q <= quartersSinceStart; q++) {
    const date = new Date(fxStartDate);
    date.setUTCMonth(date.getUTCMonth() + q * 3);
    if (date > now) break;
    const t = q / quartersSinceStart; // 0 at 2020-01, 1 at now
    anchors.push({
      date,
      // EUR/IDR: 15200 → 17450 (gradual rise)
      eurIdr: 15200 + t * 2250 + pseudoRandom(q * 13) * 300,
      // USD/IDR: 13600 → 16100
      usdIdr: 13600 + t * 2500 + pseudoRandom(q * 17) * 250,
      // CAD/IDR: 10500 → 11900
      cadIdr: 10500 + t * 1400 + pseudoRandom(q * 29) * 200,
    });
  }

  // End the series on today at the trend's end value, so the last partial quarter keeps moving
  // instead of holding flat from the latest quarter start.
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (anchors[anchors.length - 1]!.date < todayStart) {
    anchors.push({
      date: todayStart,
      eurIdr: 15200 + 2250 + pseudoRandom(13) * 300,
      usdIdr: 13600 + 2500 + pseudoRandom(17) * 250,
      cadIdr: 10500 + 1400 + pseudoRandom(29) * 200,
    });
  }

  // One row per calendar day, linearly interpolated between anchors (today's row is the
  // final anchor). A date more than FX_MAX_CARRY_FORWARD_DAYS
  // from a row would make getFxRatesForDates fetch live rates and splice them over the seeded
  // walk — a step in the aggregate history — so the table must have no such gaps.
  const DAY_MS = 86_400_000;
  const fxRows: (typeof fxRates.$inferInsert)[] = [];
  let seg = 0;
  for (let ms = fxStartDate.getTime(); ms <= now.getTime(); ms += DAY_MS) {
    while (seg < anchors.length - 1 && anchors[seg + 1]!.date.getTime() <= ms) seg++;
    const lo = anchors[seg]!;
    const hi = anchors[seg + 1];
    const f = hi ? (ms - lo.date.getTime()) / (hi.date.getTime() - lo.date.getTime()) : 0;
    const at = (a: number, b: number | undefined) => (b === undefined ? a : a + (b - a) * f);
    const eurIdr = new Decimal(at(lo.eurIdr, hi?.eurIdr).toFixed(0));
    const usdIdr = new Decimal(at(lo.usdIdr, hi?.usdIdr).toFixed(0));
    const cadIdr = new Decimal(at(lo.cadIdr, hi?.cadIdr).toFixed(0));
    const dateStr = isoDate(new Date(ms));
    // Significant digits, not decimal places: IDR→EUR (~0.00006) would keep only ~6 at 10 dp.
    const row = (base: string, quote: string, rate: Decimal) => ({
      base,
      quote,
      rate: rate.toSignificantDigits(20).toFixed(),
      date: dateStr,
    });
    fxRows.push(
      row("EUR", "IDR", eurIdr),
      // The inverse (to 20 significant digits), so IDR→EUR→IDR round-trips.
      row("IDR", "EUR", new Decimal(1).div(eurIdr)),
      row("USD", "IDR", usdIdr),
      row("USD", "EUR", usdIdr.div(eurIdr)),
      row("CAD", "IDR", cadIdr),
      row("CAD", "EUR", cadIdr.div(eurIdr)),
    );
  }
  for (let i = 0; i < fxRows.length; i += 1000) {
    await db.insert(fxRates).values(fxRows.slice(i, i + 1000));
  }
}

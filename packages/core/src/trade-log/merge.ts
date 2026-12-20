import type { Decimal } from "decimal.js";
import { ZERO } from "../decimal.js";
import type {
  InstrumentYearTax,
  PortfolioRealized,
  TradeLog,
  TradeMethod,
  YearTax,
  YearAmount,
} from "./types.js";
import { finalizeLog } from "./finalize.js";

/**
 * Merge per-portfolio trade logs into one aggregate (for the cross-portfolio view).
 * Trades are concatenated (a position in two portfolios is two trades); by-year tax
 * buckets are summed; totals and win rate are recomputed. All logs must already be in
 * the same display currency and computed under the same method.
 */
export function mergeTradeLogs(
  logs: TradeLog[],
  displayCurrency: string,
  method: TradeMethod,
): TradeLog {
  const trades = logs.flatMap((l) => l.trades);
  const divMap = new Map<number, { amount: Decimal; tax: Decimal }>();
  const bonusMap = new Map<number, Decimal>();
  const instrMap = new Map<string, { year: number; id: string; amount: Decimal; tax: Decimal }>();
  const portfolioMap = new Map<string, { amount: Decimal; closed: number; excluded: number }>();
  for (const l of logs) {
    if (l.realizedByPortfolio?.length) {
      for (const p of l.realizedByPortfolio) {
        const cur = portfolioMap.get(p.portfolioId) ?? { amount: ZERO, closed: 0, excluded: 0 };
        cur.amount = cur.amount.add(p.amount);
        cur.closed += p.closed;
        cur.excluded += p.excluded;
        portfolioMap.set(p.portfolioId, cur);
      }
    } else {
      for (const t of l.trades) {
        if (!t.portfolioId) continue;
        const cur = portfolioMap.get(t.portfolioId) ?? { amount: ZERO, closed: 0, excluded: 0 };
        cur.amount = cur.amount.add(t.realizedPnL);
        if (t.status === "closed") cur.closed += 1;
        portfolioMap.set(t.portfolioId, cur);
      }
    }
    for (const d of l.incomeByInstrumentYear ?? []) {
      const key = `${d.instrumentId}:${d.year}`;
      const e = instrMap.get(key) ?? { year: d.year, id: d.instrumentId, amount: ZERO, tax: ZERO };
      e.amount = e.amount.add(d.amount);
      e.tax = e.tax.add(d.tax);
      instrMap.set(key, e);
    }
    for (const d of l.dividendsByYear) {
      const e = divMap.get(d.year) ?? { amount: ZERO, tax: ZERO };
      e.amount = e.amount.add(d.amount);
      e.tax = e.tax.add(d.tax);
      divMap.set(d.year, e);
    }
    for (const b of l.bonusesByYear) {
      bonusMap.set(b.year, (bonusMap.get(b.year) ?? ZERO).add(b.amount));
    }
  }
  const dividendsByYear: YearTax[] = [...divMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, { amount, tax }]) => ({
      year,
      amount: amount.toString(),
      tax: tax.toString(),
    }));
  const incomeByInstrumentYear: InstrumentYearTax[] = [...instrMap.values()]
    .sort((a, b) => a.year - b.year || a.id.localeCompare(b.id))
    .map((e) => ({
      instrumentId: e.id,
      year: e.year,
      amount: e.amount.toString(),
      tax: e.tax.toString(),
    }));
  const bonusesByYear: YearAmount[] = [...bonusMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, amount]) => ({ year, amount: amount.toString() }));
  const realizedByPortfolio: PortfolioRealized[] = [...portfolioMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([portfolioId, { amount, closed, excluded }]) => ({
      portfolioId,
      amount: amount.toString(),
      closed,
      excluded,
    }));
  const log = finalizeLog(
    trades,
    dividendsByYear,
    bonusesByYear,
    method,
    displayCurrency,
    incomeByInstrumentYear,
    realizedByPortfolio,
  );
  log.excludedForFx = logs.flatMap((l) => l.excludedForFx ?? []);
  return log;
}

import type { SeedContext } from "./context.js";

/** The received types the Income report's timeline renders (`buildIncomeStats`' `events`). */
const TIMELINE_TYPES = new Set(["dividend", "coupon"]);

/**
 * The Income report's timeline opens on the current year, but the newest payments above are dated
 * weeks to months back, so early in a year all of them fall in the previous one. Adds one coupon of
 * the held SBR015T2 bond, dated today, only then: any other day (`DEMO_NOW` included) the dataset
 * is unchanged.
 */
export function ensureIncomeThisYear(
  ctx: Pick<SeedContext, "now" | "daysAgo" | "portfolios" | "instruments" | "txRows">,
): void {
  const year = ctx.now.getUTCFullYear();
  const received = ctx.txRows.some(
    (r) => TIMELINE_TYPES.has(r.type) && r.executedAt!.getUTCFullYear() === year,
  );
  if (received) return;
  ctx.txRows.push({
    portfolioId: ctx.portfolios.idPortfolio.id,
    instrumentId: ctx.instruments.sbr015t2.id,
    type: "coupon",
    quantity: "0",
    price: "562500",
    currency: "IDR",
    executedAt: ctx.daysAgo(0, 0),
  });
}

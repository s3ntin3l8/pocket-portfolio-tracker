import type { SeedContext } from "./context.js";

const INCOME_TYPES = new Set(["dividend", "coupon", "interest"]);

/**
 * The Income report's timeline opens on the current year, but the newest payments above are dated
 * a month or more back, so early in a year all of them fall in the previous one. Adds one interest
 * payment, dated today, only then: any other day (`DEMO_NOW` included) the dataset is unchanged.
 */
export function ensureIncomeThisYear(
  ctx: Pick<SeedContext, "now" | "daysAgo" | "portfolios" | "txRows">,
): void {
  const year = ctx.now.getUTCFullYear();
  const received = ctx.txRows.some(
    (r) => INCOME_TYPES.has(r.type) && r.executedAt!.getUTCFullYear() === year,
  );
  if (received) return;
  ctx.txRows.push({
    portfolioId: ctx.portfolios.cashPortfolio.id,
    instrumentId: null,
    type: "interest",
    quantity: "0",
    price: "4.50",
    currency: "EUR",
    executedAt: ctx.daysAgo(0, 0),
  });
}

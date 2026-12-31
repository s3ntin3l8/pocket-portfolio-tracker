import { Decimal } from "decimal.js";
import { cashFlow } from "@portfolio/core";
import type { SeedContext } from "./context.js";
import { US_BASKET } from "./instruments.js";

export async function seedDkbAndOthers(ctx: SeedContext): Promise<void> {
  const { now, txRows, daysAgo, monthsAgoDate, basket } = ctx;
  const { idPortfolio, mfPortfolio, cashPortfolio, ibkrPortfolio, kidPortfolio } = ctx.portfolios;
  const { vwce, iwda } = ctx.instruments;

  // =========================================================================
  // DKB Tagesgeld (EUR, cash-inside boundary) — deposits, withdrawals,
  // quarterly interest, bonus cash, and an adjustment correction.
  // =========================================================================
  txRows.push(
    // 2020: Initial deposit
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: "3000",
      currency: "EUR",
      executedAt: daysAgo(2100),
    },
    // 2021: Deposit
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: "2000",
      currency: "EUR",
      executedAt: daysAgo(1800),
    },
    // 2021: Interest (quarterly)
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "3.75",
      currency: "EUR",
      executedAt: daysAgo(1750),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "3.75",
      currency: "EUR",
      executedAt: daysAgo(1660),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "4.50",
      currency: "EUR",
      executedAt: daysAgo(1570),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "4.50",
      currency: "EUR",
      executedAt: daysAgo(1480),
    },
    // 2022: Deposit
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: "1500",
      currency: "EUR",
      executedAt: daysAgo(1500),
    },
    // 2022: Withdrawal
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "withdrawal",
      quantity: "0",
      price: "1000",
      currency: "EUR",
      executedAt: daysAgo(1350),
    },
    // 2022: Interest (rising rates)
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "8.25",
      currency: "EUR",
      executedAt: daysAgo(1300),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "12.50",
      currency: "EUR",
      executedAt: daysAgo(1200),
    },
    // 2023: Deposit
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: "2000",
      currency: "EUR",
      executedAt: daysAgo(1100),
    },
    // 2023: Broker sign-up bonus
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "bonus_cash",
      quantity: "0",
      price: "50",
      currency: "EUR",
      executedAt: daysAgo(1080),
    },
    // 2023: Interest
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "22.50",
      currency: "EUR",
      executedAt: daysAgo(1000),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "28.75",
      currency: "EUR",
      executedAt: daysAgo(900),
    },
    // 2024: Deposit
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: "1200",
      currency: "EUR",
      executedAt: daysAgo(800),
    },
    // 2024: Withdrawal
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "withdrawal",
      quantity: "0",
      price: "800",
      currency: "EUR",
      executedAt: daysAgo(600),
    },
    // 2024: Cash adjustment (correction)
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "adjustment",
      quantity: "0",
      price: "35.50",
      currency: "EUR",
      executedAt: daysAgo(550),
    },
    // 2024: Interest
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "32.00",
      currency: "EUR",
      executedAt: daysAgo(700),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "34.50",
      currency: "EUR",
      executedAt: daysAgo(450),
    },
    // 2025: Interest
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "36.20",
      currency: "EUR",
      executedAt: daysAgo(350),
    },
    {
      portfolioId: cashPortfolio.id,
      instrumentId: null,
      type: "interest",
      quantity: "0",
      price: "38.10",
      currency: "EUR",
      executedAt: daysAgo(150),
    },
  );

  // =========================================================================
  // RDN cash interest (Indonesian bank interest: 20% final, exempt while the balance is at
  // most Rp7.5M — docs/tax.md). Stockbit's RDN gets one funding deposit that keeps it
  // Rp25M above everything its trades ever drew, so its interest is taxed; the child's
  // Bibit account only holds the Rp100,000 left over from each monthly top-up (above), so
  // its interest is exempt. Quarterly, in the last year.
  // =========================================================================
  {
    // Lowest running cash of Stockbit's trades, in the same ledger the app derives.
    let running = new Decimal(0);
    let lowest = new Decimal(0);
    const stockbitRows = txRows
      .filter((r) => r.portfolioId === idPortfolio.id)
      .sort((a, b) => a.executedAt!.getTime() - b.executedAt!.getTime());
    for (const r of stockbitRows) {
      running = running.add(
        cashFlow({
          instrumentId: r.instrumentId ?? null,
          type: r.type,
          quantity: r.quantity ?? "0",
          price: r.price ?? "0",
          fees: r.fees ?? "0",
          currency: r.currency,
          executedAt: r.executedAt!,
          kind: r.kind ?? null,
          tax: r.tax ?? null,
        }),
      );
      if (running.lt(lowest)) lowest = running;
    }
    const funding = lowest.neg().div(1_000_000).ceil().mul(1_000_000).add(25_000_000);
    const firstTrade = stockbitRows[0]!.executedAt!;
    txRows.push({
      portfolioId: idPortfolio.id,
      instrumentId: null,
      type: "deposit",
      quantity: "0",
      price: funding.toFixed(2),
      fees: "0",
      currency: "IDR",
      executedAt: new Date(firstTrade.getTime() - 86_400_000),
    });
    const interest = (portfolioId: string, price: string, days: number) => ({
      portfolioId,
      instrumentId: null,
      type: "interest" as const,
      quantity: "0",
      price,
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(days),
    });
    for (const [days, stockbit, bibit] of [
      [270, "61500", "6200"],
      [180, "62800", "6900"],
      [90, "64100", "7600"],
    ] as const) {
      txRows.push(interest(idPortfolio.id, stockbit, days), interest(mfPortfolio.id, bibit, days));
    }
  }

  // =========================================================================
  // Interactive Brokers (EUR, Germany) — the US basket above, one buy each. (VWCE, held by Trade
  // Republic and the Kinderdepot below, is the same instrument in two depots: two map cells.)
  // =========================================================================
  for (const inst of basket) {
    const [, , , , buy, quantity, days] = US_BASKET.find(([symbol]) => symbol === inst.symbol)!;
    txRows.push({
      portfolioId: ibkrPortfolio.id,
      instrumentId: inst.id,
      type: "buy",
      quantity,
      price: buy,
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(days),
    });
  }

  // =========================================================================
  // Trade Republic Kinderdepot (EUR, child, Germany) — a VWCE savings plan (up to 4 monthly
  // executions in the current year; in January its single execution sits in the prior December),
  // plus one IWDA buy in its most recent month.
  // =========================================================================
  // One monthly execution per completed month of the current calendar year (up to 4), or 1
  // month back in January so `demoSnapshotWalk` always has a multi-day grid while keeping a
  // steady 1-month cadence and active status on every day of the year.
  const kidPrices = ["105.20", "108.90", "112.40", "116.00"] as const;
  const kidCount = Math.max(1, Math.min(now.getUTCMonth(), kidPrices.length));
  const kidOffsets = Array.from({ length: kidCount }, (_, idx) => kidCount - idx);
  const kidPricesSlice = kidPrices.slice(kidPrices.length - kidOffsets.length);
  for (const [i, monthsBack] of kidOffsets.entries()) {
    txRows.push({
      portfolioId: kidPortfolio.id,
      instrumentId: vwce.id,
      type: "savings_plan",
      quantity: "3",
      price: kidPricesSlice[i]!,
      fees: "0",
      currency: "EUR",
      executedAt: monthsAgoDate(monthsBack),
    });
  }
  // Two depots and three positions in all, so the child's Holdings scope renders the nested
  // depots panel (#1374). Priced at today's quote, so the extra position has no gain, and dated
  // inside the savings plan's own month so the history starts where it did.
  txRows.push({
    portfolioId: kidPortfolio.id,
    instrumentId: iwda.id,
    type: "buy",
    quantity: "4",
    price: "89.75",
    fees: "0",
    currency: "EUR",
    executedAt: monthsAgoDate(1, 11),
  });
}

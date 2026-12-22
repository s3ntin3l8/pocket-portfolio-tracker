import { Decimal } from "decimal.js";
import type { SeedContext } from "./context.js";
import { dec, pseudoRandom } from "./helpers.js";

export async function seedBibit(ctx: SeedContext): Promise<void> {
  const { txRows, daysAgo, monthsAgoDate } = ctx;
  const { mfPortfolio } = ctx.portfolios;
  const { rdSaham, longFund } = ctx.instruments;

  // =========================================================================
  // Bibit Reksa Dana (IDR, child holder) — 36-month Sparplan + dividends.
  // =========================================================================
  for (let i = 0; i < 36; i++) {
    const monthsAgo = 36 - i;
    const quantity = dec(300 + pseudoRandom(i * 3) * 300, 2);
    const price = dec(1350 + pseudoRandom(i * 11) * 200, 2);
    txRows.push(
      // The monthly top-up of the Bibit cash account: the plan's amount plus Rp100,000 that
      // stays behind, so the account holds a small balance (under Rp4M with its distributions) — its
      // interest (below) is exempt under the Rp7.5M rule.
      {
        portfolioId: mfPortfolio.id,
        instrumentId: null,
        type: "deposit",
        quantity: "0",
        price: new Decimal(quantity).mul(price).add(100_000).toFixed(2),
        fees: "0",
        currency: "IDR",
        executedAt: monthsAgoDate(monthsAgo, 9),
      },
      {
        portfolioId: mfPortfolio.id,
        instrumentId: rdSaham.id,
        type: "savings_plan",
        quantity,
        price,
        fees: "0",
        currency: "IDR",
        executedAt: monthsAgoDate(monthsAgo),
        savingsPlanId: "rdsaham-sparplan",
      },
    );
  }
  // The long-named money market fund (see its instrument above): bought and redeemed the
  // same day at one price, so it adds two Activity rows and no holding, value or gain.
  for (const [type, hour] of [
    ["buy", 9],
    ["sell", 11],
  ] as const) {
    txRows.push({
      portfolioId: mfPortfolio.id,
      instrumentId: longFund.id,
      type,
      quantity: "100",
      price: "1500",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(40, hour),
    });
  }
  // Reksa dana dividends (annual distributions)
  txRows.push(
    {
      portfolioId: mfPortfolio.id,
      instrumentId: rdSaham.id,
      type: "dividend",
      quantity: "0",
      price: "85000",
      currency: "IDR",
      executedAt: daysAgo(1050),
    },
    {
      portfolioId: mfPortfolio.id,
      instrumentId: rdSaham.id,
      type: "dividend",
      quantity: "0",
      price: "110000",
      currency: "IDR",
      executedAt: daysAgo(700),
    },
    {
      portfolioId: mfPortfolio.id,
      instrumentId: rdSaham.id,
      type: "dividend",
      quantity: "0",
      price: "125000",
      currency: "IDR",
      executedAt: daysAgo(350),
    },
    // Broker promo bonus
    {
      portfolioId: mfPortfolio.id,
      instrumentId: rdSaham.id,
      type: "bonus_cash",
      quantity: "0",
      price: "25000",
      currency: "IDR",
      executedAt: daysAgo(1200),
    },
  );
}

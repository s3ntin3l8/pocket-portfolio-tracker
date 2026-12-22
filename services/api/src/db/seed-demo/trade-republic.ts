import type { SeedContext } from "./context.js";
import { SEED_EMAIL } from "./context.js";
import { dec, demoId, pseudoRandom } from "./helpers.js";

export async function seedTradeRepublic(ctx: SeedContext): Promise<void> {
  const { txRows, daysAgo, monthsAgoDate } = ctx;
  const { trPortfolio } = ctx.portfolios;
  const { privBond, vwce, iwda, vfv, aapl, msft } = ctx.instruments;

  // =========================================================================
  // Trade Republic (EUR) — VWCE Sparplan + manual ETF/US-equity buys.
  // =========================================================================

  // --- Unpriced bond (valued at cost) in Trade Republic ---
  // No faceValue, manualPrice, lastPrices or prices row: exercises the cost-basis fallback
  // and renders one hatched "at cost" cell on the holdings map.
  txRows.push({
    portfolioId: trPortfolio.id,
    instrumentId: privBond.id,
    type: "buy",
    quantity: "1",
    price: "1500.00",
    fees: "0",
    currency: "EUR",
    executedAt: daysAgo(400),
  });

  // --- VWCE (Vanguard FTSE All-World) — 48-month Sparplan (2021-2025) ---
  for (let i = 0; i < 48; i++) {
    const monthsAgo = 48 - i;
    txRows.push({
      portfolioId: trPortfolio.id,
      instrumentId: vwce.id,
      type: "savings_plan",
      quantity: dec(0.7 + pseudoRandom(i) * 0.5, 4),
      price: dec(85 + pseudoRandom(i * 7) * 30, 2),
      fees: "0",
      currency: "EUR",
      executedAt: monthsAgoDate(monthsAgo),
      savingsPlanId: "vwce-sparplan",
    });
  }
  // VWCE dividends — `shares` reflects position at the dividend date, not the
  // final ~45.6 total. (Strictly, VWCE is accumulating and wouldn't pay these in
  // reality; we keep the rows for screenshot coverage of the dividend UI.)
  txRows.push(
    {
      portfolioId: trPortfolio.id,
      instrumentId: vwce.id,
      type: "dividend",
      quantity: "0",
      price: "0.85",
      perShare: "0.85",
      shares: "1",
      currency: "EUR",
      executedAt: daysAgo(1400),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vwce.id,
      type: "dividend",
      quantity: "0",
      price: "12.88",
      perShare: "0.92",
      shares: "14",
      currency: "EUR",
      executedAt: daysAgo(1050),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vwce.id,
      type: "dividend",
      quantity: "0",
      price: "25.50",
      perShare: "1.02",
      shares: "25",
      currency: "EUR",
      executedAt: daysAgo(700),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vwce.id,
      type: "dividend",
      quantity: "0",
      price: "40.70",
      perShare: "1.30",
      shares: "37",
      currency: "EUR",
      executedAt: daysAgo(350),
      // German tax withheld, itemised on its source below (WITHHELD_SOURCES): the Tax page's
      // "Tax withheld by kind" drill-down (scene `tax-withheld`). `price` stays the net paid; gross 1.30 × 37 = 48.10.
      id: demoId(SEED_EMAIL, "transaction", "vwce-dividend-withheld"),
      tax: "7.40",
    },
  );

  // --- IWDA (iShares MSCI World) ---
  txRows.push(
    {
      portfolioId: trPortfolio.id,
      instrumentId: iwda.id,
      type: "buy",
      quantity: "12",
      price: "62.40",
      fees: "1.00",
      currency: "EUR",
      executedAt: daysAgo(1800),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: iwda.id,
      type: "buy",
      quantity: "8",
      price: "78.40",
      fees: "1.00",
      currency: "EUR",
      executedAt: daysAgo(1200),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: iwda.id,
      type: "dividend",
      quantity: "0",
      price: "6.00",
      perShare: "0.30",
      shares: "20",
      currency: "EUR",
      executedAt: daysAgo(1050),
    },
    // 2025: Vorabpauschale advance lump-sum fund tax (German-only, fires
    // annually on accumulating ETFs). `kind: "vorabpauschale"` is what the
    // trade-log uses to net it against future realized gains.
    {
      portfolioId: trPortfolio.id,
      instrumentId: iwda.id,
      type: "tax",
      kind: "vorabpauschale",
      quantity: "0",
      price: "0",
      vorabBase: "2.45",
      currency: "EUR",
      executedAt: daysAgo(580),
    },
  );

  // --- VFV (Vanguard S&P 500, CAD) ---
  txRows.push(
    {
      portfolioId: trPortfolio.id,
      instrumentId: vfv.id,
      type: "buy",
      quantity: "20",
      price: "115.30",
      fees: "1.50",
      currency: "CAD",
      executedAt: daysAgo(1100),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vfv.id,
      type: "fee",
      quantity: "0",
      price: "2.50",
      currency: "CAD",
      executedAt: daysAgo(1090),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vfv.id,
      type: "dividend",
      quantity: "0",
      price: "7.20",
      perShare: "0.36",
      shares: "20",
      currency: "CAD",
      executedAt: daysAgo(700),
    },
    {
      portfolioId: trPortfolio.id,
      instrumentId: vfv.id,
      type: "dividend",
      quantity: "0",
      price: "8.40",
      perShare: "0.49",
      shares: "20",
      currency: "CAD",
      executedAt: daysAgo(350),
      // Tax withheld with no breakdown (no source document): "not itemised" on the Tax page.
      tax: "1.40",
    },
  );

  // --- AAPL (Apple) — buy, 4:1 split, more buys, sell, dividends ---
  txRows.push(
    // 2020: Initial buy
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "buy",
      quantity: "5",
      price: "80.50",
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(2000),
    },
    // 2020: 4-for-1 stock split — applied via corporate_actions row below
    // (engine reads splits from the corporate_actions table, not transactions;
    // a `split` transaction row is a no-op and breaks the position's qty math).
    // Now holding 20 shares (5 × 4)
    // 2021: Dividend (0.22 × 20 = 4.40)
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "dividend",
      quantity: "0",
      price: "4.40",
      perShare: "0.22",
      shares: "20",
      currency: "USD",
      executedAt: daysAgo(1700),
    },
    // 2022: Buy more
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "buy",
      quantity: "10",
      price: "150.20",
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(1500),
    },
    // 2022: Dividend (0.22 × 30 = 6.60)
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "dividend",
      quantity: "0",
      price: "6.60",
      perShare: "0.22",
      shares: "30",
      currency: "USD",
      executedAt: daysAgo(1400),
    },
    // 2023: Dividend (0.24 × 30 = 7.20)
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "dividend",
      quantity: "0",
      price: "7.20",
      perShare: "0.24",
      shares: "30",
      currency: "USD",
      executedAt: daysAgo(1050),
    },
    // 2024: Dividend (0.25 × 30 = 7.50)
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "dividend",
      quantity: "0",
      price: "7.50",
      perShare: "0.25",
      shares: "30",
      currency: "USD",
      executedAt: daysAgo(700),
    },
    // 2025: Sell some
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "sell",
      quantity: "15",
      price: "221.30",
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(400),
    },
    // 2025: Dividend (on remaining 15)
    {
      portfolioId: trPortfolio.id,
      instrumentId: aapl.id,
      type: "dividend",
      quantity: "0",
      price: "4.20",
      perShare: "0.28",
      shares: "15",
      currency: "USD",
      executedAt: daysAgo(160),
    },
  );

  // --- MSFT (Microsoft) ---
  txRows.push(
    // 2021: Buy
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "buy",
      quantity: "5",
      price: "240.80",
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(1800),
    },
    // 2022: Dividend (0.62 × 5 = 3.10)
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "dividend",
      quantity: "0",
      price: "3.10",
      perShare: "0.62",
      shares: "5",
      currency: "USD",
      executedAt: daysAgo(1400),
    },
    // 2023: Buy more
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "buy",
      quantity: "8",
      price: "280.50",
      fees: "1.00",
      currency: "USD",
      executedAt: daysAgo(1100),
    },
    // 2023: Dividend
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "dividend",
      quantity: "0",
      price: "8.06",
      perShare: "0.62",
      shares: "13",
      currency: "USD",
      executedAt: daysAgo(1050),
    },
    // 2024: Dividend (position 13: 5 buy @1800 + 8 buy @1100, no sells)
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "dividend",
      quantity: "0",
      price: "9.75",
      perShare: "0.75",
      shares: "13",
      currency: "USD",
      executedAt: daysAgo(700),
    },
    // US dividend with US withholding (Quellensteuer) and the German tax on top, itemised on
    // its source below (WITHHELD_SOURCES): the Tax page's "Foreign tax by country" (US, by the
    // ISIN) and its drill-down (scene `tax-country`). Same day as the two taxed TR rows above,
    // so all three always fall in one tax year. Gross 0.83 × 13 = 10.79; `price` is the net.
    {
      id: demoId(SEED_EMAIL, "transaction", "msft-dividend-withheld"),
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "dividend",
      quantity: "0",
      price: "8.03",
      tax: "2.76",
      perShare: "0.83",
      shares: "13",
      currency: "USD",
      executedAt: daysAgo(350),
    },
    // 2025: Dividend
    {
      portfolioId: trPortfolio.id,
      instrumentId: msft.id,
      type: "dividend",
      quantity: "0",
      price: "10.40",
      perShare: "0.80",
      shares: "13",
      currency: "USD",
      executedAt: daysAgo(160),
    },
  );
}

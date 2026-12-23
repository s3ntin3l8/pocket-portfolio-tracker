import type { SeedContext } from "./context.js";

export async function seedStockbit(ctx: SeedContext): Promise<void> {
  const { txRows, daysAgo, monthsAgoDate, couponDateTime } = ctx;
  const { idPortfolio } = ctx.portfolios;
  const { bbca, bbri, byon, goto_, tlkm, ori020, ori023, gsrt, sbr015t2 } = ctx.instruments;

  // =========================================================================
  // Stockbit — IDX Equities (IDR)
  // =========================================================================

  // --- BBCA (Bank Central Asia) — long-term hold with dividend income ---
  txRows.push(
    // 2020: Initial position
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "buy",
      quantity: "500",
      price: "6200",
      fees: "6200",
      currency: "IDR",
      executedAt: daysAgo(2100),
    },
    // 2021: Add to position
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "buy",
      quantity: "300",
      price: "7800",
      fees: "4680",
      currency: "IDR",
      executedAt: daysAgo(1800),
    },
    // 2021: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "dividend",
      quantity: "0",
      price: "150000",
      perShare: "300",
      shares: "500",
      currency: "IDR",
      executedAt: daysAgo(1700),
    },
    // 2022: Add more
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "buy",
      quantity: "200",
      price: "8500",
      fees: "3400",
      currency: "IDR",
      executedAt: daysAgo(1500),
    },
    // 2022: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "dividend",
      quantity: "0",
      price: "240000",
      perShare: "300",
      shares: "800",
      currency: "IDR",
      executedAt: daysAgo(1400),
    },
    // 2023: Add
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "buy",
      quantity: "300",
      price: "9200",
      fees: "5520",
      currency: "IDR",
      executedAt: daysAgo(1100),
    },
    // 2023: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "dividend",
      quantity: "0",
      price: "300000",
      perShare: "300",
      shares: "1000",
      currency: "IDR",
      executedAt: daysAgo(1050),
    },
    // 2024: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "dividend",
      quantity: "0",
      price: "330000",
      perShare: "330",
      shares: "1000",
      currency: "IDR",
      executedAt: daysAgo(700),
    },
    // 2025: Partial sell
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "sell",
      quantity: "200",
      price: "10500",
      fees: "4200",
      currency: "IDR",
      executedAt: daysAgo(400),
    },
    // 2025: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbca.id,
      type: "dividend",
      quantity: "0",
      price: "264000",
      perShare: "330",
      shares: "800",
      currency: "IDR",
      executedAt: daysAgo(160),
    },
  );

  // --- BBRI (Bank Rakyat Indonesia) — transfer in, dividends, partial transfer out ---
  txRows.push(
    // 2021: Transferred in from another depot
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "transfer_in",
      quantity: "1000",
      price: "4200",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1800),
    },
    // 2022: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "dividend",
      quantity: "0",
      price: "165000",
      perShare: "165",
      shares: "1000",
      currency: "IDR",
      executedAt: daysAgo(1400),
    },
    // 2023: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "dividend",
      quantity: "0",
      price: "185000",
      perShare: "185",
      shares: "1000",
      currency: "IDR",
      executedAt: daysAgo(1050),
    },
    // 2023: Transfer out to Trade Republic
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "transfer_out",
      quantity: "400",
      price: "4200",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1000),
    },
    // 2024: Dividend (on remaining 600 shares)
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "dividend",
      quantity: "0",
      price: "111000",
      perShare: "185",
      shares: "600",
      currency: "IDR",
      executedAt: daysAgo(700),
    },
    // 2025: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: bbri.id,
      type: "dividend",
      quantity: "0",
      price: "120000",
      perShare: "200",
      shares: "600",
      currency: "IDR",
      executedAt: daysAgo(160),
    },
  );

  // --- BYON (Bank Neo Commerce) — growth story, bonus cash, sell at loss ---
  // Dated by calendar months so the 3-buy heuristic keeps a steady 12-month cadence and
  // stays active (12 <= 18 months since last buy) on every day of the year, while BBCA
  // remains stopped in the same depot.
  txRows.push(
    // 2022: Initial buy
    {
      portfolioId: idPortfolio.id,
      instrumentId: byon.id,
      type: "buy",
      quantity: "2000",
      price: "1850",
      fees: "7400",
      currency: "IDR",
      executedAt: monthsAgoDate(48),
    },
    // 2022: Broker promo bonus
    {
      portfolioId: idPortfolio.id,
      instrumentId: byon.id,
      type: "bonus_cash",
      quantity: "0",
      price: "50000",
      currency: "IDR",
      executedAt: daysAgo(1480),
    },
    // 2023: Add more
    {
      portfolioId: idPortfolio.id,
      instrumentId: byon.id,
      type: "buy",
      quantity: "1500",
      price: "1200",
      fees: "3600",
      currency: "IDR",
      executedAt: monthsAgoDate(36),
    },
    // 2024: Sell half at a loss
    {
      portfolioId: idPortfolio.id,
      instrumentId: byon.id,
      type: "sell",
      quantity: "1750",
      price: "950",
      fees: "3325",
      currency: "IDR",
      executedAt: daysAgo(800),
    },
    // Buy the dip
    {
      portfolioId: idPortfolio.id,
      instrumentId: byon.id,
      type: "buy",
      quantity: "3000",
      price: "1100",
      fees: "6600",
      currency: "IDR",
      executedAt: monthsAgoDate(12),
    },
  );

  // --- GOTO (GoTo Group) — IPO buy, quick sell ---
  txRows.push(
    // 2022: IPO buy
    {
      portfolioId: idPortfolio.id,
      instrumentId: goto_.id,
      type: "buy",
      quantity: "5000",
      price: "316",
      fees: "3160",
      currency: "IDR",
      executedAt: daysAgo(1550),
    },
    // 2022: Transaction fee
    {
      portfolioId: idPortfolio.id,
      instrumentId: goto_.id,
      type: "fee",
      quantity: "0",
      price: "2500",
      currency: "IDR",
      executedAt: daysAgo(1540),
    },
    // 2023: Sell at a loss
    {
      portfolioId: idPortfolio.id,
      instrumentId: goto_.id,
      type: "sell",
      quantity: "5000",
      price: "185",
      fees: "1850",
      currency: "IDR",
      executedAt: daysAgo(1200),
    },
  );

  // --- TLKM (Telkom Indonesia) ---
  txRows.push(
    // 2020: Buy
    {
      portfolioId: idPortfolio.id,
      instrumentId: tlkm.id,
      type: "buy",
      quantity: "400",
      price: "3400",
      fees: "5440",
      currency: "IDR",
      executedAt: daysAgo(2000),
    },
    // 2021: Dividend
    {
      portfolioId: idPortfolio.id,
      instrumentId: tlkm.id,
      type: "dividend",
      quantity: "0",
      price: "128000",
      perShare: "320",
      shares: "400",
      currency: "IDR",
      executedAt: daysAgo(1700),
    },
    // 2023: Sell
    {
      portfolioId: idPortfolio.id,
      instrumentId: tlkm.id,
      type: "sell",
      quantity: "400",
      price: "3900",
      fees: "6240",
      currency: "IDR",
      executedAt: daysAgo(1100),
    },
  );

  // --- ORI020 (Retail Bond 2020) — bought at issuance, coupons, matured ---
  txRows.push(
    // 2020: Buy at issuance
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori020.id,
      type: "buy",
      quantity: "80",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(2100),
    },
    // 2021: Monthly coupons — 80 units × 1,000,000 × 6.15% / 12 = 410,000 IDR each
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori020.id,
      type: "coupon",
      quantity: "0",
      price: "410000",
      currency: "IDR",
      executedAt: daysAgo(1800),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori020.id,
      type: "coupon",
      quantity: "0",
      price: "410000",
      currency: "IDR",
      executedAt: daysAgo(1770),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori020.id,
      type: "coupon",
      quantity: "0",
      price: "410000",
      currency: "IDR",
      executedAt: daysAgo(1740),
    },
    // 2024: Bond matured (maturityDate daysAgo(900)) — principal redeemed at face
    // a few days after the maturity exDate, so the sell post-dates the maturity.
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori020.id,
      type: "sell",
      quantity: "80",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(895),
    },
  );

  // --- ORI023 (Retail Bond 2023) ---
  txRows.push(
    // 2023: Buy at issuance
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori023.id,
      type: "buy",
      quantity: "50",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1100),
    },
    // 2023-2025: Monthly coupons (4 shown)
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori023.id,
      type: "coupon",
      quantity: "0",
      price: "239583",
      currency: "IDR",
      executedAt: daysAgo(1050),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori023.id,
      type: "coupon",
      quantity: "0",
      price: "239583",
      currency: "IDR",
      executedAt: daysAgo(700),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori023.id,
      type: "coupon",
      quantity: "0",
      price: "239583",
      currency: "IDR",
      executedAt: daysAgo(400),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: ori023.id,
      type: "coupon",
      quantity: "0",
      price: "239583",
      currency: "IDR",
      executedAt: daysAgo(80),
    },
  );

  // --- GSRT (Gov Savings Bond) — 2-year term, semi-annual coupons ---
  txRows.push(
    // 2022: Buy at issuance
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "buy",
      quantity: "30",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1500),
    },
    // Semi-annual coupons — 30 units × 1,000,000 × 6.5% / 2 = 975,000 IDR each
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "coupon",
      quantity: "0",
      price: "975000",
      currency: "IDR",
      executedAt: daysAgo(1350),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "coupon",
      quantity: "0",
      price: "975000",
      currency: "IDR",
      executedAt: daysAgo(1150),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "coupon",
      quantity: "0",
      price: "975000",
      currency: "IDR",
      executedAt: daysAgo(950),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "coupon",
      quantity: "0",
      price: "975000",
      currency: "IDR",
      executedAt: daysAgo(750),
    },
    // 2024: Maturity (principal returned via implicit redemption)
    {
      portfolioId: idPortfolio.id,
      instrumentId: gsrt.id,
      type: "sell",
      quantity: "30",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(550),
    },
  );

  // --- SBR015T2 (Savings Bond, FLOATING rate) — still running ---
  txRows.push(
    // Bought at issuance
    {
      portfolioId: idPortfolio.id,
      instrumentId: sbr015t2.id,
      type: "buy",
      quantity: "10",
      price: "1000000",
      fees: "0",
      currency: "IDR",
      executedAt: couponDateTime(-4),
    },
    // Monthly coupons at the rate of the period they fall in:
    // 10 units × 1,000,000 × 6.75% / 12 = 562,500 IDR each (the first announced
    // period's rate — the one the schedule has applied since the reset before it).
    {
      portfolioId: idPortfolio.id,
      instrumentId: sbr015t2.id,
      type: "coupon",
      quantity: "0",
      price: "562500",
      currency: "IDR",
      executedAt: couponDateTime(-2),
    },
    {
      portfolioId: idPortfolio.id,
      instrumentId: sbr015t2.id,
      type: "coupon",
      quantity: "0",
      price: "562500",
      currency: "IDR",
      executedAt: couponDateTime(-1),
    },
  );
}

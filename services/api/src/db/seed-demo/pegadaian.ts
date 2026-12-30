import { Decimal } from "decimal.js";
import { instruments, lastPrices, loans } from "@portfolio/db";
import { toDateKey } from "@portfolio/core";
import { SEED_EMAIL, type SeedContext } from "./context.js";
import { demoId } from "./helpers.js";
import { withDemoIds } from "./instruments.js";

export const GOLD_PLAN_PRICE = { price: "1520000", previousClose: "1510000" };

export async function seedPegadaian(ctx: SeedContext): Promise<void> {
  const { db, now, txRows, daysAgo, goldPlanInsts } = ctx;
  const { goldPortfolio } = ctx.portfolios;
  const { xau } = ctx.instruments;

  // =========================================================================
  // Pegadaian Gold (IDR) — long-term accumulation, one partial sell.
  // =========================================================================
  txRows.push(
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "5",
      price: "850000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(2100),
    },
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "10",
      price: "950000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1800),
    },
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "15",
      price: "1050000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1500),
    },
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "10",
      price: "1150000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(1100),
    },
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "10",
      price: "1250000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(700),
    },
    // 2024: Partial sell (take some profit)
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "sell",
      quantity: "15",
      price: "1350000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(500),
    },
    {
      portfolioId: goldPortfolio.id,
      instrumentId: xau.id,
      type: "buy",
      quantity: "5",
      price: "1400000",
      fees: "0",
      currency: "IDR",
      executedAt: daysAgo(300),
    },
  );

  // =========================================================================
  // Pegadaian Gold — two Galeri 24 purchase plans (cicilan, docs/loans.md), written as the
  // contract import writes them (`writeGoldContracts`: the buy, the drawdown and the admin fee,
  // each contract on its own instrument) plus the installments the daily job books
  // (`bookDueInstallments`), so the Gold report has a plan card and a paid-off row (scenes
  // `reports-gold-plan*`). The open plan: 12 months, installments 1, 2 and 4 booked, 3 skipped,
  // 5 due after `NOW`. The paid-off plan: 24 months, 10 installments, then the rest of the
  // principal in one early payoff two weeks after the 10th. Both instruments take the depot's
  // Antam buyback price, so the report keeps one shared price per gram.
  //
  // The schedule hangs off an anchor ten days before `NOW` with its day capped at 28, so adding
  // months never overflows into the next one (Jan 31 + 1 month) and the anchor month's
  // installment is always past while the next one is always ahead.
  //
  // Known gap (#1459): the boundary walk counts each plan's full purchase as contribution and
  // ignores the loan legs, while net worth subtracts what is still owed, so the gold depot's
  // XIRR and "vs net contributed" gain read low while a plan is open. Pre-existing core
  // behaviour that these plans make visible, not something the seed adds.
  // =========================================================================
  const planAnchor = daysAgo(10, 0);
  planAnchor.setUTCDate(Math.min(planAnchor.getUTCDate(), 28));
  const planMonth = (offset: number): Date => {
    const d = new Date(planAnchor);
    d.setUTCMonth(d.getUTCMonth() + offset);
    return d;
  };
  const GOLD_PLANS = [
    {
      contractNo: "DEMO-0117",
      goldName: "Emas Antam 10 gr",
      grams: "10",
      purchasePrice: "15000000",
      downPayment: "3000000",
      adminFee: "50000",
      principal: "12000000",
      tenorMonths: 12,
      pokok: "1000000",
      sewaModal: "120000",
      startOffset: -4,
      booked: [1, 2, 4],
      skipped: [3],
      payoffAfter: null,
    },
    {
      contractNo: "DEMO-0042",
      goldName: "Emas Antam 5 gr",
      grams: "5",
      purchasePrice: "7000000",
      downPayment: "1000000",
      adminFee: "25000",
      principal: "6000000",
      tenorMonths: 24,
      pokok: "250000",
      sewaModal: "60000",
      startOffset: -20,
      booked: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      skipped: [],
      payoffAfter: 10,
    },
  ] as const;
  for (const plan of GOLD_PLANS) {
    const [inst] = await db
      .insert(instruments)
      .values(
        withDemoIds([
          {
            symbol: `G24:${plan.contractNo}`,
            market: "ANTAM",
            assetClass: "gold",
            unit: "grams",
            currency: "IDR",
            name: plan.goldName,
          },
        ]),
      )
      .returning();
    goldPlanInsts.push(inst!);
    await db.insert(lastPrices).values({
      instrumentId: inst!.id,
      ...GOLD_PLAN_PRICE,
      currency: "IDR",
      asOf: now,
    });

    const start = planMonth(plan.startOffset);
    const principal = new Decimal(plan.principal);
    const schedule = Array.from({ length: plan.tenorMonths }, (_, i) => {
      const n = i + 1;
      return {
        n,
        dueDate: toDateKey(planMonth(plan.startOffset + n)),
        pokok: plan.pokok,
        sewaModal: plan.sewaModal,
        angsuran: new Decimal(plan.pokok).add(plan.sewaModal).toFixed(0),
        sisaPokok: principal.sub(new Decimal(plan.pokok).mul(n)).toFixed(0),
        ...((plan.skipped as readonly number[]).includes(n) ? { skipped: true } : {}),
      };
    });
    const payoffDate =
      plan.payoffAfter === null
        ? null
        : new Date(planMonth(plan.startOffset + plan.payoffAfter).getTime() + 14 * 86_400_000);
    const loanId = demoId(SEED_EMAIL, "loan", plan.contractNo);
    await db.insert(loans).values({
      id: loanId,
      portfolioId: goldPortfolio.id,
      instrumentId: inst!.id,
      contractNo: plan.contractNo,
      provider: "GALERI24",
      purchasePrice: plan.purchasePrice,
      downPayment: plan.downPayment,
      adminFee: plan.adminFee,
      principal: plan.principal,
      marginTotal: new Decimal(plan.sewaModal).mul(plan.tenorMonths).toFixed(0),
      tenorMonths: plan.tenorMonths,
      monthlyInstallment: schedule[0]!.angsuran,
      startDate: toDateKey(start),
      schedule,
      closedAt: payoffDate ? toDateKey(payoffDate) : null,
      currency: "IDR",
    });

    const leg = {
      portfolioId: goldPortfolio.id,
      quantity: "0",
      fees: "0",
      currency: "IDR",
      source: "pdf" as const,
      loanId,
    };
    txRows.push(
      {
        ...leg,
        instrumentId: inst!.id,
        type: "buy",
        quantity: plan.grams,
        price: new Decimal(plan.purchasePrice).div(plan.grams).toFixed(2),
        executedAt: start,
      },
      {
        ...leg,
        instrumentId: null,
        type: "loan_drawdown",
        price: plan.principal,
        executedAt: start,
      },
      { ...leg, instrumentId: null, type: "fee", price: plan.adminFee, executedAt: start },
      ...plan.booked.map((n) => ({
        ...leg,
        instrumentId: null,
        type: "loan_repayment" as const,
        price: plan.pokok,
        fees: plan.sewaModal,
        executedAt: new Date(`${schedule[n - 1]!.dueDate}T00:00:00.000Z`),
        installmentN: n,
        externalId: `loan:${loanId}:inst:${n}`,
      })),
    );
    if (payoffDate) {
      // What `payoffLoan` books: the principal still owed, no installment number.
      const owed = principal.sub(new Decimal(plan.pokok).mul(plan.booked.length));
      txRows.push({
        ...leg,
        instrumentId: null,
        type: "loan_repayment",
        price: owed.toFixed(0),
        executedAt: new Date(`${toDateKey(payoffDate)}T00:00:00.000Z`),
        externalId: `loan:${loanId}:payoff`,
      });
    }
  }
}

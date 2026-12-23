import {
  type portfolios,
  portfolioSnapshots,
  benchmarkPrices,
  allocationTargets,
} from "@portfolio/db";
import { toDateKey } from "@portfolio/core";
import type { MarketDataService } from "@portfolio/market-data";
import { valuePortfolio } from "../../services/valuation.js";
import { boundaryFlowsAt, fxAtFlowDates } from "../../routes/transactions/shared/flows.js";
import type { SeedContext } from "./context.js";
import {
  DEMO_GSPC_TODAY,
  DEMO_GSPC_YEAR_END_CLOSES,
  MARKET_LOADING,
  dec,
  demoBenchmarkWalk,
  demoSnapshotWalk,
  isoDate,
  marketShock,
  pseudoRandom,
} from "./helpers.js";

export async function seedHistory(ctx: SeedContext): Promise<void> {
  const { db, now, user } = ctx;
  const {
    idPortfolio,
    trPortfolio,
    goldPortfolio,
    mfPortfolio,
    cashPortfolio,
    ibkrPortfolio,
    kidPortfolio,
  } = ctx.portfolios;
  const { privBond } = ctx.instruments;
  const DAY_MS = 86_400_000;

  // --- Portfolio snapshots (daily net-worth history → dashboard/savings charts). ---
  // Each portfolio's history is built from its REAL boundary flows (#1020): exactly the
  // flows the per-year XIRR reads (`boundaryFlowsAt`, kind-aware, under the portfolio's own
  // `cashCounted` boundary, each converted to the base currency at its own date's rate),
  // on their real dates. From the first flow, the value walks forward day by day:
  //
  //   V_t = V_{t−1} · (1 + r_t) + F_t,   r_t = drift + noise_t
  //
  // with F_t the day's net contribution and a deterministic noise term (partly the
  // `marketShock` and yearly regime of the seeded ^GSPC closes below, #1029). `drift` is solved
  // by bisection so today's V equals the live valuation. Because the flows are the XIRR's
  // flows and the values are their consequence, each year's XIRR and TWR describe the same
  // path; a synthetic contribution schedule (the old "10 units, then 1 every 30 days")
  // paired the real flows with a NAV that never received them.
  //
  // One scale for all three columns: `netWorth` = V; `marketValue` and `effectiveFlow` =
  // V and F times the securities sleeve's share of today's net worth. In this dataset that
  // share is exactly 1 for every outside-boundary portfolio without a loan (net worth is the
  // securities), a little above 1 for the gold depot (its open purchase plan is a liability
  // net worth subtracts), and 0 for the cash-only Tagesgeld (cash inside its boundary, no
  // securities), so TWR, which reads only the sleeve, ignores the Tagesgeld as the daily job
  // does. Scaling V and F by the same share keeps TWR's 1 + r_t = (V_t − flow_t) / V_{t−1}
  // recovering r_t exactly. Today's flow (none in this dataset) lands on today's row.
  //
  // A modelling choice, not the daily job's bookkeeping: outside the boundary a sell,
  // dividend or coupon is money leaving to the investor, so here it leaves the sleeve
  // too (a negative `effectiveFlow` that day), where the job values the securities alone
  // and books only trades. Each day's (value, flow) pair is self-consistent either way.
  //
  // The walk is anchored to the live valuation: today's point is exactly what
  // `recordDailySnapshots` (services/snapshots.ts) will write for the portfolio — same
  // `valuePortfolio` call, same summary fields per column — so the job's first run
  // doesn't put a visible step into the history chart on the seed date (#989). The
  // valuation reads the `lastPrices`/FX/corporate-action rows inserted above; the stub
  // quote service throws for every instrument except the at-cost bond so any other
  // missing price row fails the seed instead of reaching a live provider. The flows
  // convert with the seeded, triangular `fx_rates` rows above (#1006/#1021), which
  // cover every day since before the first transaction.

  // Allow only the intentionally unpriced at-cost bond to miss the cache and fall back to
  // cost basis, matching the live valuation path without hitting any network provider.
  // Any other missing lastPrices row or unexpected member access still fails the seed.
  const unpricedIds = new Set<string>([privBond.id]);
  const offlineQuotes = new Proxy({} as MarketDataService, {
    get(_target, prop) {
      if (prop === "getQuotes") {
        return async (refs: { id: string; ref: { symbol: string } }[]) => {
          const unexpected = refs.filter((r) => !unpricedIds.has(r.id));
          if (unexpected.length > 0) {
            throw new Error(
              `seed-demo: unexpected quote lookup for ${unexpected.map((r) => r.ref.symbol).join(", ")} — every seeded instrument except the at-cost position needs a fresh lastPrices row`,
            );
          }
          return {};
        };
      }
      throw new Error(
        `seed-demo: valuation reached the quote service (${String(prop)}) — every seeded instrument needs a fresh lastPrices row`,
      );
    },
  });
  // `readThroughQuotes` measures freshness against the wall clock, not `NOW`; the rows were
  // stamped at `NOW` a moment ago, so any generous TTL keeps them fresh.
  const ANCHOR_TTL_MS = 24 * 60 * 60 * 1000;

  /**
   * Daily noise amplitude around the solved drift (0: a smooth savings-account path), and
   * the seed of the walk's own share of it (the rest is the shared `marketShock`, #1029).
   */
  const walkParams: { portfolio: typeof portfolios.$inferSelect; noise: number; seed: number }[] = [
    { portfolio: idPortfolio, noise: 0.012, seed: 10_000 },
    { portfolio: trPortfolio, noise: 0.01, seed: 20_000 },
    { portfolio: goldPortfolio, noise: 0.008, seed: 30_000 },
    { portfolio: mfPortfolio, noise: 0.004, seed: 40_000 },
    { portfolio: cashPortfolio, noise: 0, seed: 0 },
    { portfolio: ibkrPortfolio, noise: 0.005, seed: 50_000 },
    { portfolio: kidPortfolio, noise: 0.004, seed: 60_000 },
  ];
  const ownLoading = Math.sqrt(1 - MARKET_LOADING ** 2);
  // Chunk the inserts — PGlite/postgres both handle a few thousand rows fine in one
  // call, but batching keeps this robust if the portfolio/day count grows later.
  const CHUNK = 500;

  // Each portfolio's live valuation and real boundary flows, first: the benchmark below
  // starts a quarter before the earliest flow, and the walks then load on its regime.
  const valued: ((typeof walkParams)[number] & {
    summary: Awaited<ReturnType<typeof valuePortfolio>>["summary"];
    flows: ReturnType<typeof boundaryFlowsAt>;
  })[] = [];
  for (const params of walkParams) {
    const { portfolio } = params;
    const { summary, coreTxns, corporateActions } = await valuePortfolio(
      db,
      offlineQuotes,
      ANCHOR_TTL_MS,
      portfolio.id,
      portfolio.baseCurrency,
      undefined,
      portfolio.cashCounted,
      undefined,
      now,
    );
    if (summary.fxMissingCurrencies.length > 0) {
      // The daily job would skip this portfolio; anchoring to a partial value is wrong.
      throw new Error(
        `seed-demo: no FX rate for ${summary.fxMissingCurrencies.join(", ")} → ${portfolio.baseCurrency}`,
      );
    }
    const flows = boundaryFlowsAt(
      coreTxns,
      portfolio.cashCounted ? "inside" : "outside",
      portfolio.baseCurrency,
      await fxAtFlowDates(db, coreTxns, portfolio.baseCurrency),
      corporateActions,
    );
    valued.push({ ...params, summary, flows });
  }

  // --- Benchmark closes (^GSPC, the default reference index) (#1029). ---
  // Without seeded closes the demo fetched live ^GSPC history, so the Insights benchmark
  // card needed the network, changed from run to run, and correlated ≈0 with the
  // deterministic walks below. The seeded series walks on the same `marketShock` the
  // portfolio walks load on: up to ±1.5% a day (RMS about 0.9%, an index's usual daily
  // move), in USD like the real index, from a quarter before the first snapshot (late 2020
  // in this dataset) to about the real level today. `demoBenchmarkWalk` bridges it through
  // the real index's year-end closes, so each calendar year returns what the S&P 500 did;
  // left to the shocks alone, a year came out anywhere from −4% to +51% (2022, a −19% year).
  //
  // One row per calendar day, weekends included, from that start through today.
  // `ensureBenchmarkPrices` then finds every snapshot date covered and never fetches: it
  // wants an exact row for today and yesterday whatever the weekday, so weekday-only rows
  // would fetch whenever the demo is seeded on a weekend. `computeActiveReturn` pairs the
  // two series by exact date, so daily rows also give the card every snapshot day
  // (about 2,100 pairs instead of about 1,500).
  const BENCHMARK_NOISE = 0.03;
  const firstFlowKey = valued
    .flatMap((v) => v.flows.map((f) => toDateKey(f.date)))
    .reduce((min, d) => (d < min ? d : min), isoDate(now));
  const benchmarkWalk = demoBenchmarkWalk({
    start: isoDate(new Date(Date.parse(`${firstFlowKey}T00:00:00.000Z`) - 92 * DAY_MS)),
    today: isoDate(now),
    yearEnds: DEMO_GSPC_YEAR_END_CLOSES,
    todayClose: DEMO_GSPC_TODAY.close,
    noise: (daysAgoN) => BENCHMARK_NOISE * marketShock(daysAgoN),
  });
  const benchmarkRows: (typeof benchmarkPrices.$inferInsert)[] = benchmarkWalk.map((p) => ({
    userId: user.id,
    symbol: "^GSPC",
    date: p.date,
    close: dec(p.close),
    currency: "USD",
    source: "demo",
  }));
  for (let i = 0; i < benchmarkRows.length; i += CHUNK) {
    await db.insert(benchmarkPrices).values(benchmarkRows.slice(i, i + CHUNK));
  }
  /** The benchmark's bridge drift (its yearly regime), keyed by days before `NOW`. */
  const marketRegime = (daysAgoN: number) =>
    benchmarkWalk[benchmarkWalk.length - 1 - daysAgoN]?.drift ?? 0;

  const snapshotRows: (typeof portfolioSnapshots.$inferInsert)[] = [];
  for (const { portfolio, noise, seed, summary, flows } of valued) {
    const walk = demoSnapshotWalk({
      flows,
      today: isoDate(now),
      target: Number(summary.netWorth),
      // The regime at the shock's own relative loading: a walk with a tenth of the index's
      // shock exposure also takes a tenth of its yearly drift, so a year the index fell is
      // a weaker year here too, and the Tagesgeld (noise 0) stays smooth.
      noise: (daysAgoN) =>
        noise *
        (MARKET_LOADING * marketShock(daysAgoN) +
          ownLoading * (pseudoRandom(daysAgoN + seed) - 0.5) +
          (MARKET_LOADING / BENCHMARK_NOISE) * marketRegime(daysAgoN)),
      label: portfolio.name,
    });
    const netWorth = Number(summary.netWorth);
    const sleeve = netWorth === 0 ? 0 : Number(summary.totalMarketValue) / netWorth;
    for (const { date, value, flow } of walk) {
      // Today's row takes the summary strings verbatim: `dec()` rounds to 2 dp, and the
      // row must equal what the job writes exactly.
      const isToday = date === isoDate(now);
      snapshotRows.push({
        portfolioId: portfolio.id,
        date,
        netWorth: isToday ? summary.netWorth : dec(value),
        marketValue: isToday ? summary.totalMarketValue : dec(value * sleeve),
        effectiveFlow: dec(flow * sleeve),
        currency: portfolio.baseCurrency,
      });
    }
  }
  for (let i = 0; i < snapshotRows.length; i += CHUNK) {
    await db.insert(portfolioSnapshots).values(snapshotRows.slice(i, i + CHUNK));
  }

  // --- Allocation targets (aggregate asset-class mix → dashboard drift hint). ---

  await db.insert(allocationTargets).values([
    {
      userId: user.id,
      portfolioId: null,
      dimension: "asset_class",
      targetKey: "equity",
      targetPct: "40",
    },
    {
      userId: user.id,
      portfolioId: null,
      dimension: "asset_class",
      targetKey: "etf",
      targetPct: "25",
    },
    {
      userId: user.id,
      portfolioId: null,
      dimension: "asset_class",
      targetKey: "gold",
      targetPct: "10",
    },
    {
      userId: user.id,
      portfolioId: null,
      dimension: "asset_class",
      targetKey: "bond",
      targetPct: "15",
    },
    {
      userId: user.id,
      portfolioId: null,
      dimension: "asset_class",
      targetKey: "mutual_fund",
      targetPct: "10",
    },
  ]);
}

import type { FastifyBaseLogger } from "fastify";
import { clearDerivationCache } from "../../lib/derivation-cache.js";
import { withPortfolioLock } from "./portfolio-lock.js";

export interface BackfillPortfolioJob {
  data: unknown;
  signal?: AbortSignal;
}

export interface BackfillPortfolioData {
  portfolioId: string;
  fromDate?: string;
  tailOnly?: boolean;
  retryDeadFeeds?: boolean;
}

/**
 * Body of the BACKFILL_PORTFOLIO_QUEUE worker: each job's per-portfolio work runs under
 * the portfolio lock, then the derivation caches are cleared so reads don't keep serving
 * pre-backfill snapshots until TTL. A failure is logged and rethrown so pg-boss records a
 * genuine per-portfolio failure; scheduler.ts pins batchSize to 1 so it only fails that
 * one job.
 */
export async function runBackfillPortfolioJobs<T>(
  jobs: BackfillPortfolioJob[],
  deps: {
    backfill: (data: BackfillPortfolioData, signal?: AbortSignal) => Promise<T>;
    onDone?: (data: BackfillPortfolioData, result: T) => void;
    log: Pick<FastifyBaseLogger, "error">;
  },
): Promise<void> {
  for (const job of jobs) {
    const data = job.data as BackfillPortfolioData;
    try {
      const result = await withPortfolioLock(data.portfolioId, () =>
        deps.backfill(data, job.signal),
      );
      clearDerivationCache();
      deps.onDone?.(data, result);
    } catch (err) {
      deps.log.error(
        { err, portfolioId: data.portfolioId, fromDate: data.fromDate, tailOnly: data.tailOnly },
        "backfill-portfolio failed",
      );
      throw err;
    }
  }
}

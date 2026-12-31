/** Ids per bulk request — keeps each body/`IN` list small when "select all matching" picks thousands. */
export const BULK_CHUNK = 500;

export interface SelectionEntry {
  id: string;
  portfolioId: string;
  status?: string;
  /** Absent on the "select all matching" snapshot, which carries ids, depot and status only. */
  importId?: string | null;
}

export interface BulkFailure {
  portfolioId: string;
  error: unknown;
}

export interface BulkOutcome<R> {
  results: R[];
  failures: BulkFailure[];
}

export function groupIdsByPortfolio(entries: Iterable<SelectionEntry>): Map<string, string[]> {
  const byPortfolio = new Map<string, string[]>();
  for (const e of entries) {
    const ids = byPortfolio.get(e.portfolioId) ?? [];
    ids.push(e.id);
    byPortfolio.set(e.portfolioId, ids);
  }
  return byPortfolio;
}

/**
 * Runs `fn` for every portfolio's ids in {@link BULK_CHUNK}-sized slices: portfolios in
 * parallel, chunks of one portfolio sequentially so a big selection doesn't fan out into
 * hundreds of concurrent requests. One portfolio's failure (or a failed chunk, which stops
 * that portfolio's later chunks) does not cancel the others: every portfolio is attempted
 * and the outcome reports both the fulfilled results and the failed portfolios.
 */
export async function runBulkByPortfolio<R>(
  byPortfolio: Map<string, string[]>,
  fn: (portfolioId: string, ids: string[]) => Promise<R>,
): Promise<BulkOutcome<R>> {
  const entries = [...byPortfolio.entries()];
  const results: R[] = [];
  const settled = await Promise.allSettled(
    entries.map(async ([portfolioId, ids]) => {
      for (let i = 0; i < ids.length; i += BULK_CHUNK) {
        results.push(await fn(portfolioId, ids.slice(i, i + BULK_CHUNK)));
      }
    }),
  );
  const failures: BulkFailure[] = [];
  settled.forEach((outcome, i) => {
    if (outcome.status === "rejected") {
      failures.push({ portfolioId: entries[i][0], error: outcome.reason });
    }
  });
  return { results, failures };
}

import type { FastifyBaseLogger } from "fastify";
import { clearDerivationCache } from "../../lib/derivation-cache.js";

/**
 * Body shared by the daily and intraday snapshot workers. Runs `record`, logs the row
 * count, and clears the derivation caches in `finally` — also after a failure, since
 * some portfolios' snapshot rows may already have been written.
 */
export async function runSnapshotJob(
  name: string,
  record: () => Promise<number>,
  log: Pick<FastifyBaseLogger, "info" | "error">,
): Promise<void> {
  try {
    const count = await record();
    log.info({ count }, `${name} complete`);
  } catch (err) {
    log.error({ err }, `${name} failed`);
  } finally {
    clearDerivationCache();
  }
}

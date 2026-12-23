import { and, inArray, lte, max } from "drizzle-orm";
import { ibkrConnections, trConnections, transactions } from "@portfolio/db";
import type { DB } from "../db/client.js";
import { valuationNow } from "../lib/valuation-now.js";
import { CONFIRMED_TX_STATUSES } from "./import-policy.js";

/**
 * "Last update" per depot: the newest of its latest confirmed transaction (`executedAt`, status
 * `normal` / `cash_neutral`, never one dated after `now`) and the latest `lastSyncAt` of a broker
 * connection bound to it. ISO timestamp, null when the depot has neither. Prices are not part of
 * it: they move every day without anything changing in the depot.
 *
 * The caller passes only depots the user may read.
 */
export async function loadDepotLastUpdated(
  db: DB,
  portfolioIds: string[],
  now: Date = valuationNow(),
): Promise<Map<string, string | null>> {
  if (portfolioIds.length === 0) return new Map();

  const [txRows, trRows, ibkrRows] = await Promise.all([
    db
      .select({ portfolioId: transactions.portfolioId, at: max(transactions.executedAt) })
      .from(transactions)
      .where(
        and(
          inArray(transactions.portfolioId, portfolioIds),
          inArray(transactions.status, [...CONFIRMED_TX_STATUSES]),
          lte(transactions.executedAt, now),
        ),
      )
      .groupBy(transactions.portfolioId),
    db
      .select({ portfolioId: trConnections.portfolioId, at: trConnections.lastSyncAt })
      .from(trConnections)
      .where(inArray(trConnections.portfolioId, portfolioIds)),
    db
      .select({ portfolioId: ibkrConnections.portfolioId, at: ibkrConnections.lastSyncAt })
      .from(ibkrConnections)
      .where(inArray(ibkrConnections.portfolioId, portfolioIds)),
  ]);

  const latest = new Map<string, Date>();
  for (const { portfolioId, at } of [...txRows, ...trRows, ...ibkrRows]) {
    if (!portfolioId || !at) continue;
    const seen = latest.get(portfolioId);
    if (!seen || at > seen) latest.set(portfolioId, at);
  }
  return new Map(portfolioIds.map((id) => [id, latest.get(id)?.toISOString() ?? null]));
}

/**
 * The two ledger rows `POST /portfolios/:id/mergers` writes, and the depot-scoped
 * `corporate_actions` row that belongs to them. Derivations re-create a missing leg from that
 * row, so it must not outlive a deleted leg, and a leg must not move away from it.
 */
import { and, eq } from "drizzle-orm";
import { toDateKey } from "@portfolio/core";
import { corporateActions } from "@portfolio/db";
import type { DB } from "../db/client.js";

export function isMergerLeg(row: { kind: string | null; externalId: string | null }): boolean {
  return row.kind === "merger" && /^merger:(in|out):/.test(row.externalId ?? "");
}

/** Delete the corporate-action row of each deleted merger leg. Run it in the delete's own db
 *  transaction. Matches on the depot, so a global row or another depot's row is never hit. */
export async function onMergerLegsDeleted(
  tx: DB,
  portfolioId: string,
  rows: Array<{
    kind: string | null;
    externalId: string | null;
    instrumentId: string | null;
    executedAt: Date;
  }>,
): Promise<void> {
  for (const row of rows) {
    if (!isMergerLeg(row) || !row.instrumentId) continue;
    const side = row.externalId!.startsWith("merger:out:")
      ? corporateActions.instrumentId
      : corporateActions.targetInstrumentId;
    await tx
      .delete(corporateActions)
      .where(
        and(
          eq(corporateActions.portfolioId, portfolioId),
          eq(corporateActions.type, "merger"),
          eq(corporateActions.exDate, toDateKey(row.executedAt)),
          eq(side, row.instrumentId),
        ),
      );
  }
}

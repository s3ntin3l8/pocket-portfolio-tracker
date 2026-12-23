import { and, eq, inArray, lte } from "drizzle-orm";
import { Decimal } from "decimal.js";
import type { FastifyBaseLogger } from "fastify";
import { transactions, trResolvedEvents } from "@portfolio/db";
import { toDateKey } from "@portfolio/core";
import { LOW_CONFIDENCE_THRESHOLD, type ParsedTransaction } from "@portfolio/schema";
import type { DB } from "../db/client.js";
import { enqueueRecompute } from "./scheduler.js";

/**
 * Resolve draft rows: flip their status, record broker events in the resolved-events ledger
 * and recompute the affected days. The single path for both the manual confirm
 * (`resolve-drafts`) and a broker sync that books clean rows itself.
 *
 * A confirm is refused as a whole (`blocked`) while any of the drafts is a `transfer_in`
 * without a carried cost basis.
 */
export async function confirmDraftRows(
  db: DB,
  {
    portfolioId,
    ids,
    action,
  }: { portfolioId: string; ids: string[]; action: "confirm" | "discard" },
): Promise<{ blocked: string[] } | { updated: number }> {
  const nextStatus = action === "confirm" ? "normal" : "archived";
  const resolution = action === "confirm" ? "confirmed" : "discarded";

  // The status change and the ledger entry are one transaction: a crash between them
  // used to leave a `normal` row with no ledger entry, so the broker event re-surfaced
  // on the next sync and the trade was imported twice.
  const txResult = await db.transaction(async (tx) => {
    // Same gate as POST /imports/:id/confirm (audit B4): a synced inbound depot transfer
    // with no carried cost basis (price 0) can't be confirmed until the user edits the
    // draft's price — it would otherwise land at zero cost basis. All-or-nothing, so a
    // batch confirm never half-applies. Checked inside the transaction with FOR UPDATE
    // so a concurrent edit cannot slip past it.
    if (action === "confirm") {
      const blocked = await tx
        .select({ id: transactions.id })
        .from(transactions)
        .where(
          and(
            eq(transactions.portfolioId, portfolioId),
            eq(transactions.status, "draft"),
            eq(transactions.type, "transfer_in"),
            lte(transactions.price, "0"),
            inArray(transactions.id, ids),
          ),
        )
        .for("update");
      if (blocked.length > 0) {
        return { blocked: blocked.map((r) => r.id) } as const;
      }
    }

    const rows = await tx
      .update(transactions)
      .set({ status: nextStatus })
      .where(
        and(
          eq(transactions.portfolioId, portfolioId),
          eq(transactions.status, "draft"),
          inArray(transactions.id, ids),
        ),
      )
      .returning({
        id: transactions.id,
        source: transactions.source,
        externalId: transactions.externalId,
        executedAt: transactions.executedAt,
      });

    const ledgerRows = rows
      .filter((r) => (r.source === "pytr" || r.source === "ibkr") && r.externalId)
      .map((r) => ({
        portfolioId,
        source: r.source as "pytr" | "ibkr",
        eventId: r.externalId as string,
        resolution,
      }));
    if (ledgerRows.length > 0) {
      await tx.insert(trResolvedEvents).values(ledgerRows).onConflictDoNothing();
    }
    return { updated: rows } as const;
  });

  if (txResult.blocked) return { blocked: txResult.blocked };

  const days = new Set(txResult.updated.map((r) => toDateKey(r.executedAt)));
  for (const day of days) await enqueueRecompute(portfolioId, day);

  return { updated: txResult.updated.length };
}

/** Whether a synced draft is clean enough to be booked without the user's confirmation. */
export function isAutoBookable(draft: ParsedTransaction): boolean {
  if (draft.attention?.length) return false;
  // Negated so that a non-numeric confidence does not pass.
  if (!(Number(draft.confidence) >= LOW_CONFIDENCE_THRESHOLD)) return false;
  return !(draft.action === "transfer_in" && new Decimal(draft.price).lte(0));
}

/**
 * Book the eligible rows a broker sync just wrote (the connection's `autoBookSynced`
 * setting). Never throws: the rows are already valid drafts, so a failure leaves them
 * for the user to confirm and the sync carries on.
 */
export async function autoBookSyncedRows(
  db: DB,
  {
    portfolioId,
    drafts,
    written,
    log,
  }: {
    portfolioId: string;
    drafts: ParsedTransaction[];
    written: { id: string; externalId: string | null }[];
    log?: FastifyBaseLogger;
  },
): Promise<void> {
  try {
    const eligible = new Set(drafts.filter(isAutoBookable).map((d) => d.externalId));
    const ids = written.filter((r) => r.externalId && eligible.has(r.externalId)).map((r) => r.id);
    if (ids.length === 0) return;
    const res = await confirmDraftRows(db, { portfolioId, ids, action: "confirm" });
    if ("blocked" in res) {
      log?.warn({ portfolioId, blocked: res.blocked }, "auto-book refused — rows stay drafts");
      return;
    }
    log?.info({ portfolioId, booked: res.updated }, "synced transactions booked automatically");
  } catch (err) {
    log?.warn({ portfolioId, err }, "auto-book failed — rows stay drafts");
  }
}

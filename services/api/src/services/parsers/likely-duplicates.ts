import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { instruments, transactions } from "@portfolio/db";
import type { ParsedTransaction } from "@portfolio/schema";
import type { DB } from "../../db/client.js";
import { findCrossSourceDuplicates, parserToTxSource } from "./dedup.js";
import { isBrokerSyncSource, isSameRecord, sameRecordKeys } from "./dedup/same-record.js";
import { CONFIRMED_TX_STATUSES } from "../import-policy.js";

/** Best-effort instrument identity for upload-time dedup, before instruments are resolved:
 *  prefer ISIN, then WKN, then a normalised name. Returns null when nothing is available.
 *  Internal to the dedup pass — both the upload-time annotator and the /duplicates preview
 *  route go through {@link findCommittedDuplicates}, so neither route needs this directly. */
function uploadIdentity(
  isin: string | null | undefined,
  wkn: string | null | undefined,
  name: string | null | undefined,
): string | null {
  if (isin) return `isin:${isin.trim().toUpperCase()}`;
  if (wkn) return `wkn:${wkn.trim().toUpperCase()}`;
  const n = (name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return n ? `name:${n}` : null;
}

/** A committed transaction reduced to what the dedup pass and its callers need: the dedup
 *  fields {@link findCrossSourceDuplicates} matches on, plus `id`/`source`/`executedAt`
 *  which both callers read back off the matched row. */
interface CommittedTx {
  id: string;
  key: string | null;
  action: string;
  quantity: string;
  price: string;
  executedAt: Date | string;
  source: string | null;
  externalId: string | null;
}

/**
 * Find drafts that economically match transactions already committed to `portfolioId`
 * (#196 cross-format dedup, hardened in #217). Shared by the upload-time annotator
 * (`annotateLikelyDuplicates`, imports/parse.ts) and the `/duplicates` preview route
 * (imports.ts) — the instruments-joined query, the identity-keyed candidate construction,
 * and the count-aware match are identical between them, so they live here once.
 *
 * Instruments aren't resolved at upload time, so identity falls back to ISIN → WKN →
 * normalised name (see {@link uploadIdentity}). Each committed row is consumed by at most
 * one draft (count-aware). Returns one entry per matched draft; the caller decides how to
 * classify (`enrichment` vs `duplicate`) and what to do with each match.
 *
 * For a broker-sync parser, rows of that same source match only as the very same record, as in
 * the confirm classifier.
 *
 * `sameRecord` says the draft is the very same broker record as some confirmed row — not
 * necessarily the matched one — under the source `importParser` would write.
 */
export async function findCommittedDuplicates(
  dbClient: DB,
  portfolioId: string,
  drafts: ParsedTransaction[],
  importParser: string,
): Promise<Array<{ draftIndex: number; matched: CommittedTx; sameRecord: boolean }>> {
  if (drafts.length === 0) return [];

  // Bounded by the drafts' date range (±1 day covers the fingerprint's trade-vs-settlement
  // skew) so the query rides the (portfolioId, executedAt) index instead of loading every
  // row of the portfolio.
  const dayMs = 24 * 60 * 60 * 1000;
  const draftTimes = drafts
    .map((d) => new Date(d.executedAt).getTime())
    .filter((t) => Number.isFinite(t));
  const rows = await dbClient
    .select({
      id: transactions.id,
      type: transactions.type,
      executedAt: transactions.executedAt,
      quantity: transactions.quantity,
      price: transactions.price,
      source: transactions.source,
      externalId: transactions.externalId,
      status: transactions.status,
      isin: instruments.isin,
      wkn: instruments.wkn,
      name: instruments.name,
    })
    .from(transactions)
    .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
    .where(
      draftTimes.length === 0
        ? eq(transactions.portfolioId, portfolioId)
        : and(
            eq(transactions.portfolioId, portfolioId),
            gte(transactions.executedAt, new Date(Math.min(...draftTimes) - dayMs)),
            lte(transactions.executedAt, new Date(Math.max(...draftTimes) + dayMs)),
          ),
    );

  // Only confirmed rows are "already imported". A pending (`draft`) row is unconfirmed and
  // an `archived` row is deliberately excluded — neither is visible to any derivation, so
  // neither may be reported as a duplicate of an incoming import.
  const committed: CommittedTx[] = rows
    .filter((r) => (CONFIRMED_TX_STATUSES as readonly string[]).includes(r.status))
    .map((r) => ({
      id: r.id,
      key: uploadIdentity(r.isin, r.wkn, r.name),
      action: r.type,
      quantity: r.quantity,
      price: r.price,
      executedAt: r.executedAt,
      source: r.source,
      externalId: r.externalId,
    }));
  const draftCandidates = drafts.map((d) => ({
    key: uploadIdentity(d.isin, d.wkn, d.name),
    action: d.action,
    quantity: d.quantity,
    price: d.price,
    executedAt: d.executedAt,
  }));

  const source = parserToTxSource(importParser);
  const isBrokerSync = isBrokerSyncSource(source);
  const matches = findCrossSourceDuplicates(
    draftCandidates,
    committed.filter((c) => !(isBrokerSync && c.source === source)),
  );
  // The filter above also drops the draft's own record, which is still "already imported".
  if (isBrokerSync) {
    drafts.forEach(({ externalId }, draftIndex) => {
      const own = committed.find(
        (c) => c.source === source && !!externalId && c.externalId === externalId,
      );
      if (!own) return;
      const at = matches.findIndex((m) => m.draftIndex === draftIndex);
      matches.splice(at < 0 ? matches.length : at, 1, { draftIndex, matched: own });
    });
  }

  // Looked up by id rather than taken from `committed`: the unique index that makes the write
  // a no-op has no date bound.
  const externalIds = matches
    .map((m) => drafts[m.draftIndex].externalId)
    .filter((id): id is string => !!id);
  const recordKeys = sameRecordKeys(
    externalIds.length === 0
      ? []
      : await dbClient
          .select({ source: transactions.source, externalId: transactions.externalId })
          .from(transactions)
          .where(
            and(
              eq(transactions.portfolioId, portfolioId),
              inArray(transactions.externalId, externalIds),
              inArray(transactions.status, [...CONFIRMED_TX_STATUSES]),
            ),
          ),
  );
  return matches.map((m) => ({
    ...m,
    sameRecord: isSameRecord(recordKeys, source, drafts[m.draftIndex].externalId),
  }));
}

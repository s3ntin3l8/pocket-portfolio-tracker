import { and, eq, inArray, or } from "drizzle-orm";
import { instruments, portfolios, screenshotImports, transactionSources } from "@portfolio/db";
import { scrubText } from "@portfolio/ai-tools";
import {
  ASSISTANT_DRAFT_MAX_ITEMS,
  assistantDraftStatusSchema,
  type AssistantDraftItem,
  type AssistantDraftSummary,
} from "@portfolio/schema";
import type { DB } from "../../db/client.js";
import { draftReviewPath, loadImportRows, type ImportRows } from "../import-rows.js";

/** The tool whose successful result gets a draft card. */
export const PROPOSE_TOOL = "propose_transactions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A draft's own name/ticker is model-written text: cut it, like portfolio names in the prompt. */
const MAX_NAME_CHARS = 120;

/** The import id a successful `propose_transactions` result names, or null. */
export function proposedImportId(output: unknown): string | null {
  const id = (output as { importId?: unknown } | null)?.importId;
  return typeof id === "string" && UUID.test(id) ? id : null;
}

/** The stored draft fields the card reads (the import's `parsedJson.drafts[]`). */
interface StoredDraft {
  action?: unknown;
  ticker?: unknown;
  isin?: unknown;
  wkn?: unknown;
  name?: unknown;
  quantity?: unknown;
  price?: unknown;
  fees?: unknown;
  tax?: unknown;
  total?: unknown;
  currency?: unknown;
  executedAt?: unknown;
  likelyDuplicate?: unknown;
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

type Known = { id: string; symbol: string; name: string };

function item(d: StoredDraft, byIsin: Map<string, Known>, byWkn: Map<string, Known>) {
  const isin = str(d.isin);
  const wkn = str(d.wkn);
  const known = (isin && byIsin.get(isin)) || (wkn && byWkn.get(wkn)) || null;
  const ownName = str(d.name);
  const ownTicker = str(d.ticker);
  const executedAt = str(d.executedAt) ?? (d.executedAt instanceof Date ? d.executedAt : null);
  return {
    type: str(d.action) ?? "unknown",
    instrumentId: known?.id ?? null,
    symbol: known?.symbol ?? (ownTicker ? scrubText(ownTicker).slice(0, MAX_NAME_CHARS) : null),
    name: known?.name ?? (ownName ? scrubText(ownName).slice(0, MAX_NAME_CHARS) : null),
    isin,
    // Money is passed through exactly as stored (decimal strings), never recomputed.
    quantity: str(d.quantity) ?? "0",
    price: str(d.price) ?? "0",
    fees: str(d.fees) ?? "0",
    tax: str(d.tax),
    total: str(d.total),
    currency: str(d.currency) ?? "",
    date: executedAt ? new Date(executedAt).toISOString().slice(0, 10) : "",
    likelyDuplicate: Boolean(d.likelyDuplicate),
  } satisfies AssistantDraftItem;
}

/**
 * Where a proposal stands. Drafts written into the ledger leave the import record `confirmed`, so
 * the rows decide; `materialized` is false only while the drafts live in the import alone.
 */
function standing(
  recordStatus: string,
  rows: ImportRows | undefined,
  enriched: boolean,
): { status: string; materialized: boolean } {
  if (rows) {
    const status = rows.hasDraft ? "draft" : rows.hasBooked ? "confirmed" : "discarded";
    return { status, materialized: true };
  }
  // Confirmed on the review page by folding into existing rows: none of its own, still booked.
  if (enriched && recordStatus === "confirmed") return { status: "confirmed", materialized: false };
  if (recordStatus === "confirmed") return { status: "discarded", materialized: true };
  return { status: recordStatus, materialized: false };
}

/**
 * The draft card for each of `importIds` the user owns, built from the stored import (never from
 * the model's text), so the live stream and a replayed conversation show the same thing. Ids
 * that are not this user's import (cleared, or never theirs) are simply absent from the map.
 *
 * Instruments are matched read-only by ISIN, then WKN, against the shared instrument table:
 * nothing is created, healed or fetched (that happens on confirm).
 */
export async function loadDraftSummaries(
  db: DB,
  userId: string,
  importIds: string[],
): Promise<Map<string, AssistantDraftSummary>> {
  const out = new Map<string, AssistantDraftSummary>();
  const ids = [...new Set(importIds.filter((id) => UUID.test(id)))];
  if (ids.length === 0) return out;

  const rows = await db
    .select({
      id: screenshotImports.id,
      portfolioId: screenshotImports.portfolioId,
      status: screenshotImports.status,
      parsedJson: screenshotImports.parsedJson,
    })
    .from(screenshotImports)
    .where(and(eq(screenshotImports.userId, userId), inArray(screenshotImports.id, ids)));
  if (rows.length === 0) return out;

  const draftsOf = (json: unknown): StoredDraft[] => {
    const d = (json as { drafts?: unknown } | null)?.drafts;
    return Array.isArray(d) ? (d as StoredDraft[]) : [];
  };
  const shown = rows.flatMap((r) => draftsOf(r.parsedJson).slice(0, ASSISTANT_DRAFT_MAX_ITEMS));
  const isins = [...new Set(shown.map((d) => str(d.isin)).filter((v): v is string => !!v))];
  const wkns = [...new Set(shown.map((d) => str(d.wkn)).filter((v): v is string => !!v))];

  const rowIds = rows.map((r) => r.id);
  const [known, own, ledger, sources] = await Promise.all([
    isins.length || wkns.length
      ? db
          .select({
            id: instruments.id,
            symbol: instruments.symbol,
            name: instruments.name,
            isin: instruments.isin,
            wkn: instruments.wkn,
          })
          .from(instruments)
          .where(
            or(
              ...(isins.length ? [inArray(instruments.isin, isins)] : []),
              ...(wkns.length ? [inArray(instruments.wkn, wkns)] : []),
            ),
          )
      : [],
    // The same fallback `POST /imports/propose` reports: with exactly one depot, that's the target.
    rows.some((r) => !r.portfolioId)
      ? db
          .select({ id: portfolios.id })
          .from(portfolios)
          .where(eq(portfolios.userId, userId))
          .limit(2)
      : [],
    loadImportRows(db, rowIds),
    db
      .selectDistinct({ importId: transactionSources.importId })
      .from(transactionSources)
      .where(inArray(transactionSources.importId, rowIds)),
  ]);
  const enriched = new Set(sources.map((s) => s.importId));
  const byIsin = new Map<string, Known>();
  const byWkn = new Map<string, Known>();
  for (const k of known) {
    if (k.isin) byIsin.set(k.isin, k);
    if (k.wkn) byWkn.set(k.wkn, k);
  }
  const soleDepot = own.length === 1 ? own[0]!.id : null;

  for (const r of rows) {
    const written = ledger.get(r.id);
    const state = standing(r.status, written, enriched.has(r.id));
    // Checked against the wire contract, not cast: a status the contract doesn't know yet gets
    // no card rather than one that fails the client's validation.
    const status = assistantDraftStatusSchema.safeParse(state.status);
    if (!status.success) continue;
    const drafts = draftsOf(r.parsedJson);
    const portfolioId = written?.portfolioId ?? r.portfolioId ?? soleDepot;
    out.set(r.id, {
      importId: r.id,
      status: status.data,
      portfolioId,
      draftCount: drafts.length,
      likelyDuplicates: drafts.filter((d) => Boolean(d.likelyDuplicate)).length,
      materialized: state.materialized,
      ...(written?.ids.length === 1 ? { transactionId: written.ids[0] } : {}),
      reviewPath: draftReviewPath(
        r.id,
        state.materialized,
        written ? written.portfolioId : portfolioId,
        status.data === "draft",
      ),
      items: drafts.slice(0, ASSISTANT_DRAFT_MAX_ITEMS).map((d) => item(d, byIsin, byWkn)),
    });
  }
  return out;
}

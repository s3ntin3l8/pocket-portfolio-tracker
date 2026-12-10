import type { ApiClient, DraftTransaction, Instrument } from "@portfolio/api-client";
import { CREATABLE_TYPES } from "./constants";
import type { AddTransactionInitial } from "./use-transaction-form";

/** The URL parameter that opens By hand prefilled from a draft import (`?add=manual&draft=<id>`). */
export const DRAFT_PARAM = "draft";

export type DraftPrefill =
  /** Prefilled: the one draft, as the form's initial values. */
  | {
      kind: "prefill";
      importId: string;
      portfolioId: string | null;
      initial: AddTransactionInitial;
      /** The draft's symbol when it is not a saved instrument yet (the search starts there). */
      query: string | null;
    }
  /** The import holds more than one draft (or one the form cannot hold): review it instead. */
  /** Not for this form: several drafts, a type it cannot take, or one the review screen has
   *  to show first (`needsReview`: a likely duplicate, an attention reason, contracts or
   *  parse issues, or a document import whose discard would take its receipts along). */
  | { kind: "review"; importId: string; count: number; needsReview?: true }
  /** Already confirmed or discarded: the plain empty form. */
  | { kind: "closed" }
  /** Not found (deleted, or not this user's): the plain empty form. */
  | { kind: "gone" };

type DraftClient = Pick<ApiClient, "getImport" | "searchInstruments">;

/** `1.5000` → `1.5`, `"0"` → `""` for an optional field. */
function optional(v: string | null | undefined): string {
  if (!v) return "";
  return /^0*(\.0*)?$/.test(v.trim()) ? "" : v;
}

/** The saved instrument the draft names, matched exactly by ISIN, then by symbol. */
async function findInstrument(
  client: DraftClient,
  draft: DraftTransaction,
): Promise<Instrument | null> {
  const keys = [draft.isin, draft.ticker].filter((k): k is string => Boolean(k?.trim()));
  for (const key of keys) {
    const found = await client.searchInstruments(key).catch(() => [] as Instrument[]);
    const exact = found.find(
      (i) =>
        (draft.isin && i.isin?.toUpperCase() === draft.isin.toUpperCase()) ||
        i.symbol.toUpperCase() === key.toUpperCase(),
    );
    if (exact) return exact;
  }
  return null;
}

/**
 * What `?draft=<importId>` opens (STRUCTURE-add §B, the assistant's hand-off): an import that is
 * still a draft and holds exactly one transaction the form can hold prefills the form; more than
 * one goes to the review page; a confirmed or discarded import, or one that is gone, opens the
 * plain empty form with a quiet note. Nothing is written here: the user still adds it.
 */
export async function loadDraftPrefill(
  client: DraftClient,
  importId: string,
): Promise<DraftPrefill> {
  let detail;
  try {
    detail = await client.getImport(importId);
  } catch {
    return { kind: "gone" };
  }
  if (detail.status !== "draft") return { kind: "closed" };
  const drafts = detail.drafts ?? [];
  const draft = drafts[0];
  if (
    drafts.length !== 1 ||
    !draft ||
    !(CREATABLE_TYPES as readonly string[]).includes(draft.action)
  )
    return { kind: "review", importId, count: drafts.length };
  // The plain add route has no duplicate check, and closing the draft after it can fall back to a
  // discard, which drops the import's documents: anything the review screen would flag stays there.
  if (
    detail.parser !== "ai" ||
    draft.likelyDuplicate ||
    (draft.attention?.length ?? 0) > 0 ||
    (detail.contracts?.length ?? 0) > 0 ||
    (detail.errors?.length ?? 0) > 0
  )
    return { kind: "review", importId, count: 1, needsReview: true };

  const instrument = await findInstrument(client, draft);
  const executedAt =
    typeof draft.executedAt === "string"
      ? draft.executedAt
      : new Date(draft.executedAt).toISOString();
  const initial: AddTransactionInitial = {
    type: draft.action,
    instrumentId: instrument?.id ?? null,
    instrument: instrument
      ? {
          symbol: instrument.symbol,
          name: instrument.name,
          assetClass: instrument.assetClass,
          unit: instrument.unit,
        }
      : null,
    quantity: optional(draft.quantity),
    price: optional(draft.price),
    fees: optional(draft.fees),
    tax: optional(draft.tax),
    fxRate: draft.fxRate ?? null,
    perShare: draft.perShare ?? null,
    shares: draft.shares ?? null,
    nativeCurrency: draft.nativeCurrency ?? null,
    grossNative: draft.grossNative ?? null,
    description: draft.description ?? null,
    currency: draft.currency,
    executedAt,
    kind: draft.kind ?? null,
  };
  return {
    kind: "prefill",
    importId,
    portfolioId: detail.portfolioId ?? null,
    initial,
    query: instrument ? null : (draft.isin ?? draft.ticker ?? draft.name ?? null),
  };
}

import { z } from "zod";
import { decimalOut } from "./responses.js";

/**
 * The in-app assistant's draft summary (docs/assistant.md › "Draft card"). After the model
 * called `propose_transactions`, the chat stream's `tool_result` event carries one of these as
 * `draft`, and a stored conversation replays it on the assistant message. Built from the stored
 * draft import (never from the model's own text), so live and replay agree.
 */

/** At most this many drafts are summarised in `items`; `draftCount` is always the full count. */
export const ASSISTANT_DRAFT_MAX_ITEMS = 10;

/** Where the proposal stands now: still waiting for review, booked, or thrown away. */
export const assistantDraftStatusSchema = z.enum(["draft", "confirmed", "discarded"]);

export const assistantDraftItemSchema = z.looseObject({
  /** The draft's transaction type (`buy`, `sell`, `dividend`, …). */
  type: z.string(),
  /** An existing instrument matched by ISIN or WKN; null when none matched (yet). */
  instrumentId: z.string().nullable(),
  /** The matched instrument's symbol, else the ticker the draft names. */
  symbol: z.string().nullable(),
  /** The matched instrument's name, else the name the draft gives. */
  name: z.string().nullable(),
  isin: z.string().nullable(),
  quantity: decimalOut,
  price: decimalOut,
  fees: decimalOut,
  /** Null when the draft states none (never "0"). */
  tax: decimalOut.nullable(),
  /** Null when the draft states none (never computed here). */
  total: decimalOut.nullable(),
  /** ISO code all of this item's amounts are in. */
  currency: z.string(),
  /** Trade date, YYYY-MM-DD. */
  date: z.string(),
  /** Pocket flagged it as a likely duplicate of a transaction already recorded. */
  likelyDuplicate: z.boolean(),
});

export const assistantDraftSummarySchema = z.looseObject({
  importId: z.string(),
  status: assistantDraftStatusSchema,
  /** The import's depot, else the caller's only depot; null = the user picks it in review. */
  portfolioId: z.string().nullable(),
  draftCount: z.number().int(),
  likelyDuplicates: z.number().int(),
  /**
   * The drafts are transactions in the ledger (waiting in Activity, or resolved there); false
   * while they live in the import alone, and `status` then comes from the import.
   */
  materialized: z.boolean(),
  /** The one ledger row, when exactly one waits or is booked (discarded rows don't count). */
  transactionId: z.string().optional(),
  /** Web path: Activity when `materialized` (drafts filter while one waits), else the review screen. */
  reviewPath: z.string(),
  /** The first {@link ASSISTANT_DRAFT_MAX_ITEMS} drafts, in import order. */
  items: z.array(assistantDraftItemSchema).max(ASSISTANT_DRAFT_MAX_ITEMS),
});

/**
 * A draft on a replayed (stored) assistant message: the live summary, or `deleted` when the
 * import no longer exists (a discarded import that was cleared).
 */
export const assistantStoredDraftSchema = z.union([
  assistantDraftSummarySchema,
  z.looseObject({ importId: z.string(), status: z.literal("deleted") }),
]);

/** Client-only depot picker payload attached to `ask_depot` `tool_result` events. */
export const assistantDepotQuestionSchema = z.looseObject({
  portfolios: z.array(z.looseObject({ id: z.string() })),
  reason: z.string().max(200).optional(),
});

/** The chat stream's `tool_result` event payload (the SSE event name is the type). */
export const assistantToolResultEventSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  ok: z.boolean(),
  /** Only on a successful `propose_transactions` call. */
  draft: assistantDraftSummarySchema.optional(),
  /** Only on a successful `ask_depot` call when `asked` is true. */
  depotQuestion: assistantDepotQuestionSchema.optional(),
});

/** `GET /assistant/conversations/:id`. */
export const assistantConversationResponseSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  scope: z.string().nullable(),
  updatedAt: z.union([z.string(), z.date()]),
  messages: z.array(
    z.looseObject({
      role: z.enum(["user", "assistant"]),
      content: z.string(),
      /** Assistant messages whose turn proposed drafts only. */
      drafts: z.array(assistantStoredDraftSchema).optional(),
    }),
  ),
});

export type AssistantDepotQuestion = z.infer<typeof assistantDepotQuestionSchema>;
export type AssistantDraftStatus = z.infer<typeof assistantDraftStatusSchema>;
export type AssistantDraftItem = z.infer<typeof assistantDraftItemSchema>;
export type AssistantDraftSummary = z.infer<typeof assistantDraftSummarySchema>;
export type AssistantStoredDraft = z.infer<typeof assistantStoredDraftSchema>;
export type AssistantToolResultEvent = z.infer<typeof assistantToolResultEventSchema>;

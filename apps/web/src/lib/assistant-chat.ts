import { ApiError, apiErrorCode } from "@portfolio/api-client";
import type {
  AssistantAttachment,
  AssistantChatRequestMessage,
  AssistantDepotQuestion,
  AssistantEvent,
  AssistantStoredDraft,
} from "@portfolio/api-client";
import { formatScopeParam, parseCookieScope, parseScopeParam } from "@/lib/portfolio-selection";

/** Mirror the API's request caps (docs/assistant.md) so a long chat never fails with a 400. */
export const MAX_HISTORY_MESSAGES = 20;
export const MAX_MESSAGE_CHARS = 4000;

export interface ToolStep {
  id: string;
  name: string;
  status: "running" | "done" | "failed";
}

/** A file shown on a user turn. Only its name is kept here; the bytes live in the chat hook. */
export interface TurnAttachment {
  name: string;
  /** True for a turn reopened from History: the file was never stored and must be attached again. */
  reattach?: boolean;
  /** True once the turn was answered: the file was read and is no longer held or sent. */
  read?: boolean;
}

/** One piece of an assistant answer, in the order it arrived: text, draft card, or depot question. */
export type TurnPart =
  { type: "text"; text: string } | { type: "draft"; importId: string } | { type: "depotQuestion" };

export interface DepotQuestionState extends AssistantDepotQuestion {
  /** Set when the user picks a depot, or `"superseded"` when a later user message is sent. */
  answered?: { portfolioId: string; name: string } | "superseded";
}

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Documents attached to this user turn (names only; see {@link TurnAttachment}). */
  attachments?: TurnAttachment[];
  /** Text of the model turn still being generated (a preview; `message` replaces it). */
  streaming?: string;
  /** The model's latest progress note ("what I'm doing"); shown until the answer text starts. */
  progress?: string;
  /**
   * True while the last thing to arrive was a whole model message: what follows it comes at
   * once (the end of the turn, or the next tool call), so there is no wait to indicate.
   */
  settled?: boolean;
  /** Tool calls the assistant made while answering (assistant turns only). */
  steps: ToolStep[];
  /** An i18n key under `Assistant.errors` when this turn ended in a failure. */
  error?: string;
  /** True while the answer is still streaming in. */
  pending?: boolean;
  /** True when the user stopped the answer (it keeps whatever had arrived). */
  stopped?: boolean;
  /**
   * Draft imports this answer proposed (`propose_transactions`), one card each, in call order:
   * from the live `tool_result` events, or as the stored conversation replays them (with the
   * import's current status, or `deleted`). Server-built, never from the model's text.
   */
  drafts?: AssistantStoredDraft[];
  /**
   * Depot picker question from `ask_depot`, when the transaction's depot was not known.
   */
  depotQuestion?: DepotQuestionState;
  /**
   * The arrival order of a live answer's text and cards (see {@link turnParts}). Display only:
   * `content` stays the text that is sent and saved. Absent on a reopened conversation.
   */
  parts?: TurnPart[];
}

/** Add text: model messages that follow each other stay one block, one after a card starts anew. */
function withText(parts: TurnPart[] = [], text: string): TurnPart[] {
  const last = parts.at(-1);
  if (last?.type !== "text") return [...parts, { type: "text", text }];
  return [...parts.slice(0, -1), { type: "text", text: `${last.text}\n\n${text}` }];
}

/** Add a card's place; a card already placed (same import) stays where it is. */
function withDraftRef(parts: TurnPart[] = [], importId: string): TurnPart[] {
  if (parts.some((p) => p.type === "draft" && p.importId === importId)) return parts;
  return [...parts, { type: "draft", importId }];
}

/** Add a depot question's place; at most one per turn. */
function withDepotQuestionRef(parts: TurnPart[] = []): TurnPart[] {
  if (parts.some((p) => p.type === "depotQuestion")) return parts;
  return [...parts, { type: "depotQuestion" }];
}

/** Mark any unanswered depot question on earlier turns as answered (with choice or superseded). */
export function markDepotQuestionsAnswered(
  turns: ChatTurn[],
  choice?: { portfolioId: string; name: string },
): ChatTurn[] {
  return turns.map((t) =>
    t.depotQuestion && !t.depotQuestion.answered
      ? { ...t, depotQuestion: { ...t.depotQuestion, answered: choice ?? "superseded" } }
      : t,
  );
}
/** Add or replace (same import) a draft card on a turn: one card per import. */
export function withDraft(
  drafts: AssistantStoredDraft[] | undefined,
  draft: AssistantStoredDraft,
): AssistantStoredDraft[] {
  const list = drafts ?? [];
  const at = list.findIndex((d) => d.importId === draft.importId);
  if (at === -1) return [...list, draft];
  return list.map((d, i) => (i === at ? draft : d));
}

/** Every card of one import, moved to where the stored import now stands. */
export function withImportStatus(
  turns: ChatTurn[],
  importId: string,
  status: "draft" | "confirmed" | "discarded" | "deleted",
): ChatTurn[] {
  const move = (d: AssistantStoredDraft): AssistantStoredDraft => {
    if (d.importId !== importId) return d;
    if (status === "deleted") return { importId, status };
    // A card already without its summary (the import was gone) stays that way.
    return d.status === "deleted" ? d : { ...d, status };
  };
  return turns.map((t) => (t.drafts ? { ...t, drafts: t.drafts.map(move) } : t));
}

/** A stored message's drafts, one per import (the first wins its position, the last its data). */
export function storedDrafts(
  drafts: AssistantStoredDraft[] | undefined,
): AssistantStoredDraft[] | undefined {
  if (!drafts?.length) return undefined;
  return drafts.reduce<AssistantStoredDraft[]>((list, d) => withDraft(list, d), []);
}

/** The `📎 name` lines the API stores after a turn's text instead of the file (docs/assistant.md). */
const MARKER_LINE = /\n📎 ([^\n]+)/g;

/**
 * Split a stored user message into its text and the names of the files that were attached. The
 * files themselves are never stored, so each comes back flagged `reattach`.
 */
export function splitAttachmentMarkers(content: string): {
  content: string;
  attachments?: TurnAttachment[];
} {
  const names = [...content.matchAll(MARKER_LINE)].map((m) => m[1]!.trim());
  if (names.length === 0) return { content };
  return {
    content: content.replace(MARKER_LINE, ""),
    attachments: names.map((name) => ({ name, reattach: true })),
  };
}

/** A file name on one marker line: no line breaks or markup (the API's `safeName` rule), and short. */
function markerName(name: string): string {
  return (
    [...name]
      .map((c) => (c.charCodeAt(0) < 32 || '<>"'.includes(c) ? " " : c))
      .join("")
      .trim()
      .slice(0, MAX_MARKER_NAME_CHARS) || "file"
  );
}

/** Longest file name kept on a marker line: ten of them leave most of a message for its text. */
const MAX_MARKER_NAME_CHARS = 120;

/**
 * A user turn's text followed by a `📎 name` line per file. Whole lines only (a cut name would
 * read as another document), and the text gives way so the message keeps its length limit.
 */
function withAttachmentMarkers(content: string, names: string[]): string {
  const markers = names.map((name) => `\n📎 ${markerName(name)}`).join("");
  return content.slice(0, MAX_MESSAGE_CHARS - markers.length) + markers;
}

/**
 * The conversation as the API wants it: text, the last {@link MAX_HISTORY_MESSAGES}, starting
 * with a user message. A file goes out once, with the turn it was attached to: `files` holds
 * the bytes of turns that have not been answered yet (the one being sent, or one that failed).
 * A turn whose files were already read carries their names as `📎` lines instead, so the model
 * knows a document was there without being sent (and billed for) it again. Tool context is not
 * replayed. Turns that produced no text (a failed or stopped answer) are left out so they don't
 * poison the next request.
 */
export function toRequestMessages(
  turns: ChatTurn[],
  files: ReadonlyMap<string, AssistantAttachment[]> = new Map(),
): AssistantChatRequestMessage[] {
  const messages = turns
    .filter((t) => !t.pending && t.content.trim().length > 0)
    .map((t) => {
      const attached = t.role === "user" ? files.get(t.id) : undefined;
      const names = t.role === "user" && !attached?.length ? t.attachments?.map((a) => a.name) : [];
      return {
        role: t.role,
        content: names?.length
          ? withAttachmentMarkers(t.content, names)
          : t.content.slice(0, MAX_MESSAGE_CHARS),
        ...(attached?.length ? { attachments: attached } : {}),
      };
    });
  const recent = messages.slice(-MAX_HISTORY_MESSAGES);
  while (recent.length > 0 && recent[0]!.role !== "user") recent.shift();
  return recent;
}

/** Fold one stream event into the assistant turn it belongs to. */
export function applyEvent(turn: ChatTurn, event: AssistantEvent): ChatTurn {
  switch (event.type) {
    case "thinking":
      return { ...turn, settled: undefined, progress: event.text };
    case "delta":
      return {
        ...turn,
        settled: undefined,
        progress: undefined,
        streaming: (turn.streaming ?? "") + event.text,
      };
    case "message":
      // A turn with tool calls can produce several model messages; keep them as paragraphs.
      return {
        ...turn,
        settled: true,
        progress: undefined,
        streaming: undefined,
        content: turn.content ? `${turn.content}\n\n${event.text}` : event.text,
        parts: withText(turn.parts, event.text),
      };
    case "tool_call":
      return {
        ...turn,
        settled: undefined,
        steps: [...turn.steps, { id: event.id, name: event.name, status: "running" }],
      };
    case "tool_result":
      return {
        ...turn,
        settled: undefined,
        steps: turn.steps.map((s) =>
          s.id === event.id ? { ...s, status: event.ok ? "done" : "failed" } : s,
        ),
        ...(event.ok && event.draft
          ? {
              drafts: withDraft(turn.drafts, event.draft),
              parts: withDraftRef(turn.parts, event.draft.importId),
            }
          : {}),
        ...(event.ok && event.depotQuestion
          ? {
              depotQuestion: event.depotQuestion,
              parts: withDepotQuestionRef(turn.parts),
            }
          : {}),
      };
    case "error":
      return { ...turn, error: errorKey(event.error) };
    default:
      return turn; // status / done carry nothing to show
  }
}

/** The text to show for a turn: finished messages plus the one still streaming in. */
export function displayText(turn: ChatTurn): string {
  if (!turn.streaming) return turn.content;
  return turn.content ? `${turn.content}\n\n${turn.streaming}` : turn.streaming;
}

/**
 * The text blocks and draft cards of an assistant turn, top to bottom. A live turn keeps their
 * arrival order, so a later part never pushes down an earlier one (the step chips above them are
 * not parts); a reopened turn has no order: its text, then its cards.
 */
export function turnParts(turn: ChatTurn): TurnPart[] {
  if (turn.parts) return turn.streaming ? withText(turn.parts, turn.streaming) : turn.parts;
  const text = displayText(turn);
  return [
    ...(text ? [{ type: "text" as const, text }] : []),
    ...(turn.drafts ?? []).map((d) => ({ type: "draft" as const, importId: d.importId })),
    ...(turn.depotQuestion ? [{ type: "depotQuestion" as const }] : []),
  ];
}

/**
 * End of a stream: a partial turn the user stopped (or that was cut off) keeps the text that
 * had arrived, so it shows the same afterwards and is part of the history sent next.
 */
export function settleTurn(turn: ChatTurn): ChatTurn {
  if (!turn.streaming) return turn;
  return { ...turn, content: displayText(turn), parts: turnParts(turn), streaming: undefined };
}

const KNOWN_ERRORS = new Set([
  "provider_error",
  "provider_unreachable",
  "provider_bad_response",
  "provider_not_configured",
  "refused",
  "truncated",
  "too_many_tool_rounds",
  "chat_failed",
  "assistant_rate_limited",
  "chat_not_configured",
  "invalid_request",
  "attachments_disabled",
  "attachment_unsupported",
  "attachments_too_much_text",
]);

/** Refusals of a turn's documents before anything was read: the files go back to the composer. */
export const ATTACHMENT_REFUSALS: ReadonlySet<string> = new Set([
  "attachments_disabled",
  "attachment_unsupported",
  "attachments_too_much_text",
]);

/** Map a server error code to an `Assistant.errors` key; anything unexpected is `generic`. */
export function errorKey(code: string): string {
  return KNOWN_ERRORS.has(code) ? code : "generic";
}

/** Map a failure before the stream started (HTTP status) or a network error to a key. */
export function errorKeyFor(err: unknown): string {
  if (err instanceof ApiError) {
    // The api client already routes a lost session to sign-in; this is the message while it does.
    if (err.status === 401) return "unauthorized";
    if (err.status === 429) return "assistant_rate_limited";
    if (err.status === 503) return "chat_not_configured";
    if (err.status === 400) {
      const code = apiErrorCode(err);
      return code && ATTACHMENT_REFUSALS.has(code) ? code : "invalid_request";
    }
    return "chat_failed";
  }
  return "network";
}

/**
 * The scope the user is looking at, in the API's grammar (`all | p:<id> | h:<id>`): the URL's
 * `?scope=` when present (read at call time, so it is never stale), else the scope the layout
 * rendered for (the `pf` cookie encoding).
 */
export function currentScope(search: string, serverScope: string | null): string {
  const fromUrl = parseScopeParam(new URLSearchParams(search).get("scope"));
  return formatScopeParam(fromUrl ?? parseCookieScope(serverScope));
}

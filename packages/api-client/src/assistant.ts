/** In-app assistant (chat): wire types and the Server-Sent Events reader. See docs/assistant.md. */

import type {
  AssistantDepotQuestion,
  AssistantDraftSummary,
  AssistantStoredDraft,
} from "@portfolio/schema";

export type {
  AssistantDepotQuestion,
  AssistantDraftItem,
  AssistantDraftStatus,
  AssistantDraftSummary,
  AssistantStoredDraft,
} from "@portfolio/schema";

export interface AssistantStatus {
  available: boolean;
  /** Provider id (`claude`, `openrouter`, `ollama`, `openai-compatible`, …), or null when chat is unavailable. */
  provider: string | null;
  label: string | null;
  /** True when data never leaves the user's own infrastructure. */
  local: boolean;
  /** The user opted in to keeping conversations (and this credential may write them). */
  saveHistory?: boolean;
  /**
   * Attaching documents to a chat: `enabled` = the user opted in (`optedIn`) AND this credential may write.
   * `images` is per model ("maybe" = the provider doesn't say); `pdf` = native PDF input (without
   * it a PDF is sent as extracted text).
   */
  attachments?: AssistantAttachmentCapability;
}

export interface AssistantAttachmentCapability {
  enabled: boolean;
  /** The user's preference alone (`enabled` also needs a write-scoped credential). */
  optedIn: boolean;
  images: "yes" | "maybe" | "no";
  pdf: boolean;
}

/** The types a chat accepts, and the limits (the API refuses anything else, see docs/assistant.md). */
export const ASSISTANT_ATTACHMENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
] as const;
/** Per message: a file is sent once, with the message it was attached to. */
export const ASSISTANT_MAX_ATTACHMENTS = 10;
export const ASSISTANT_MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
/** All files of one message together. */
export const ASSISTANT_MAX_ATTACHMENTS_TOTAL_BYTES = 18 * 1024 * 1024;

/** A document on a user turn. `data` is base64. Sent with the request, never stored server-side. */
export interface AssistantAttachment {
  name: string;
  mediaType: (typeof ASSISTANT_ATTACHMENT_TYPES)[number];
  data: string;
}

export interface AssistantConversationSummary {
  id: string;
  title: string;
  scope: string | null;
  updatedAt: string;
  messageCount: number;
}

export interface AssistantConversation {
  id: string;
  title: string;
  scope: string | null;
  updatedAt: string;
  messages: AssistantStoredMessage[];
}

/**
 * A replayed message. An assistant message whose turn proposed drafts carries `drafts`, rebuilt
 * from the imports as they are now: `status` is `draft` | `confirmed` | `discarded`, or
 * `deleted` when the import no longer exists.
 */
export interface AssistantStoredMessage extends AssistantChatMessage {
  drafts?: AssistantStoredDraft[];
}

export interface AssistantChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** A request message: a user turn may carry attachments (opt-in; ≤ 3 across the conversation). */
export interface AssistantChatRequestMessage extends AssistantChatMessage {
  attachments?: AssistantAttachment[];
}

export interface AssistantChatRequest {
  /** Must start and end with a user message (≤ 20 messages, ≤ 4000 chars each). */
  messages: AssistantChatRequestMessage[];
  /** `all`, `p:<portfolio id>` or `h:<holder id>` — what the user is currently viewing. */
  scope?: string;
  /** Append the turn to this stored conversation (history on); omit to start a new one. */
  conversationId?: string;
}

/**
 * One event of the chat stream. Within a model turn all `tool_call`s come first (in call
 * order), then the `tool_result`s in the same order; pair them by `id`. `thinking` is a short
 * progress note (what the model is doing; show it while waiting, never as the answer). `delta` is a text
 * fragment of the turn being generated; `message` is that turn's complete text and marks it
 * finished (it supersedes the deltas, which are only a preview). `error` ends the stream;
 * `done` is the normal end.
 */
export type AssistantEvent =
  | { type: "status"; provider: string; local: boolean }
  | { type: "tool_call"; id: string; name: string; input: unknown }
  | {
      type: "tool_result";
      id: string;
      name: string;
      ok: boolean;
      /** Only after a successful `propose_transactions`: the draft card (≤ 10 items). */
      draft?: AssistantDraftSummary;
      /** Only after a successful `ask_depot` when `asked` is true: the depot picker card. */
      depotQuestion?: AssistantDepotQuestion;
    }
  | { type: "thinking"; text: string }
  | { type: "delta"; text: string }
  | { type: "message"; text: string }
  | { type: "conversation"; id: string; saved: boolean }
  | { type: "error"; error: string; status?: number }
  | { type: "done"; rounds: number };

/** A frame with no delimiter must not grow without bound (the server never sends one this big).
 *  Measured in UTF-16 code units (`string.length`), which is plenty for the threat model. */
const MAX_FRAME_CHARS = 1_000_000;

const EVENT_TYPES = new Set<AssistantEvent["type"]>([
  "status",
  "tool_call",
  "tool_result",
  "thinking",
  "delta",
  "message",
  "conversation",
  "error",
  "done",
]);

/** Parse one SSE frame (the text between blank lines); null for comments and unknown events. */
function parseFrame(frame: string): AssistantEvent | null {
  let event = "message";
  const data: string[] = [];
  for (const line of frame.split(/\r?\n/)) {
    if (!line || line.startsWith(":")) continue; // keep-alive / comment
    const i = line.indexOf(":");
    const field = i === -1 ? line : line.slice(0, i);
    const value = i === -1 ? "" : line.slice(i + 1).replace(/^ /, "");
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  if (data.length === 0 || !EVENT_TYPES.has(event as AssistantEvent["type"])) return null;
  try {
    const payload = JSON.parse(data.join("\n")) as Record<string, unknown>;
    // `type` last: the SSE event name decides, whatever the payload carries.
    return { ...payload, type: event } as AssistantEvent;
  } catch {
    return null; // a malformed frame must not kill the stream
  }
}

/**
 * Read an assistant SSE body into typed events. Handles frames split across chunks (also in
 * the middle of a multi-byte character), CRLF line endings, keep-alive comments, a final
 * frame without a trailing blank line, and ignores unknown event types (forward-compatible).
 * Stops reading (and cancels the body) when the consumer stops iterating.
 */
export async function* parseAssistantStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<AssistantEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      if (buffer.length > MAX_FRAME_CHARS) throw new Error("assistant_stream_frame_too_large");
      for (const frame of frames) {
        const event = parseFrame(frame);
        if (event) yield event;
      }
      if (done) break;
    }
    const last = parseFrame(buffer);
    if (last) yield last;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

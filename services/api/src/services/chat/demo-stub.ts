import { ChatProviderError } from "./types.js";
import type { ChatMessage, ChatProvider, ChatRequest, ChatResult } from "./types.js";

/**
 * A scripted chat provider for the visual demo: no network, no key, no randomness. It exists so
 * `make visual-check` can render the assistant panel in every state, and is reachable only through
 * `demoChatProviderFromEnv`, which refuses to run against anything but an embedded PGlite database.
 *
 * Questions (the text of the last user message) pick a script:
 *  - OVERVIEW_QUESTION: a progress note, one real `get_net_worth` call, then a fixed answer.
 *  - HOLD_QUESTION: a progress note, then it waits until the client aborts, so a scene can capture
 *    the panel mid-answer. It never answers.
 *  - a message ending in DRAFT_EXAMPLE (the add intro's first example chip, optionally after a
 *    "Record this in <depot>: " starter): `list_portfolios`, then `propose_transactions` for the
 *    depot named by that starter or the context pin (`contextPortfolioId`) with one fixed buy,
 *    then DRAFT_ANSWER. It writes a real draft import (the same one every time: an identical
 *    proposal is deduplicated), so the chat shows the draft card.
 *  - LONG_DRAFT_QUESTION: `propose_transactions` with three fixed buys whose names are over 30
 *    characters (no ticker/ISIN, so the compact list renders the name), then LONG_DRAFT_ANSWER.
 *  - anything else: a fixed short answer.
 */
export const OVERVIEW_QUESTION = "How is my portfolio doing?";
export const HOLD_QUESTION = "What is driving my gains?";
export const DRAFT_EXAMPLE = "Bought 10 VWCE at €128.44 today";
export const DRAFT_ANSWER =
  "I read one buy and saved it as a draft. Nothing is added until you review it.";
export const LONG_DRAFT_QUESTION = "Record a batch of long-named funds";
export const LONG_DRAFT_ANSWER =
  "I read three buys and saved them as drafts. Nothing is added until you review them.";
export const ASK_DEPOT_QUESTION = "Bought 10 VWCE at €128.44 — which depot?";
export const ASK_DEPOT_ANSWER = "Please pick the depot where I should record this transaction.";

/** The one trade the draft script proposes (fixed, so every run proposes the same draft). */
export const DRAFT_TRADE = {
  assetClass: "etf",
  action: "buy",
  ticker: "VWCE",
  isin: "IE00BK5BQT80",
  name: "Vanguard FTSE All-World",
  quantity: "10",
  price: "128.44",
  fees: "1",
  total: "1285.40",
  currency: "EUR",
  executedAt: "2026-10-14",
} as const;

/**
 * Three fixed buys without tickers or ISINs so the compact draft card renders their long names,
 * exercising truncation on phone viewports.
 */
export const LONG_DRAFT_TRADES = [
  {
    assetClass: "etf",
    action: "buy",
    name: "Vanguard FTSE All-World UCITS ETF Accumulating",
    quantity: "5",
    price: "128.44",
    fees: "1",
    total: "643.20",
    currency: "EUR",
    executedAt: "2026-10-14",
  },
  {
    assetClass: "etf",
    action: "buy",
    name: "iShares Core MSCI World UCITS ETF USD Accumulating",
    quantity: "8",
    price: "96.20",
    fees: "1",
    total: "770.60",
    currency: "EUR",
    executedAt: "2026-10-13",
  },
  {
    assetClass: "etf",
    action: "buy",
    name: "SPDR MSCI Emerging Markets Small Cap UCITS ETF",
    quantity: "12",
    price: "84.10",
    fees: "1",
    total: "1010.20",
    currency: "EUR",
    executedAt: "2026-10-12",
  },
] as const;

export const STUB_THINKING_NOTE = "Looking at your net worth and what changed this year.";
export const STUB_ANSWER =
  "Your portfolio is **up** over the period, driven mostly by your equity holdings.\n\n" +
  "- Gains are measured *vs cost of holdings*.\n" +
  "- Cash is shown separately.\n\n" +
  "This is a demo answer: nothing here comes from a model.";

/**
 * Legacy starter prefix when a message still begins with `"Record this in <depot>: …"` or
 * `"Record this in <depot> — paste the text or attach a statement: …"`. A depot name may itself
 * contain `" — "`, so only that exact suffix is stripped.
 */
function starterDepot(question: string): string | null {
  return (
    /^Record this in (.+?)(?: — paste the text or attach a statement)?: /.exec(question)?.[1] ??
    null
  );
}

/** The id of the portfolio named `name` in a `list_portfolios` result, if any. */
function portfolioIdByName(content: string, name: string | null): string | undefined {
  try {
    const list = JSON.parse(content) as { id?: unknown; name?: unknown }[];
    const hit = Array.isArray(list) ? list.find((p) => p.name === name) : undefined;
    return typeof hit?.id === "string" ? hit.id : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The portfolio id in the request context ("- The user is currently viewing: portfolio <id>."),
 * when the conversation is pinned to one depot via the assistant's depot chip.
 */
function contextPortfolioId(context: string | undefined): string | undefined {
  return /currently viewing: portfolio ([^\s.]+)/.exec(context ?? "")?.[1];
}

function lastUserText(messages: ChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role === "user") return m.content;
  }
  return "";
}

/** How long the hold question waits for the client before giving up, like a dead upstream would. */
const DEFAULT_HOLD_MS = 120_000;

/**
 * Rejects when `signal` aborts (like a real aborted request), or after `holdMs` when nothing
 * aborts it, so a held turn can never keep a request open forever.
 */
function untilAborted(signal: AbortSignal | undefined, holdMs: number): Promise<never> {
  return new Promise((_resolve, reject) => {
    const timer = setTimeout(fail, holdMs);
    timer.unref?.();
    function fail() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", fail);
      reject(new ChatProviderError("provider_unreachable"));
    }
    if (signal?.aborted) fail();
    else signal?.addEventListener("abort", fail, { once: true });
  });
}

export function createDemoChatProvider({
  holdMs = DEFAULT_HOLD_MS,
}: { holdMs?: number } = {}): ChatProvider {
  async function run(req: ChatRequest, onThinking?: (text: string) => void): Promise<ChatResult> {
    const last = req.messages[req.messages.length - 1];
    const question = lastUserText(req.messages);
    if (last?.role === "tool") {
      const result = last.results[0];
      // The draft script's second step: propose the fixed buy for the depot the starter or context named.
      if (result?.name === "list_portfolios" && question.endsWith(DRAFT_EXAMPLE)) {
        const portfolioId =
          portfolioIdByName(result.content, starterDepot(question)) ??
          contextPortfolioId(req.context);
        return {
          text: "",
          toolCalls: [
            {
              id: "demo-call-2",
              name: "propose_transactions",
              args: { ...(portfolioId ? { portfolioId } : {}), transactions: [DRAFT_TRADE] },
            },
          ],
          stop: "tool_use",
        };
      }
      if (result?.name === "ask_depot") {
        let parsed: { asked?: boolean; portfolioId?: string } = {};
        try {
          parsed = JSON.parse(result.content) as { asked?: boolean; portfolioId?: string };
        } catch {
          // ignore
        }
        if (parsed.asked === false && parsed.portfolioId) {
          return {
            text: "",
            toolCalls: [
              {
                id: "demo-call-2",
                name: "propose_transactions",
                args: { portfolioId: parsed.portfolioId, transactions: [DRAFT_TRADE] },
              },
            ],
            stop: "tool_use",
          };
        }
        return { text: ASK_DEPOT_ANSWER, toolCalls: [], stop: "end" };
      }
      if (result?.name === "propose_transactions")
        return {
          text: question === LONG_DRAFT_QUESTION ? LONG_DRAFT_ANSWER : DRAFT_ANSWER,
          toolCalls: [],
          stop: "end",
        };
      // After the tool ran, the one thing left is the answer.
      return { text: STUB_ANSWER, toolCalls: [], stop: "end" };
    }
    if (question === ASK_DEPOT_QUESTION) {
      return {
        text: "",
        toolCalls: [
          {
            id: "demo-call-1",
            name: "ask_depot",
            args: { reason: "Needed to save the draft in the right depot." },
          },
        ],
        stop: "tool_use",
      };
    }
    if (
      question.startsWith("Use ") &&
      req.messages.some((m) => m.role === "user" && m.content === ASK_DEPOT_QUESTION)
    ) {
      const portfolioId = contextPortfolioId(req.context);
      return {
        text: "",
        toolCalls: [
          {
            id: "demo-call-2",
            name: "propose_transactions",
            args: { ...(portfolioId ? { portfolioId } : {}), transactions: [DRAFT_TRADE] },
          },
        ],
        stop: "tool_use",
      };
    }
    if (question === LONG_DRAFT_QUESTION) {
      return {
        text: "",
        toolCalls: [
          {
            id: "demo-call-1",
            name: "propose_transactions",
            args: { transactions: [...LONG_DRAFT_TRADES] },
          },
        ],
        stop: "tool_use",
      };
    }
    if (question.endsWith(DRAFT_EXAMPLE)) {
      return {
        text: "",
        toolCalls: [{ id: "demo-call-1", name: "list_portfolios", args: {} }],
        stop: "tool_use",
      };
    }

    if (question === HOLD_QUESTION) {
      onThinking?.(STUB_THINKING_NOTE);
      return untilAborted(req.signal, holdMs);
    }
    if (question === OVERVIEW_QUESTION) {
      onThinking?.(STUB_THINKING_NOTE);
      return {
        text: "",
        toolCalls: [{ id: "demo-call-1", name: "get_net_worth", args: {} }],
        stop: "tool_use",
      };
    }
    return { text: STUB_ANSWER, toolCalls: [], stop: "end" };
  }

  return {
    name: "demo",
    label: "Demo",
    local: true,
    isConfigured: () => true,
    // Reads everything (and ignores it), so the attachment UI can be shown in the visual checks.
    attachmentSupport: async () => ({ images: "yes", pdf: true }),
    complete: (req) => run(req),
    async stream(req, onDelta, _log, onThinking) {
      const result = await run(req, onThinking);
      if (result.text) onDelta(result.text);
      return result;
    },
  };
}

/**
 * The stub when `DEMO_CHAT_STUB=1`, else null (the normal provider resolution applies). Throws when
 * the flag is set against a database that is not an embedded `pglite://` one, so a stray variable
 * on a real deployment fails loudly at startup instead of answering with scripted text.
 */
export function demoChatProviderFromEnv(
  env: Record<string, string | undefined> = process.env,
): ChatProvider | null {
  if (env.DEMO_CHAT_STUB !== "1") return null;
  if (!env.DATABASE_URL?.startsWith("pglite://")) {
    throw new Error("DEMO_CHAT_STUB is only allowed with an embedded pglite:// DATABASE_URL");
  }
  return createDemoChatProvider();
}

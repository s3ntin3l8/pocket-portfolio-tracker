import {
  acceptedContent,
  CLIENT_CAPABILITIES_META_KEY,
  inputRequired,
  inputResponse,
  PROTOCOL_VERSION_META_KEY,
} from "@modelcontextprotocol/server";
import type { ApiClient } from "@portfolio/api-client";

/** The `inputResponses` key of the portfolio question. */
export const PORTFOLIO_INPUT = "portfolio";
/** The first revision where a tool can return `input_required` (multi-round-trip elicitation). */
const MRTR_SINCE = "2026-07-28";

/** The parts of a tool call's `ctx.mcpReq` used here. */
export interface ElicitRequest {
  /** The per-request `_meta` envelope; the SDK types it as `{}`, so it is read by key here. */
  envelope?: Record<string, unknown>;
  inputResponses?: Record<string, unknown>;
}

/**
 * Whether this request's client declared form-mode elicitation (`{}` means form only) on a
 * 2026-07-28+ request. The SDK lifts the capabilities key out of `_meta` in either era, but a
 * 2025-era request cannot take an `input_required` answer (the SDK turns it into a tool error),
 * so the protocol version decides first.
 */
export function canElicitForm(req: ElicitRequest): boolean {
  const version = req.envelope?.[PROTOCOL_VERSION_META_KEY];
  // ISO dates compare as strings.
  if (typeof version !== "string" || version < MRTR_SINCE) return false;
  const caps = req.envelope?.[CLIENT_CAPABILITIES_META_KEY] as
    { elicitation?: { form?: unknown; url?: unknown } } | undefined;
  const elicitation = caps?.elicitation;
  if (!elicitation || typeof elicitation !== "object") return false;
  return "form" in elicitation || Object.keys(elicitation).length === 0;
}

export type PortfolioPick =
  /** Go on with the arguments as given (nothing to ask, or the user declined to pick). */
  | { kind: "proceed" }
  /** The user's answer, as sent (untrusted): it still has to pass the tool's own input schema. */
  | { kind: "chosen"; portfolioId: unknown }
  /** The user cancelled: create nothing. */
  | { kind: "cancelled" }
  /** Ask first: return this result; the client retries the call with the answer. */
  | { kind: "ask"; result: ReturnType<typeof inputRequired> };

/**
 * Decide whether `propose_transactions` should ask which portfolio a draft is for. Asks only when
 * the call names none, the client can show a form, and the user has two or more portfolios (with
 * one, the API already assigns it). The answer is not trusted: the caller re-validates the id
 * with the tool's input schema, and the API checks it belongs to the caller.
 */
export async function pickPortfolio(
  client: ApiClient,
  args: { portfolioId?: unknown },
  req: ElicitRequest,
): Promise<PortfolioPick> {
  if (args.portfolioId !== undefined || !canElicitForm(req)) return { kind: "proceed" };

  const answer = inputResponse(req.inputResponses, PORTFOLIO_INPUT);
  if (answer.kind === "elicit") {
    if (answer.action === "cancel") return { kind: "cancelled" };
    if (answer.action === "decline") return { kind: "proceed" };
    // Every accept is validated by the caller, malformed or not: an answer the form never
    // offered is refused rather than read as "no portfolio".
    const content = acceptedContent<{ portfolioId?: unknown }>(req.inputResponses, PORTFOLIO_INPUT);
    return { kind: "chosen", portfolioId: content?.portfolioId };
  }

  let portfolios: Awaited<ReturnType<ApiClient["listPortfolios"]>>;
  try {
    portfolios = await client.listPortfolios();
  } catch {
    // Can't list (rate limit, outage): don't block the draft on a question; behave as before.
    return { kind: "proceed" };
  }
  if (portfolios.length < 2) return { kind: "proceed" };

  return {
    kind: "ask",
    result: inputRequired({
      inputRequests: {
        [PORTFOLIO_INPUT]: inputRequired.elicit({
          message:
            "Which portfolio are these transactions for? They become a draft you still review " +
            "and confirm in Pocket.",
          requestedSchema: {
            type: "object",
            properties: {
              portfolioId: {
                type: "string",
                title: "Portfolio",
                // Only what list_portfolios already shows the model: name and broker.
                oneOf: portfolios.map((p) => ({
                  const: p.id,
                  title: p.brokerage ? `${p.name} (${p.brokerage})` : p.name,
                })),
              },
            },
            required: ["portfolioId"],
          },
        }),
      },
    }),
  };
}

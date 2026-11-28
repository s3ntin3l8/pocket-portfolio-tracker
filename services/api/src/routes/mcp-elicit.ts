import { acceptedContent, inputRequired, inputResponse } from "@modelcontextprotocol/server";
import type { ApiClient } from "@portfolio/api-client";

/** The `inputResponses` key of the portfolio question. */
export const PORTFOLIO_INPUT = "portfolio";
const CLIENT_CAPABILITIES = "io.modelcontextprotocol/clientCapabilities";
const PROTOCOL_VERSION = "io.modelcontextprotocol/protocolVersion";
/** The first revision where a tool can return `input_required` (multi-round-trip elicitation). */
const MRTR_SINCE = "2026-07-28";

/** What a tool handler's context carries for one 2026-07-28 request (the parts used here). */
export interface ElicitContext {
  mcpReq: {
    envelope?: Record<string, unknown>;
    inputResponses?: Record<string, unknown>;
  };
}

/**
 * Whether this request's client declared form-mode elicitation (`{}` means form only) on a
 * 2026-07-28+ request. The SDK lifts the capabilities key out of `_meta` in either era, but a
 * 2025-era request cannot take an `input_required` answer (the SDK turns it into a tool error),
 * so the protocol version decides first.
 */
export function canElicitForm(ctx: ElicitContext): boolean {
  const version = ctx.mcpReq.envelope?.[PROTOCOL_VERSION];
  // ISO dates compare as strings.
  if (typeof version !== "string" || version < MRTR_SINCE) return false;
  const caps = ctx.mcpReq.envelope?.[CLIENT_CAPABILITIES] as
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
  ctx: ElicitContext,
): Promise<PortfolioPick> {
  if (args.portfolioId !== undefined || !canElicitForm(ctx)) return { kind: "proceed" };

  const answer = inputResponse(ctx.mcpReq.inputResponses, PORTFOLIO_INPUT);
  if (answer.kind === "elicit") {
    if (answer.action === "cancel") return { kind: "cancelled" };
    if (answer.action === "decline") return { kind: "proceed" };
    // Every accept is validated by the caller, malformed or not: an answer the form never
    // offered is refused rather than read as "no portfolio".
    const content = acceptedContent<{ portfolioId?: unknown }>(
      ctx.mcpReq.inputResponses,
      PORTFOLIO_INPUT,
    );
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

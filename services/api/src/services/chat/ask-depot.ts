import { ApiError, apiErrorCode, type ApiClient } from "@portfolio/api-client";
import { scrubText, type AiTool } from "@portfolio/ai-tools";
import type { AssistantDepotQuestion } from "@portfolio/schema";
import { z } from "zod";

export const ASK_DEPOT_TOOL = "ask_depot";
export const ASK_DEPOT_MAX_REASON_CHARS = 200;

/**
 * Chat-only tool offered when `canWrite` is true. Reads the caller's depots through the same
 * owner-scoped `ApiClient` as the other tools and returns `{ asked: true, count }` (which causes
 * `resultDetail` to attach `depotQuestion`), or `{ asked: false, portfolioId }` when the caller
 * has exactly one depot so the model proceeds without asking.
 */
export function createAskDepotTool(client: ApiClient): AiTool {
  return {
    name: ASK_DEPOT_TOOL,
    title: "Ask which depot",
    description:
      "Ask the user which depot to record transactions in when the depot is not known from the " +
      "scope on screen, the message or an attached document. Shows a depot picker in the UI and " +
      "returns { asked: true, count }, or { asked: false, portfolioId } when the user has only " +
      "one depot (proceed without asking).",
    inputSchema: z.object({
      reason: z
        .string()
        .max(ASK_DEPOT_MAX_REASON_CHARS)
        .optional()
        .describe(
          "Short plain-text note explaining why a depot is needed (at most 200 characters).",
        ),
    }),
    handler: async () => {
      try {
        const portfolios = await client.listPortfolios();
        if (portfolios.length === 0) return { error: "no_portfolios" };
        if (portfolios.length === 1) return { asked: false, portfolioId: portfolios[0]!.id };
        return { asked: true, count: portfolios.length };
      } catch (err) {
        if (err instanceof ApiError) {
          return { error: apiErrorCode(err) ?? "request_failed", status: err.status };
        }
        return { error: "tool_failed" };
      }
    },
  };
}

/**
 * Build the client-only `depotQuestion` payload after a successful `ask_depot` call when `asked`
 * is true. Reads the caller's depots through `client` (owner-scoped, never from model input).
 */
export async function buildDepotQuestion(
  client: ApiClient,
  output: unknown,
  input?: unknown,
): Promise<AssistantDepotQuestion | null> {
  if ((output as { asked?: unknown } | null)?.asked !== true) return null;
  const portfolios = await client.listPortfolios();
  if (portfolios.length <= 1) return null;
  const rawReason = (input as { reason?: unknown } | null)?.reason;
  const reason =
    typeof rawReason === "string" && rawReason.trim()
      ? scrubText(rawReason).trim().slice(0, ASK_DEPOT_MAX_REASON_CHARS)
      : undefined;
  return {
    portfolios: portfolios.map((p) => ({ id: p.id })),
    ...(reason ? { reason } : {}),
  };
}

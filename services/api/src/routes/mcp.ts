import type { ServerResponse } from "node:http";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  createMcpHandler,
  isLegacyRequest,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { createTools, GLOSSARY, isToolError } from "@portfolio/ai-tools";
import { createApiClient, type ApiClient } from "@portfolio/api-client";
import { z } from "zod";
import { injectFetch } from "../lib/inject-fetch.js";

const GLOSSARY_URI = "pocket://glossary";

const jsonRpcError = (message: string, code = -32000) => ({
  jsonrpc: "2.0" as const,
  error: { code, message },
  id: null,
});

/** One server per request (stateless): the tools close over the caller's own client. */
function buildMcpServer(client: ApiClient, write: boolean): McpServer {
  // `instructions` is injected into the model's context by clients; the resource below is
  // the same text for clients that only surface resources on demand.
  //
  // Nothing here ever changes mid-request (one server per request), so no list-change
  // notifications are advertised: a 2026-07-28 `subscriptions/listen` then completes at once
  // instead of holding an endless event stream open on a stateless endpoint.
  const server = new McpServer(
    { name: "pocket", version: "0.1.0" },
    {
      instructions: GLOSSARY,
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
        prompts: { listChanged: false },
      },
    },
  );

  for (const tool of createTools(client, { write })) {
    const readOnly = tool.readOnly !== false;
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        // A write tool only ever creates drafts the user confirms: additive, repeatable (the same
        // content is the same import), never destructive.
        annotations: readOnly
          ? { readOnlyHint: true, openWorldHint: false }
          : {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: false,
            },
      },
      async (args: unknown) => {
        const out = await tool.handler(args);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(out) }],
          ...(isToolError(out) ? { isError: true } : {}),
        };
      },
    );
  }

  server.registerResource(
    "glossary",
    GLOSSARY_URI,
    {
      title: "Pocket glossary",
      description: "Definitions and rules for gains, the cash boundary, at-cost and FX exclusions.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: GLOSSARY }] }),
  );

  const prompt = (text: string) => ({
    messages: [{ role: "user" as const, content: { type: "text" as const, text } }],
  });
  server.registerPrompt(
    "monthly_review",
    {
      title: "Monthly review",
      description: "Summarise how the portfolio did and what changed.",
    },
    () =>
      prompt(
        "Review my portfolio for the past month. Use get_net_worth (period 1y), get_performance (1m), " +
          "get_income and get_insights. Report net worth, the change over the month, income received, " +
          "the biggest movers and any holdings valued at cost or excluded for a missing FX rate. " +
          "Name the basis of every gain you quote.",
      ),
  );
  server.registerPrompt(
    "tax_year_check",
    {
      title: "Tax-year check",
      description: "Check Freistellungsauftrag usage and realized gains for a tax year.",
      argsSchema: z.object({
        year: z
          .string()
          .regex(/^\d{4}$/)
          .optional(),
      }),
    },
    ({ year }) =>
      prompt(
        `Check my tax position${year ? ` for ${year}` : " for the current year"}. Use get_tax_summary ` +
          "and get_portfolio_summary. Report allowance used vs available per holder and depot, " +
          "realized gains, and whether the allocation across depots looks sensible (get_fsa_allocation shows " +
          "the split per depot; explain_tax_concept explains terms like Vorabpauschale). Not tax advice.",
      ),
  );
  server.registerPrompt(
    "rebalancing_plan",
    {
      title: "Rebalancing plan",
      description: "Compare allocation with targets and suggest what to adjust.",
      argsSchema: z.object({
        dimension: z.enum(["asset_class", "currency", "region", "sector"]).optional(),
      }),
    },
    ({ dimension }) =>
      prompt(
        `Compare my allocation with my targets by ${dimension ?? "asset_class"} using get_rebalancing ` +
          "and get_holdings. Show the drift per bucket and describe, without computing new figures " +
          "yourself, which buckets are over or under target. If I mention fresh cash to invest, pass it as " +
          "newCash to get_rebalancing for the buy-only split.",
      ),
  );

  return server;
}

/** The caller's credential, carried to the per-request server factory as MCP `authInfo`. */
function authInfoFor(request: FastifyRequest): AuthInfo {
  // The api-client has no other way to set Authorization: it only sends one when `getToken`
  // returns a token (injectFetch just forwards the headers it is given). Drop this and every
  // inner call is unauthenticated.
  const token = (request.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  return {
    token,
    clientId: request.userId,
    scopes: [request.user?.scope === "write" ? "write" : "read"],
  };
}

/**
 * Headers never copied between the Fastify request/reply and the SDK's `Request`/`Response`: the
 * RFC 9110 hop-by-hop set (they describe one connection) plus `content-length`, a framing header
 * Fastify recomputes for the body it actually sends.
 */
const NOT_FORWARDED = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
]);

/**
 * A signal that aborts when the client goes away: the *response's* `close` before it was fully
 * written. (The request's own `close` only means its body was read, which has happened by the
 * time a handler runs, so it can't tell a disconnect.)
 */
export function abortOnDisconnect(res: ServerResponse): AbortSignal {
  const aborted = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) aborted.abort();
  });
  return aborted.signal;
}

/**
 * Copy the SDK's `Response` into the Fastify reply. Headers Fastify plugins (helmet, cors)
 * already set stay; the SDK's own (content-type, mcp-* headers) are added on top. A body that
 * fails to read is a JSON-RPC 500 while the client is still there; once it is gone (`signal`
 * aborted) nobody is left to answer.
 */
export async function sendSdkResponse(
  reply: FastifyReply,
  res: Response,
  signal: AbortSignal,
): Promise<FastifyReply> {
  res.headers.forEach((value, name) => {
    if (!NOT_FORWARDED.has(name)) reply.header(name, value);
  });
  try {
    return reply.code(res.status).send(Buffer.from(await res.arrayBuffer()));
  } catch (err) {
    if (signal.aborted) {
      reply.log.warn({ err }, "mcp response aborted");
      return reply;
    }
    reply.log.error({ err }, "mcp response body failed");
    return reply.code(500).send(jsonRpcError("Internal server error", -32603));
  }
}

/**
 * A web `Request` for the SDK handlers; the body is Fastify's already-parsed JSON. The origin
 * is a constant (the SDK does not route on it, and a client-supplied Host could make the URL
 * unparsable); the signal aborts when the client goes away, so the SDK tears down.
 */
function toWebRequest(request: FastifyRequest, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined || NOT_FORWARDED.has(name)) continue;
    for (const v of Array.isArray(value) ? value : [value]) headers.append(name, v);
  }
  return new Request(`http://localhost${request.url}`, {
    method: request.method,
    headers,
    signal,
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
  });
}

/**
 * Remote MCP endpoint (Streamable HTTP, stateless, JSON responses). Authenticated by the
 * normal auth plugin, so a Bearer personal access token works with Claude Desktop/Code.
 * `scope: "read"` lets a read-scoped PAT use this POST: it is offered read-only tools, and
 * anything a tool calls goes back through the API (via `injectFetch`), where the read-only
 * token gate still applies. A write-scoped credential is also offered the draft-only write
 * tools (`propose_transactions`).
 *
 * Two protocol eras share one tool set: 2026-07-28 requests (per-request `_meta` envelope,
 * `server/discover`) go to the SDK's modern handler; 2025-era requests (the `initialize`
 * handshake, e.g. `mcp-remote`) to a stateless JSON-response transport, as before.
 */
export async function mcpRoute(app: FastifyInstance) {
  /** One server per request (stateless): the tools close over the caller's own client. */
  const serverFor = (authInfo: AuthInfo | undefined) => {
    const token = authInfo?.token ?? "";
    const client = createApiClient({
      baseUrl: "",
      fetch: injectFetch(app),
      getToken: () => token,
    });
    // Draft-writing tools are offered only to a write-scoped credential (a read-only PAT
    // could never use them: the API refuses its POSTs).
    return buildMcpServer(client, authInfo?.scopes.includes("write") ?? false);
  };

  const modern = createMcpHandler((ctx) => serverFor(ctx.authInfo), {
    legacy: "reject",
    responseMode: "json",
    onerror: (err) => app.log.warn({ err }, "mcp request rejected"),
  });
  app.addHook("onClose", async () => {
    await modern.close();
  });

  // Every response body is finite, so buffering it below and closing the legacy transport once
  // `handleRequest` resolves cut nothing off. Requests answer JSON (`responseMode: "json"` here,
  // `enableJsonResponse` on the legacy transport). The one SSE answer, a modern
  // `subscriptions/listen`, ends at once because the server advertises no list changes
  // (`listChanged: false`), so the stream is the ack plus a final `complete` frame. Advertising a
  // notification would make that stream endless. 2026-07-28 elicitation needs no stream: it is
  // multi-round-trip (an `input_required` result, then a retried request). A feature that emits
  // mid-call messages (progress, logging, list changes) needs a streaming path first.
  const serveLegacy = async (req: Request, body: unknown, authInfo: AuthInfo) => {
    const server = serverFor(authInfo);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      return await transport.handleRequest(req, { parsedBody: body, authInfo });
    } finally {
      await Promise.allSettled([transport.close(), server.close()]);
    }
  };

  app.post(
    "/mcp",
    { preHandler: app.authenticate, config: { scope: "read", oauthResource: true } },
    async (request, reply) => {
      const authInfo = authInfoFor(request);
      const signal = abortOnDisconnect(reply.raw);
      let res: Response;
      try {
        const req = toWebRequest(request, signal);
        res = (await isLegacyRequest(req, request.body))
          ? await serveLegacy(req, request.body, authInfo)
          : await modern.fetch(req, { parsedBody: request.body, authInfo });
      } catch (err) {
        request.log.error({ err }, "mcp request failed");
        return reply.code(500).send(jsonRpcError("Internal server error", -32603));
      }
      return sendSdkResponse(reply, res, signal);
    },
  );

  // Stateless: no server-initiated stream (GET) and no session to terminate (DELETE).
  const notAllowed = async (_req: unknown, reply: FastifyReply) =>
    reply.code(405).header("allow", "POST").send(jsonRpcError("Method not allowed."));
  app.get("/mcp", notAllowed);
  app.delete("/mcp", notAllowed);
}

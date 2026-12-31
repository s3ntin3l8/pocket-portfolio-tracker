/**
 * Remote MCP endpoint: auth (incl. read-scoped PATs, which must be able to POST it),
 * per-user isolation through the in-process client, redaction, and error flagging.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { instruments, prices } from "@portfolio/db";
import { generateKeyPair, SignJWT } from "jose";

import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

async function jwt(sub: string) {
  return new SignJWT({ email: `${sub}@example.com` })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function mintPat(owner: string, scope: "read" | "write") {
  const res = await app.inject({
    method: "POST",
    url: "/me/tokens",
    headers: auth(owner),
    payload: { name: `mcp-${scope}`, scope },
  });
  expect(res.statusCode).toBe(201);
  return res.json().token as string;
}

let nextId = 1;
function rpc(token: string | null, method: string, params: unknown = {}) {
  return app.inject({
    method: "POST",
    url: "/mcp",
    headers: {
      ...(token ? auth(token) : {}),
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    payload: { jsonrpc: "2.0", id: nextId++, method, params },
  });
}
/**
 * A 2026-07-28 request: no `initialize` handshake; every request carries the protocol
 * version, client info and capabilities in `_meta`, and the method in a header.
 */
function modernRpc(token: string | null, method: string, params: Record<string, unknown> = {}) {
  return app.inject({
    method: "POST",
    url: "/mcp",
    headers: {
      ...(token ? auth(token) : {}),
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": method,
      // The call's target (tool/prompt name, resource uri) is mirrored in a header too.
      ...(typeof (params.name ?? params.uri) === "string"
        ? { "mcp-name": String(params.name ?? params.uri) }
        : {}),
    },
    payload: {
      jsonrpc: "2.0",
      id: nextId++,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "test", version: "0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    },
  });
}
async function callTool(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await rpc(token, "tools/call", { name, arguments: args });
  expect(res.statusCode).toBe(200);
  const result = res.json().result as {
    isError?: boolean;
    content: { type: string; text: string }[];
  };
  return { isError: result.isError ?? false, data: JSON.parse(result.content[0]!.text) };
}

describe("POST /mcp", () => {
  let ownerPat: string;
  let otherPat: string;

  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
    const owner = await jwt("mcp-owner");
    const other = await jwt("mcp-other");
    ownerPat = await mintPat(owner, "read");
    otherPat = await mintPat(other, "read");

    const mk = (t: string, payload: Record<string, unknown>) =>
      app.inject({ method: "POST", url: "/portfolios", headers: auth(t), payload });
    const a = await mk(owner, {
      name: "Owner Depot",
      baseCurrency: "eur",
      accountNumber: "ACCT-SECRET-123",
      iban: "DE89370400440532013000",
    });
    expect(a.statusCode).toBe(201);
    const b = await mk(other, { name: "Other Depot", baseCurrency: "eur" });
    expect(b.statusCode).toBe(201);
  });
  afterAll(async () => {
    await app.close();
    await closeDb();
  });

  it("rejects an unauthenticated request", async () => {
    expect((await rpc(null, "tools/list")).statusCode).toBe(401);
  });

  it("is POST-only (stateless): GET and DELETE answer 405", async () => {
    for (const method of ["GET", "DELETE"] as const) {
      const res = await app.inject({ method, url: "/mcp" });
      expect(res.statusCode).toBe(405);
      expect(res.headers.allow).toBe("POST");
    }
  });

  it("lets a read-scoped PAT call the MCP POST, while other POSTs stay blocked", async () => {
    expect((await rpc(ownerPat, "tools/list")).statusCode).toBe(200);
    const blocked = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(ownerPat),
      payload: { name: "nope", baseCurrency: "eur" },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error).toBe("read_only_token");
  });

  it("initializes and carries the glossary as server instructions", async () => {
    const res = await rpc(ownerPat, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    expect(res.statusCode).toBe(200);
    const result = res.json().result;
    expect(result.serverInfo.name).toBe("pocket");
    expect(result.instructions).toMatch(/net contributed/);
  });

  it("lists read-only tools and marks the ones that can reach market-data providers", async () => {
    const tools = (await rpc(ownerPat, "tools/list")).json().result.tools as {
      name: string;
      annotations?: { readOnlyHint?: boolean; openWorldHint?: boolean };
    }[];
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "list_portfolios",
        "get_net_worth",
        "get_holdings",
        "get_fees",
        "explain_tax_concept",
        "get_fsa_allocation",
        "resolve_instrument",
        "explain_import_duplicates",
        "get_trades",
        "get_instrument",
        "get_loans",
        "get_savings_plans",
        "list_imports",
        "get_anomalies",
        "check_integrity",
      ]),
    );
    expect(tools.length).toBeGreaterThanOrEqual(16);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({
        readOnlyHint: true,
        openWorldHint: ["get_instrument", "resolve_instrument"].includes(tool.name),
      });
    }
  });

  it("serves portfolio fees to a read-scoped PAT without the portfolio name", async () => {
    const owner = await jwt("mcp-fees");
    const name = "Fees Fixture Depot";
    const portfolio = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(owner),
      payload: { name, baseCurrency: "EUR" },
    });
    expect(portfolio.statusCode).toBe(201);
    const portfolioId = portfolio.json().id as string;
    const fee = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(owner),
      payload: {
        type: "fee",
        quantity: "0",
        price: "7",
        currency: "EUR",
        executedAt: "2025-06-01T00:00:00.000Z",
      },
    });
    expect(fee.statusCode).toBe(201);
    const pat = await mintPat(owner, "read");

    const out = await callTool(pat, "get_fees", { portfolioId, year: 2025 });
    expect(out.isError).toBe(false);
    expect(out.data).toMatchObject({
      currency: "EUR",
      total: { account: "7", total: "7" },
      byYear: [{ year: 2025, account: "7", total: "7" }],
      byPortfolio: [{ portfolioId, account: "7" }],
      notIncluded: [
        "fund_ongoing_charges",
        "bid_ask_spread",
        "fx_conversion_markup",
        "costs_inside_the_price",
      ],
    });
    expect(JSON.stringify(out.data)).not.toContain(name);
  });

  it("serves instrument identity and stored daily closes through a read-scoped PAT", async () => {
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "MCP-HIST",
        name: "History fixture",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
      })
      .returning();
    const candle = { date: "2025-01-02", close: "9500.25", currency: "IDR" };
    await app.db.insert(prices).values({ instrumentId: inst.id, ...candle });

    const out = await callTool(ownerPat, "get_instrument", { instrumentId: inst.id, range: "max" });
    expect(out.isError).toBe(false);
    expect(out.data).toMatchObject({
      instrument: { id: inst.id, symbol: inst.symbol, name: inst.name },
      totalPoints: 1,
      points: [candle],
      latestClose: candle,
      historyNote: expect.stringMatching(/stored daily closes only.*sparse or empty/),
      fundamentalsNote: expect.stringMatching(/read-only/),
    });
  });

  it("serves the German tax year summary to a read-scoped token, without names", async () => {
    const owner = await jwt("mcp-tax-year");
    const post = async (url: string, payload: Record<string, unknown>) => {
      const res = await app.inject({ method: "POST", url, headers: auth(owner), payload });
      expect(res.statusCode).toBe(201);
      return res.json() as { id: string };
    };
    const holder = await post("/account-holders", { name: "Holder Secretname", type: "self" });
    await post("/portfolios", {
      name: "Secret Depot Name",
      baseCurrency: "eur",
      accountHolderId: holder.id,
      taxAllowanceAnnual: "500",
    });
    const pat = await mintPat(owner, "read");

    const tools = (await rpc(pat, "tools/list")).json().result.tools as {
      name: string;
      annotations?: { readOnlyHint?: boolean };
    }[];
    expect(tools.find((t) => t.name === "get_tax_year_summary")?.annotations?.readOnlyHint).toBe(
      true,
    );

    const out = await callTool(pat, "get_tax_year_summary", { year: 2025, holderId: holder.id });
    expect(out.isError).toBe(false);
    expect(out.data).toHaveLength(1);
    expect(out.data[0]).toMatchObject({
      holder: { id: holder.id },
      regime: "DE",
      summary: { year: 2025 },
    });
    expect(JSON.stringify(out.data)).not.toMatch(/Secretname|Secret Depot/);
  });

  it("explains a tax concept and runs the new-cash what-if through a read-scoped token", async () => {
    const tax = await callTool(ownerPat, "explain_tax_concept", { concept: "vorabpauschale" });
    expect(tax.isError).toBe(false);
    expect(tax.data).toMatchObject({ concept: "vorabpauschale", taxRegime: "DE" });
    expect(tax.data).not.toHaveProperty("caveat");

    const whatIf = await callTool(ownerPat, "get_rebalancing", {
      dimension: "asset_class",
      newCash: "250.50",
    });
    expect(whatIf.isError).toBe(false);
    expect(whatIf.data).toMatchObject({ newCash: "250.50", trades: [], fxMissingCurrencies: [] });

    // Not a positive decimal string: refused by the tool's schema, not computed.
    const bad = await rpc(ownerPat, "tools/call", {
      name: "get_rebalancing",
      arguments: { dimension: "asset_class", newCash: "-1" },
    });
    expect(bad.json().result?.isError ?? !!bad.json().error).toBe(true);
  });

  it("check_integrity runs the consistency check for the caller only, through a read-scoped token", async () => {
    const mine = await callTool(ownerPat, "check_integrity");
    expect(mine.isError).toBe(false);
    expect(mine.data).toMatchObject({ portfolioCount: 1, findingCount: 0, truncated: false });
    expect(mine.data.rulesRun.length).toBeGreaterThan(0);
    // Skips are reported (an array, not absent), and with no findings the per-rule count is empty.
    expect(Array.isArray(mine.data.abstentions)).toBe(true);
    expect(mine.data.findingsByRule).toEqual({});
    // Evidence only: nothing identifying leaks through the report.
    expect(JSON.stringify(mine.data)).not.toContain("ACCT-SECRET-123");
    expect(JSON.stringify(mine.data)).not.toContain("DE89370400440532013000");

    // Another user's check counts only their own portfolios.
    const theirs = await callTool(otherPat, "check_integrity");
    expect(theirs.data).toMatchObject({ portfolioCount: 1, findingCount: 0 });
  });

  it("explain_import_duplicates answers import_not_found for another user's import", async () => {
    const writePat = await mintPat(await jwt("mcp-owner"), "write");
    const made = await callTool(writePat, "propose_transactions", {
      transactions: [
        {
          action: "buy",
          name: "Dup Corp",
          ticker: "DUP",
          quantity: "1",
          price: "10",
          currency: "EUR",
          executedAt: "2026-04-02T00:00:00.000Z",
        },
      ],
    });
    const own = await callTool(ownerPat, "explain_import_duplicates", {
      importId: made.data.importId,
    });
    expect(own.isError).toBe(false);
    expect(own.data).toMatchObject({ draftCount: 1, flagged: [] });
    const foreign = await callTool(otherPat, "explain_import_duplicates", {
      importId: made.data.importId,
    });
    expect(foreign.isError).toBe(true);
    expect(foreign.data).toEqual({ error: "import_not_found", status: 404 });
  });

  it("offers propose_transactions only to a write-scoped token, annotated as a non-destructive write", async () => {
    const readTools = (await rpc(ownerPat, "tools/list")).json().result.tools as { name: string }[];
    expect(readTools.map((t) => t.name)).not.toContain("propose_transactions");

    const writePat = await mintPat(await jwt("mcp-owner"), "write");
    const tools = (await rpc(writePat, "tools/list")).json().result.tools as {
      name: string;
      annotations?: Record<string, boolean>;
    }[];
    const propose = tools.find((t) => t.name === "propose_transactions")!;
    expect(propose.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
    // Every other tool is still annotated read-only.
    expect(
      tools
        .filter((t) => t.name !== "propose_transactions")
        .every((t) => t.annotations?.readOnlyHint === true),
    ).toBe(true);
  });

  it("creates a draft import through the write tool, and a read token cannot call it", async () => {
    const owner = await jwt("mcp-owner");
    const writePat = await mintPat(owner, "write");
    const args = {
      transactions: [
        {
          action: "buy",
          name: "Mcp Corp",
          ticker: "MCP",
          quantity: "3",
          price: "10",
          currency: "EUR",
          executedAt: "2026-04-01T00:00:00.000Z",
        },
      ],
    };
    const depots = await app.inject({ method: "GET", url: "/portfolios", headers: auth(owner) });
    const draftsUrl = `/portfolios/${depots.json()[0].id}/transactions?status=draft&page=1`;
    const listDrafts = () => app.inject({ method: "GET", url: draftsUrl, headers: auth(owner) });
    // Primes the list cache, so the write has to drop the answer it holds.
    expect((await listDrafts()).statusCode).toBe(200);
    const made = await callTool(writePat, "propose_transactions", args);
    expect(made.isError).toBe(false);
    expect(made.data).toMatchObject({ draftCount: 1, alreadyConfirmed: false });
    // The owner's one depot is known: the draft waits in its ledger, not booked.
    expect(made.data).toMatchObject({ materialized: true });
    expect(made.data.reviewPath).toBe(
      `/transactions?scope=p:${made.data.portfolioId}&status=draft`,
    );
    expect(String(made.data.note)).toMatch(/waits in Activity.*not booked/);
    // /mcp is a read-scoped route, yet the write through it must not leave a stale list.
    expect(made.data.transactionIds).toHaveLength(1);
    const listed = await listDrafts();
    expect(listed.json().rows.map((r: { id: string }) => r.id)).toEqual(
      expect.arrayContaining(made.data.transactionIds),
    );

    // A read-only token is not even offered the tool; calling it by name is refused.
    const refused = await rpc(ownerPat, "tools/call", {
      name: "propose_transactions",
      arguments: args,
    });
    const body = refused.json();
    expect(body.error ?? body.result?.isError).toBeTruthy();
  });

  it("scopes tool data to the caller and never returns account numbers or IBANs", async () => {
    // Precondition: the secrets really are stored, so the absence below is not vacuous.
    const direct = await app.inject({ method: "GET", url: "/portfolios", headers: auth(ownerPat) });
    expect(JSON.stringify(direct.json())).toContain("ACCT-SECRET-123");
    expect(JSON.stringify(direct.json())).toContain("DE89370400440532013000");
    const mine = await callTool(ownerPat, "list_portfolios");
    expect(mine.isError).toBe(false);
    expect(mine.data.map((p: { name: string }) => p.name)).toEqual(["Owner Depot"]);
    expect(JSON.stringify(mine.data)).not.toMatch(/ACCT-SECRET|DE89370400440532013000/);
    const theirs = await callTool(otherPat, "list_portfolios");
    expect(theirs.data.map((p: { name: string }) => p.name)).toEqual(["Other Depot"]);
  });

  it("runs a derived-number tool end to end through the API", async () => {
    const nw = await callTool(ownerPat, "get_net_worth");
    expect(nw.isError).toBe(false);
    expect(nw.data).toMatchObject({ displayCurrency: expect.any(String), holdingCount: 0 });
    expect(typeof nw.data.netWorth).toBe("string");
  });

  it("flags a failing call as a sanitized tool error", async () => {
    const out = await callTool(ownerPat, "get_portfolio_summary", {
      portfolioId: "00000000-0000-0000-0000-000000000000",
    });
    expect(out.isError).toBe(true);
    expect(out.data).toMatchObject({ status: 404 });
    expect(Object.keys(out.data).sort()).toEqual(["error", "status"]);
  });

  it("can't read another user's portfolio by id", async () => {
    const list = await callTool(otherPat, "list_portfolios");
    const otherId = list.data[0].id as string;
    const out = await callTool(ownerPat, "get_portfolio_summary", { portfolioId: otherId });
    expect(out.isError).toBe(true);
    expect(out.data.status).toBe(404);
  });

  it("serves the glossary resource and the prompts", async () => {
    const res = await rpc(ownerPat, "resources/read", { uri: "pocket://glossary" });
    expect(res.json().result.contents[0].text).toMatch(/Cash boundary/);
    const prompts = (await rpc(ownerPat, "prompts/list")).json().result.prompts as {
      name: string;
    }[];
    expect(prompts.map((p) => p.name).sort()).toEqual([
      "monthly_review",
      "rebalancing_plan",
      "tax_year_check",
    ]);
    const got = await rpc(ownerPat, "prompts/get", {
      name: "tax_year_check",
      arguments: { year: "2025" },
    });
    expect(got.json().result.messages[0].content.text).toMatch(/2025/);
  });

  it("offers no skills to a 2025-era client (it keeps the prompts)", async () => {
    const init = await rpc(ownerPat, "initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    expect(
      init.json().result.capabilities.extensions?.["io.modelcontextprotocol/skills"],
    ).toBeUndefined();
    const res = await rpc(ownerPat, "skills/list");
    expect(res.json().error.code).toBe(-32601);
  });

  it("rejects invalid tool input with a protocol error, not a crash", async () => {
    const res = await rpc(ownerPat, "tools/call", {
      name: "search_transactions",
      arguments: { pageSize: 9999 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.error ?? body.result?.isError).toBeTruthy();
  });
  it("refuses an id that tries to redirect the call to another endpoint", async () => {
    const res = await rpc(ownerPat, "tools/call", {
      name: "get_portfolio_summary",
      arguments: { portfolioId: "x/../../me/tokens" },
    });
    const body = res.json();
    // Rejected at input validation: no API call is made, no token metadata comes back.
    expect(body.error ?? body.result?.isError).toBeTruthy();
    expect(JSON.stringify(body)).not.toMatch(/mcp-read|lastUsedAt/);
  });

  describe("protocol 2026-07-28", () => {
    it("answers server/discover with the capabilities and the glossary as instructions", async () => {
      const res = await modernRpc(ownerPat, "server/discover");
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toMatch(/application\/json/);
      const result = res.json().result;
      expect(result.supportedVersions).toContain("2026-07-28");
      expect(result.capabilities).toMatchObject({ tools: {}, resources: {}, prompts: {} });
      expect(result.instructions).toMatch(/net contributed/);
    });

    it("rejects an unauthenticated request before the MCP handler", async () => {
      expect((await modernRpc(null, "server/discover")).statusCode).toBe(401);
    });

    it("lists the same tools and keeps the write tool from a read-scoped token", async () => {
      const legacy = (await rpc(ownerPat, "tools/list")).json().result.tools as { name: string }[];
      const res = await modernRpc(ownerPat, "tools/list");
      expect(res.statusCode).toBe(200);
      const tools = res.json().result.tools as {
        name: string;
        annotations?: { readOnlyHint?: boolean };
      }[];
      expect(tools.map((t) => t.name)).toEqual(legacy.map((t) => t.name));
      expect(tools.map((t) => t.name)).not.toContain("propose_transactions");
      expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);

      const writePat = await mintPat(await jwt("mcp-owner"), "write");
      const writeTools = (await modernRpc(writePat, "tools/list")).json().result.tools as {
        name: string;
      }[];
      expect(writeTools.map((t) => t.name)).toContain("propose_transactions");
    });

    it("calls a tool scoped to the caller", async () => {
      const res = await modernRpc(ownerPat, "tools/call", {
        name: "list_portfolios",
        arguments: {},
      });
      expect(res.statusCode).toBe(200);
      const result = res.json().result as { isError?: boolean; content: { text: string }[] };
      expect(result.isError ?? false).toBe(false);
      const names = (JSON.parse(result.content[0]!.text) as { name: string }[]).map((p) => p.name);
      expect(names).toEqual(["Owner Depot"]);
      expect(result.content[0]!.text).not.toMatch(/ACCT-SECRET|DE89370400440532013000/);
    });

    it("advertises no list changes, so subscriptions/listen completes instead of streaming forever", async () => {
      const discover = (await modernRpc(ownerPat, "server/discover")).json().result;
      expect(discover.capabilities.tools.listChanged).toBe(false);
      expect(discover.capabilities.resources.listChanged).toBe(false);
      expect(discover.capabilities.prompts.listChanged).toBe(false);
      // Would hang the test (and pin a subscription slot) if the stream stayed open.
      const listen = await modernRpc(ownerPat, "subscriptions/listen", {
        notifications: { toolsListChanged: true },
      });
      expect(listen.statusCode).toBe(200);
      // The SDK always serves listen over SSE, but the stream now ends with its final result.
      expect(listen.body).toMatch(/"resultType":"complete"/);
    }, 10_000);

    it("publishes the playbooks as skills (io.modelcontextprotocol/skills)", async () => {
      const discover = (await modernRpc(ownerPat, "server/discover")).json().result;
      expect(discover.capabilities.extensions).toHaveProperty("io.modelcontextprotocol/skills");

      const list = await modernRpc(ownerPat, "skills/list");
      expect(list.statusCode).toBe(200);
      const skills = list.json().result.skills as {
        uri: string;
        frontmatter: { name: string; description: string };
      }[];
      expect(skills.map((k) => k.frontmatter.name).sort()).toEqual([
        "import-from-text",
        "monthly-review",
        "rebalancing-plan",
        "tax-year-check",
      ]);
      const monthly = skills.find((k) => k.frontmatter.name === "monthly-review")!;
      expect(monthly.uri).toBe("skill://monthly-review/SKILL.md");

      const got = await modernRpc(ownerPat, "skills/get", { uri: monthly.uri });
      expect(got.json().result.skill.frontmatter.name).toBe("monthly-review");

      const md = await modernRpc(ownerPat, "resources/read", { uri: monthly.uri });
      const text = md.json().result.contents[0].text as string;
      expect(text).toMatch(/^---\nname: monthly-review\n/);
      expect(text).toMatch(/get_net_worth/);
      expect(text).toMatch(/net contributed/);
    });

    it("answers an unknown skill with invalid params", async () => {
      const res = await modernRpc(ownerPat, "skills/get", { uri: "skill://nope/SKILL.md" });
      expect(res.json().error.code).toBe(-32602);
    });

    it("serves the glossary resource and the prompts", async () => {
      const read = await modernRpc(ownerPat, "resources/read", { uri: "pocket://glossary" });
      expect(read.json().result.contents[0].text).toMatch(/net contributed/);
      const prompts = (await modernRpc(ownerPat, "prompts/list")).json().result.prompts as {
        name: string;
      }[];
      expect(prompts.map((p) => p.name).sort()).toEqual([
        "monthly_review",
        "rebalancing_plan",
        "tax_year_check",
      ]);
    });
  });
});

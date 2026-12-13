/**
 * `propose_transactions` over MCP 2026-07-28: when no portfolio is named, a client that can show
 * a form is asked which portfolio the draft is for (form-mode elicitation, multi-round-trip).
 * Accept assigns it, decline keeps today's unassigned draft, cancel creates nothing.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { screenshotImports } from "@portfolio/db";
import { eq } from "drizzle-orm";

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
async function makePortfolio(owner: string, name: string) {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(owner),
    payload: { name, baseCurrency: "eur", brokerage: "Test Broker" },
  });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}

const FORM = { elicitation: { form: {} } };
let nextId = 1;
/** A 2026-07-28 `tools/call` (optionally a retry carrying `inputResponses`). */
function callModern(
  token: string,
  args: Record<string, unknown>,
  opts: { caps?: Record<string, unknown>; inputResponses?: Record<string, unknown> } = {},
) {
  return app.inject({
    method: "POST",
    url: "/mcp",
    headers: {
      ...auth(token),
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/call",
      "mcp-name": "propose_transactions",
    },
    payload: {
      jsonrpc: "2.0",
      id: nextId++,
      method: "tools/call",
      params: {
        name: "propose_transactions",
        arguments: args,
        ...(opts.inputResponses ? { inputResponses: opts.inputResponses } : {}),
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "test", version: "0" },
          "io.modelcontextprotocol/clientCapabilities": opts.caps ?? FORM,
        },
      },
    },
  });
}
/** A 2025-era `tools/call` (no envelope, no elicitation). */
function callLegacy(token: string, args: Record<string, unknown>) {
  return app.inject({
    method: "POST",
    url: "/mcp",
    headers: {
      ...auth(token),
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    payload: {
      jsonrpc: "2.0",
      id: nextId++,
      method: "tools/call",
      params: { name: "propose_transactions", arguments: args },
    },
  });
}
const toolOutput = (res: { json: () => unknown }) => {
  const result = (res.json() as { result: { content: { text: string }[]; isError?: boolean } })
    .result;
  return { isError: result.isError ?? false, data: JSON.parse(result.content[0]!.text) };
};

/** Each proposal differs (by quantity), so none is deduplicated into an earlier one. */
let qty = 1;
const proposal = () => ({
  transactions: [
    {
      action: "buy",
      name: "Elicit Corp",
      ticker: "ELC",
      quantity: String(qty++),
      price: "10",
      currency: "EUR",
      executedAt: "2026-04-01T00:00:00.000Z",
    },
  ],
});

describe("propose_transactions asks which portfolio (2026-07-28 elicitation)", () => {
  let owner: string;
  let ownerId: string;
  let writePat: string;
  let depotA: string;
  let depotB: string;
  const importCount = async () =>
    (await app.db.select().from(screenshotImports).where(eq(screenshotImports.userId, ownerId)))
      .length;

  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
    owner = await jwt("mcp-elicit-owner");
    writePat = await mintPat(owner, "write");
    depotA = await makePortfolio(owner, "Depot A");
    depotB = await makePortfolio(owner, "Depot B");
    ownerId = (await app.inject({ method: "GET", url: "/me", headers: auth(owner) })).json().id;
  });
  afterAll(async () => {
    await app.close();
    await closeDb();
  });

  it("asks first, with the caller's portfolios as titled options, and writes nothing yet", async () => {
    const before = await importCount();
    const res = await callModern(writePat, proposal());
    expect(res.statusCode).toBe(200);
    const result = res.json().result;
    expect(result.resultType).toBe("input_required");
    const ask = result.inputRequests.portfolio;
    expect(ask.method).toBe("elicitation/create");
    const field = ask.params.requestedSchema.properties.portfolioId;
    expect(field.oneOf).toEqual(
      expect.arrayContaining([
        { const: depotA, title: "Depot A (Test Broker)" },
        { const: depotB, title: "Depot B (Test Broker)" },
      ]),
    );
    expect(await importCount()).toBe(before);
  });

  it("accept: the draft is assigned to the chosen portfolio", async () => {
    const args = proposal();
    const res = await callModern(writePat, args, {
      inputResponses: { portfolio: { action: "accept", content: { portfolioId: depotB } } },
    });
    const out = toolOutput(res);
    expect(out.isError).toBe(false);
    expect(out.data.portfolioId).toBe(depotB);
    const [imp] = await app.db
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, out.data.importId));
    expect(imp!.portfolioId).toBe(depotB);
    // The depot is known, so the drafts are written there (still unconfirmed).
    expect(out.data).toMatchObject({ materialized: true });
    expect(out.data.transactionIds).toHaveLength(1);
  });

  it("decline: an unassigned draft, as before", async () => {
    const res = await callModern(writePat, proposal(), {
      inputResponses: { portfolio: { action: "decline" } },
    });
    const out = toolOutput(res);
    expect(out.isError).toBe(false);
    expect(out.data.portfolioId).toBeNull();
  });

  it("cancel: nothing is created", async () => {
    const before = await importCount();
    const res = await callModern(writePat, proposal(), {
      inputResponses: { portfolio: { action: "cancel" } },
    });
    const out = toolOutput(res);
    expect(out.isError).toBe(true);
    expect(out.data).toMatchObject({ cancelled: true });
    expect(await importCount()).toBe(before);
  });

  it("refuses another user's portfolio smuggled in as the answer", async () => {
    const stranger = await jwt("mcp-elicit-stranger");
    const foreign = await makePortfolio(stranger, "Not yours");
    const before = await importCount();
    const res = await callModern(writePat, proposal(), {
      inputResponses: { portfolio: { action: "accept", content: { portfolioId: foreign } } },
    });
    const out = toolOutput(res);
    expect(out.isError).toBe(true);
    expect(out.data.status).toBe(404);
    expect(await importCount()).toBe(before);
  });

  it("refuses an answer that is not a portfolio id, without calling the API", async () => {
    const before = await importCount();
    const res = await callModern(writePat, proposal(), {
      inputResponses: {
        portfolio: { action: "accept", content: { portfolioId: "x/../../me/tokens" } },
      },
    });
    const out = toolOutput(res);
    expect(out.isError).toBe(true);
    expect(out.data.error).toBe("invalid_portfolio_choice");
    expect(await importCount()).toBe(before);
  });

  it("refuses a malformed accept instead of creating an unassigned draft", async () => {
    const before = await importCount();
    for (const answer of [
      { action: "accept", content: { portfolioId: 42 } },
      { action: "accept", content: {} },
      { action: "accept" },
    ]) {
      const out = toolOutput(
        await callModern(writePat, proposal(), { inputResponses: { portfolio: answer } }),
      );
      expect(out.isError).toBe(true);
      expect(out.data.error).toBe("invalid_portfolio_choice");
    }
    expect(await importCount()).toBe(before);
  });

  it("does not ask when the call names a portfolio", async () => {
    const out = toolOutput(await callModern(writePat, { ...proposal(), portfolioId: depotA }));
    expect(out.data.portfolioId).toBe(depotA);
  });

  it("does not ask a client without form elicitation (or a URL-only one)", async () => {
    for (const caps of [{}, { elicitation: { url: {} } }]) {
      const out = toolOutput(await callModern(writePat, proposal(), { caps }));
      expect(out.isError).toBe(false);
      expect(out.data.portfolioId).toBeNull();
    }
  });

  it("does not ask a 2025-era client", async () => {
    const res = await callLegacy(writePat, proposal());
    const out = toolOutput(res);
    expect(out.isError).toBe(false);
    expect(out.data.portfolioId).toBeNull();
  });

  it("does not ask a 2025-era request that still carries the capabilities key in _meta", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        ...auth(writePat),
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: nextId++,
        method: "tools/call",
        params: {
          name: "propose_transactions",
          arguments: proposal(),
          _meta: { "io.modelcontextprotocol/clientCapabilities": { elicitation: {} } },
        },
      },
    });
    const out = toolOutput(res);
    expect(out.isError).toBe(false);
    expect(out.data.portfolioId).toBeNull();
  });

  it("does not ask a user with a single portfolio (the API assigns it)", async () => {
    const solo = await jwt("mcp-elicit-solo");
    const soloPat = await mintPat(solo, "write");
    const only = await makePortfolio(solo, "Only depot");
    const res = await callModern(soloPat, proposal());
    expect(res.json().result.resultType).not.toBe("input_required");
    const out = toolOutput(res);
    expect(out.isError).toBe(false);
    expect(out.data.portfolioId).toBe(only);
  });
});

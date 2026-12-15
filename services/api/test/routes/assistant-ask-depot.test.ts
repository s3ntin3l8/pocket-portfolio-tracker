/**
 * `ask_depot` chat-only tool: route tests via `app.inject()` on `POST /assistant/chat`.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { assistantToolResultEventSchema } from "@portfolio/schema";

import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { ASK_DEPOT_QUESTION, createDemoChatProvider } from "../../src/services/chat/demo-stub.js";
import type { ChatProvider, ChatRequest } from "../../src/services/chat/types.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
type App = Awaited<ReturnType<typeof buildApp>>;
let privateKey: CryptoKey;
let app: App;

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

interface Sse {
  event: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}
function parseSse(body: string): Sse[] {
  return body
    .split("\n\n")
    .map((chunk) => chunk.trim())
    .filter((c) => c && !c.startsWith(":"))
    .map((chunk) => {
      const event = /^event: (.*)$/m.exec(chunk)![1]!;
      const data = JSON.parse(/^data: (.*)$/m.exec(chunk)![1]!);
      return { event, data };
    });
}

let twoDepotToken: string;
let oneDepotToken: string;
let readPat: string;
let twoDepotIds: string[];
let demoProvider: ChatProvider;
let currentProvider: ChatProvider;

beforeAll(async () => {
  const kp = await generateKeyPair("ES256");
  privateKey = kp.privateKey;
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.RATE_LIMIT_MAX = "10000";
  process.env.ASSISTANT_RATE_LIMIT_MAX = "10000";

  demoProvider = createDemoChatProvider();
  currentProvider = demoProvider;
  app = await buildApp({ authKey: kp.publicKey, chatProvider: demoProvider });
  app.resolveChatProvider = async () => currentProvider;

  twoDepotToken = await jwt("ask-depot-two");
  oneDepotToken = await jwt("ask-depot-one");

  const mk = async (t: string, name: string) => {
    const res = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name, baseCurrency: "EUR", cashCounted: true },
    });
    expect(res.statusCode).toBe(201);
    return (res.json() as { id: string }).id;
  };
  twoDepotIds = [await mk(twoDepotToken, "Depot A"), await mk(twoDepotToken, "Depot B")];
  await mk(oneDepotToken, "Only Depot");

  const patRes = await app.inject({
    method: "POST",
    url: "/me/tokens",
    headers: auth(twoDepotToken),
    payload: { name: "ro-check", scope: "read" },
  });
  expect(patRes.statusCode).toBe(201);
  readPat = (patRes.json() as { token: string }).token;
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

describe("POST /assistant/chat ask_depot", () => {
  it("attaches depotQuestion listing the caller's depot ids when multiple depots exist", async () => {
    currentProvider = demoProvider;
    const res = await app.inject({
      method: "POST",
      url: "/assistant/chat",
      headers: { ...auth(twoDepotToken), "content-type": "application/json" },
      payload: { messages: [{ role: "user", content: ASK_DEPOT_QUESTION }] },
    });
    expect(res.statusCode).toBe(200);
    const events = parseSse(res.body);
    const askResult = events.find((e) => e.event === "tool_result" && e.data.name === "ask_depot");
    expect(askResult).toBeDefined();
    const parsed = assistantToolResultEventSchema.parse(askResult!.data);
    expect(parsed.ok).toBe(true);
    expect(parsed.depotQuestion).toBeDefined();
    expect(parsed.depotQuestion!.portfolios.map((p) => p.id).sort()).toEqual(
      [...twoDepotIds].sort(),
    );
  });

  it("omits depotQuestion when the caller has only one depot", async () => {
    currentProvider = demoProvider;
    const res = await app.inject({
      method: "POST",
      url: "/assistant/chat",
      headers: { ...auth(oneDepotToken), "content-type": "application/json" },
      payload: { messages: [{ role: "user", content: ASK_DEPOT_QUESTION }] },
    });
    expect(res.statusCode).toBe(200);
    const events = parseSse(res.body);
    const askResult = events.find((e) => e.event === "tool_result" && e.data.name === "ask_depot");
    expect(askResult).toBeDefined();
    const parsed = assistantToolResultEventSchema.parse(askResult!.data);
    expect(parsed.ok).toBe(true);
    expect(parsed.depotQuestion).toBeUndefined();
  });

  it("does not offer ask_depot to a read-scoped token", async () => {
    const requests: ChatRequest[] = [];
    currentProvider = {
      name: "spy",
      label: "Spy",
      local: true,
      isConfigured: () => true,
      async complete(req) {
        requests.push(req);
        return { text: "ok", toolCalls: [], stop: "end" };
      },
    };
    const res = await app.inject({
      method: "POST",
      url: "/assistant/chat",
      headers: { ...auth(readPat), "content-type": "application/json" },
      payload: { messages: [{ role: "user", content: "Hello" }] },
    });
    expect(res.statusCode).toBe(200);
    expect(requests).toHaveLength(1);
    const toolNames = requests[0]!.tools.map((t) => t.name);
    expect(toolNames).not.toContain("ask_depot");
    expect(toolNames).not.toContain("propose_transactions");
  });
});

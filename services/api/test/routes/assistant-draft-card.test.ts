/**
 * The draft card: after the model calls `propose_transactions`, the stream's `tool_result` event
 * carries a `draft` summary built from the stored import, other tools' events stay `{ id, name,
 * ok }`, and a stored conversation replays the same card with the import's current status.
 * Driven through `POST /assistant/chat` with a scripted model, like the other assistant tests.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import {
  assistantConversations,
  assistantMessages,
  instruments,
  screenshotImports,
  users,
  transactions,
} from "@portfolio/db";
import {
  ASSISTANT_DRAFT_MAX_ITEMS,
  assistantConversationResponseSchema,
  assistantToolResultEventSchema,
} from "@portfolio/schema";
import { buildApp } from "../../src/app.js";
import { closeDb, getDb } from "../../src/db/client.js";
import { loadDraftSummaries } from "../../src/services/chat/draft-summary.js";
import type { ChatProvider, ChatResult } from "../../src/services/chat/types.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;
let alice: string;
let bob: string;
let alicePortfolio: string;
let bobPortfolio: string;
let knownInstrumentId: string;
let turns: ChatResult[] = [];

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
const endTurn = (text: string): ChatResult => ({ text, toolCalls: [], stop: "end" });
const toolTurn = (name: string, args: unknown, id = "t1"): ChatResult => ({
  text: "",
  toolCalls: [{ id, name, args }],
  stop: "tool_use",
});

const model: ChatProvider = {
  name: "fake",
  label: "Fake",
  local: true,
  isConfigured: () => true,
  async complete() {
    return turns.shift() ?? endTurn("ok");
  },
};

interface Sse {
  event: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}
const parseSse = (body: string): Sse[] =>
  body
    .split("\n\n")
    .map((c) => c.trim())
    .filter((c) => c && !c.startsWith(":"))
    .map((c) => ({
      event: /^event: (.*)$/m.exec(c)![1]!,
      data: JSON.parse(/^data: (.*)$/m.exec(c)![1]!),
    }));

const chat = (token: string, payload: Record<string, unknown>) =>
  app.inject({
    method: "POST",
    url: "/assistant/chat",
    headers: { ...auth(token), "content-type": "application/json" },
    payload,
  });
const ask = (content: string, extra: Record<string, unknown> = {}) => ({
  messages: [{ role: "user", content }],
  ...extra,
});
const prefs = (token: string, body: Record<string, unknown>) =>
  app.inject({ method: "PUT", url: "/me/preferences", headers: auth(token), payload: body });
const toolResults = (events: Sse[]) => events.filter((e) => e.event === "tool_result");
const userId = async (sub: string) =>
  (await getDb().select({ id: users.id }).from(users).where(eq(users.authSub, sub)))[0]!.id;

/** A buy of a security Pocket already knows (by ISIN), and one it doesn't (by name only). */
const proposal = (over: Record<string, unknown> = {}) => ({
  transactions: [
    {
      action: "buy",
      isin: "DE000CARD0001",
      name: "As written in the email",
      quantity: "3",
      price: "101.25",
      fees: "1.5",
      total: "305.25",
      currency: "EUR",
      executedAt: "2026-03-04T00:00:00.000Z",
      description: "free text from the source document",
    },
    {
      action: "sell",
      name: "Unknown Holding plc",
      ticker: "UNKN",
      quantity: "0.5",
      price: "20",
      currency: "usd",
      executedAt: "2026-03-05",
    },
  ],
  ...over,
});

beforeAll(async () => {
  const kp = await generateKeyPair("ES256");
  privateKey = kp.privateKey;
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.RATE_LIMIT_MAX = "10000";
  process.env.ASSISTANT_RATE_LIMIT_MAX = "10000";
  app = await buildApp({ authKey: kp.publicKey, chatProvider: model });
  app.resolveChatProvider = async () => model;
  alice = await jwt("card-alice");
  bob = await jwt("card-bob");
  const mk = async (t: string, name: string) => {
    const res = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name, baseCurrency: "eur" },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  };
  alicePortfolio = await mk(alice, "Card Depot");
  bobPortfolio = await mk(bob, "Other Depot");
  const [known] = await getDb()
    .insert(instruments)
    .values({
      symbol: "CARD",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Card Test AG",
      isin: "DE000CARD0001",
    })
    .returning();
  knownInstrumentId = known!.id;
});
afterAll(async () => {
  await app.close();
  await closeDb();
});
beforeEach(async () => {
  turns = [];
  await getDb().delete(assistantConversations);
  await getDb().delete(screenshotImports);
  // Proposals write rows for a known depot; an earlier test's rows would make the next one stay
  // an import draft.
  await getDb().delete(transactions);
  await prefs(alice, { assistantSaveHistory: false, assistantAttachments: false });
});

describe("tool_result draft card (live stream)", () => {
  it("carries the draft summary built from the stored import after a propose call", async () => {
    turns = [toolTurn("propose_transactions", proposal()), endTurn("Draft waiting for review.")];
    const events = parseSse((await chat(alice, ask("Record this trade"))).body);
    const [result] = toolResults(events);
    expect(assistantToolResultEventSchema.parse(result!.data)).toBeTruthy();

    const [imp] = await getDb().select().from(screenshotImports);
    expect(result!.data).toEqual({
      id: "t1",
      name: "propose_transactions",
      ok: true,
      draft: {
        importId: imp!.id,
        status: "draft",
        // Alice has one depot: the same fallback target the tool reports.
        portfolioId: alicePortfolio,
        draftCount: 2,
        likelyDuplicates: 0,
        materialized: true,
        reviewPath: `/transactions?scope=p:${alicePortfolio}&status=draft`,
        items: [
          {
            type: "buy",
            instrumentId: knownInstrumentId,
            symbol: "CARD",
            name: "Card Test AG",
            isin: "DE000CARD0001",
            quantity: "3",
            price: "101.25",
            fees: "1.5",
            tax: null,
            total: "305.25",
            currency: "EUR",
            date: "2026-03-04",
            likelyDuplicate: false,
          },
          {
            type: "sell",
            instrumentId: null,
            symbol: "UNKN",
            name: "Unknown Holding plc",
            isin: null,
            quantity: "0.5",
            price: "20",
            fees: "0",
            tax: null,
            total: null,
            currency: "USD",
            date: "2026-03-05",
            likelyDuplicate: false,
          },
        ],
      },
    });
    // Free text from the source never reaches the card.
    expect(JSON.stringify(result!.data)).not.toContain("free text from the source document");
  });

  it("leaves other tools' events unchanged", async () => {
    turns = [toolTurn("list_portfolios", {}), endTurn("One depot.")];
    const [result] = toolResults(parseSse((await chat(alice, ask("Which depots?"))).body));
    expect(result!.data).toEqual({ id: "t1", name: "list_portfolios", ok: true });
  });

  it("adds no draft to a failed propose call (another user's depot)", async () => {
    turns = [
      toolTurn("propose_transactions", proposal({ portfolioId: bobPortfolio })),
      endTurn("That failed."),
    ];
    const [result] = toolResults(parseSse((await chat(alice, ask("Record it"))).body));
    expect(result!.data).toEqual({ id: "t1", name: "propose_transactions", ok: false });
    expect(await getDb().select().from(screenshotImports)).toHaveLength(0);
  });

  it("pairs each card with its own call when a round runs several tools", async () => {
    await prefs(alice, { assistantSaveHistory: true });
    const second = proposal({
      transactions: [
        {
          action: "buy",
          ticker: "SECOND",
          quantity: "7",
          price: "12.5",
          currency: "EUR",
          executedAt: "2026-03-06",
        },
      ],
    });
    turns = [
      {
        text: "",
        toolCalls: [
          { id: "t1", name: "propose_transactions", args: proposal() },
          { id: "t2", name: "list_portfolios", args: {} },
          { id: "t3", name: "propose_transactions", args: second },
        ],
        stop: "tool_use",
      },
      endTurn("Two drafts are waiting."),
    ];
    const results = toolResults(parseSse((await chat(alice, ask("Record both"))).body));
    expect(results.map((r) => [r.data.id, r.data.draft?.draftCount ?? null])).toEqual([
      ["t1", 2],
      ["t2", null],
      ["t3", 1],
    ]);
    expect(results[1]!.data).toEqual({ id: "t2", name: "list_portfolios", ok: true });
    expect(results[2]!.data.draft.items[0].symbol).toBe("SECOND");
    // Stored in call order.
    const [stored] = (await getDb().select().from(assistantMessages)).filter(
      (m) => m.role === "assistant",
    );
    expect(stored!.draftImportIds).toEqual([
      results[0]!.data.draft.importId,
      results[2]!.data.draft.importId,
    ]);
  });

  it(`summarises at most ${ASSISTANT_DRAFT_MAX_ITEMS} items while draftCount stays the full count`, async () => {
    const many = Array.from({ length: ASSISTANT_DRAFT_MAX_ITEMS + 2 }, (_, i) => ({
      action: "buy",
      ticker: `T${i}`,
      quantity: "1",
      price: String(10 + i),
      currency: "EUR",
      executedAt: "2026-03-04",
    }));
    turns = [toolTurn("propose_transactions", { transactions: many }), endTurn("Drafted.")];
    const [result] = toolResults(parseSse((await chat(alice, ask("Record all"))).body));
    expect(result!.data.draft.draftCount).toBe(ASSISTANT_DRAFT_MAX_ITEMS + 2);
    expect(result!.data.draft.items).toHaveLength(ASSISTANT_DRAFT_MAX_ITEMS);
    expect(result!.data.draft.items.map((i: { symbol: string }) => i.symbol)).toEqual(
      many.slice(0, ASSISTANT_DRAFT_MAX_ITEMS).map((m) => m.ticker),
    );
  });

  it("never carries attachment content", async () => {
    await prefs(alice, { assistantAttachments: true });
    const payload = "CARD-ATTACHMENT-SENTINEL-PAYLOAD";
    const data = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from(payload),
    ]).toString("base64");
    turns = [toolTurn("propose_transactions", proposal()), endTurn("Drafted.")];
    const res = await chat(alice, {
      messages: [
        {
          role: "user",
          content: "Record the attached note",
          attachments: [{ name: "card-note-sentinel.png", mediaType: "image/png", data }],
        },
      ],
    });
    const [result] = toolResults(parseSse(res.body));
    expect(result!.data.draft.draftCount).toBe(2);
    const json = JSON.stringify(result!.data);
    for (const leak of ["card-note-sentinel", payload, data]) expect(json).not.toContain(leak);
  });
});

describe("replaying a stored conversation", () => {
  const replay = async (token: string, id: string) => {
    const res = await app.inject({
      method: "GET",
      url: `/assistant/conversations/${id}`,
      headers: auth(token),
    });
    return res;
  };

  it("replays the same card, then reports discarded, confirmed and deleted", async () => {
    await prefs(alice, { assistantSaveHistory: true });
    turns = [toolTurn("propose_transactions", proposal()), endTurn("Draft waiting for review.")];
    const events = parseSse((await chat(alice, ask("Record this trade"))).body);
    const live = toolResults(events)[0]!.data.draft;
    const conversationId = events.find((e) => e.event === "conversation")!.data.id as string;

    // Ids only on the stored row, never the figures.
    const rows = await getDb().select().from(assistantMessages);
    expect(rows.map((r) => r.draftImportIds)).toEqual([null, [live.importId]]);
    expect(JSON.stringify(rows)).not.toContain("101.25");

    const first = (await replay(alice, conversationId)).json();
    assistantConversationResponseSchema.parse(first);
    expect(first.messages).toEqual([
      { role: "user", content: "Record this trade" },
      { role: "assistant", content: "Draft waiting for review.", drafts: [live] },
    ]);

    // The user resolves the drafts in Activity; the card follows the rows.
    const ofImport = eq(transactions.importId, live.importId);
    const status = async () =>
      (await replay(alice, conversationId)).json().messages[1].drafts[0].status;
    await getDb().update(transactions).set({ status: "archived" }).where(ofImport);
    expect(await status()).toBe("discarded");
    await getDb().update(transactions).set({ status: "normal" }).where(ofImport);
    expect(await status()).toBe("confirmed");

    // Undone and then cleared: the card reports it gone.
    const undo = await app.inject({
      method: "DELETE",
      url: `/imports/${live.importId}`,
      headers: auth(alice),
    });
    expect(undo.statusCode).toBe(200);
    expect(await status()).toBe("discarded");
    const clear = await app.inject({
      method: "POST",
      url: "/imports/bulk-clear",
      headers: auth(alice),
      payload: { ids: [live.importId] },
    });
    expect(clear.statusCode).toBe(200);
    const gone = (await replay(alice, conversationId)).json();
    assistantConversationResponseSchema.parse(gone);
    expect(gone.messages[1].drafts).toEqual([{ importId: live.importId, status: "deleted" }]);
  });

  /** A user with two depots: a proposal naming none stays an import draft, for By hand. */
  const chooser = async (sub: string) => {
    const token = await jwt(sub);
    const ids: string[] = [];
    for (const name of ["Named Depot", "Chosen Depot"]) {
      const res = await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(token),
        payload: { name, baseCurrency: "eur" },
      });
      expect(res.statusCode).toBe(201);
      ids.push(res.json().id as string);
    }
    await prefs(token, { assistantSaveHistory: true });
    return { token, named: ids[0]!, chosen: ids[1]! };
  };

  it("reports a draft added by hand as confirmed, on replay and on a live re-proposal", async () => {
    const { token, chosen } = await chooser("card-carol");
    const one = proposal({
      transactions: [
        {
          action: "buy",
          isin: "DE000CARD0001",
          quantity: "3",
          price: "101.25",
          currency: "EUR",
          executedAt: "2026-03-04",
        },
      ],
    });
    turns = [toolTurn("propose_transactions", one), endTurn("Draft waiting for review.")];
    const events = parseSse((await chat(token, ask("Record this trade"))).body);
    const live = toolResults(events)[0]!.data.draft;
    expect(live).toMatchObject({ materialized: false, portfolioId: null });
    const conversationId = events.find((e) => e.event === "conversation")!.data.id as string;

    // What "Edit by hand" does: the form writes the transaction, then closes the draft.
    const added = await app.inject({
      method: "POST",
      url: `/portfolios/${chosen}/transactions`,
      headers: auth(token),
      payload: {
        type: "buy",
        instrumentId: knownInstrumentId,
        quantity: "3",
        price: "101.25",
        currency: "EUR",
        executedAt: "2026-03-04T00:00:00.000Z",
      },
    });
    expect(added.statusCode).toBe(201);
    const resolved = await app.inject({
      method: "POST",
      url: `/imports/${live.importId}/resolve-manual`,
      headers: auth(token),
      payload: { transactionId: added.json().id },
    });
    expect(resolved.statusCode).toBe(200);

    // The linked transaction is the import's row now, in the depot it was added to.
    const closed = {
      ...live,
      status: "confirmed",
      portfolioId: chosen,
      materialized: true,
      transactionId: added.json().id,
      reviewPath: `/transactions?scope=p:${chosen}`,
    };
    const replayed = (await replay(token, conversationId)).json();
    assistantConversationResponseSchema.parse(replayed);
    expect(replayed.messages[1].drafts).toEqual([closed]);

    turns = [toolTurn("propose_transactions", one), endTurn("Already added.")];
    const [again] = toolResults(parseSse((await chat(token, ask("Record it again"))).body));
    expect(assistantToolResultEventSchema.parse(again!.data)).toBeTruthy();
    expect(again!.data.draft).toEqual(closed);
  });

  it("reports the new depot on replay after reassigning a materialized ai import", async () => {
    const { token, named, chosen } = await chooser("card-dave");
    const one = proposal({
      portfolioId: named,
      transactions: [
        {
          action: "buy",
          isin: "DE000CARD0001",
          quantity: "3",
          price: "101.25",
          currency: "EUR",
          executedAt: "2026-03-04",
        },
      ],
    });
    turns = [toolTurn("propose_transactions", one), endTurn("Staged in Named Depot.")];
    const events = parseSse((await chat(token, ask("Record this trade"))).body);
    const live = toolResults(events)[0]!.data.draft;
    expect(live).toMatchObject({ materialized: true, portfolioId: named });
    const conversationId = events.find((e) => e.event === "conversation")!.data.id as string;

    const reassign = await app.inject({
      method: "POST",
      url: `/imports/${live.importId}/reassign`,
      headers: auth(token),
      payload: { targetPortfolioId: chosen },
    });
    expect(reassign.statusCode).toBe(200);
    expect(reassign.json().moved).toBe(1);

    const replayed = (await replay(token, conversationId)).json();
    assistantConversationResponseSchema.parse(replayed);
    expect(replayed.messages[1].drafts).toEqual([
      {
        ...live,
        portfolioId: chosen,
        reviewPath: `/transactions?scope=p:${chosen}&status=draft`,
      },
    ]);
  });

  it("reports the new depot on replay after reassigning an unmaterialized ai import", async () => {
    const { token, chosen } = await chooser("card-eve");
    const one = proposal({
      transactions: [
        {
          action: "buy",
          isin: "DE000CARD0001",
          quantity: "3",
          price: "101.25",
          currency: "EUR",
          executedAt: "2026-03-04",
        },
      ],
    });
    turns = [toolTurn("propose_transactions", one), endTurn("Draft waiting for review.")];
    const events = parseSse((await chat(token, ask("Record this trade"))).body);
    const live = toolResults(events)[0]!.data.draft;
    expect(live).toMatchObject({ materialized: false, portfolioId: null });
    const conversationId = events.find((e) => e.event === "conversation")!.data.id as string;

    const reassign = await app.inject({
      method: "POST",
      url: `/imports/${live.importId}/reassign`,
      headers: auth(token),
      payload: { targetPortfolioId: chosen },
    });
    expect(reassign.statusCode).toBe(200);
    expect(reassign.json()).toMatchObject({ moved: 0, skippedConflicts: 0, skippedLoans: 0 });

    const replayed = (await replay(token, conversationId)).json();
    assistantConversationResponseSchema.parse(replayed);
    expect(replayed.messages[1].drafts).toEqual([
      {
        ...live,
        portfolioId: chosen,
        reviewPath: `/transactions/import/${live.importId}`,
      },
    ]);
  });

  it("keeps messages without drafts as plain text and leaks nothing to another user", async () => {
    await prefs(alice, { assistantSaveHistory: true });
    turns = [toolTurn("propose_transactions", proposal()), endTurn("Drafted.")];
    const events = parseSse((await chat(alice, ask("Record this trade"))).body);
    const importId = toolResults(events)[0]!.data.draft.importId as string;
    const id = events.find((e) => e.event === "conversation")!.data.id as string;

    turns = [endTurn("Anything else?")];
    await chat(alice, ask("Thanks", { conversationId: id }));
    const messages = (await replay(alice, id)).json().messages;
    expect(messages.slice(2)).toEqual([
      { role: "user", content: "Thanks" },
      { role: "assistant", content: "Anything else?" },
    ]);

    expect((await replay(bob, id)).statusCode).toBe(404);
    // The summary loader is owner-scoped: another user's id yields nothing.
    expect((await loadDraftSummaries(getDb(), await userId("card-bob"), [importId])).size).toBe(0);
  });
});

/**
 * AI-assisted entry: `POST /imports/propose` never books anything. Covers the auth/scope gate,
 * validation, dedup (file-level and cross-source), the confirm gates, writing the drafts into the
 * ledger when the depot is known, and that nothing counts until the user confirms.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { screenshotImports, transactions, users } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb, getDb } from "../../src/db/client.js";
import { loadDraftSummaries } from "../../src/services/chat/draft-summary.js";
import { classifyMatchByParser, parserToTxSource } from "../../src/services/parsers/dedup.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;
let owner: string;
let other: string;
let portfolioId: string;
/** A user with two depots: a proposal naming none stays an import draft, for the review page. */
let chooser: string;
let chooserDepot: string;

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

const BUY = {
  assetClass: "equity",
  action: "buy",
  ticker: "BBCA",
  name: "Bank Central Asia",
  quantity: "100",
  unit: "shares",
  price: "9500",
  fees: "0",
  currency: "IDR",
  executedAt: "2026-01-15T00:00:00.000Z",
};
const propose = (token: string | null, body: unknown) =>
  app.inject({
    method: "POST",
    url: "/imports/propose",
    headers: { ...(token ? auth(token) : {}), "content-type": "application/json" },
    payload: body as object,
  });
const rows = () => getDb().select().from(transactions);

beforeAll(async () => {
  const kp = await generateKeyPair("ES256");
  privateKey = kp.privateKey;
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.RATE_LIMIT_MAX = "10000";
  process.env.PUBLIC_WEB_URL = "https://pocket.example.test/";
  app = await buildApp({ authKey: kp.publicKey });
  owner = await jwt("propose-owner");
  other = await jwt("propose-other");
  const mk = async (t: string, name: string) =>
    (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name, baseCurrency: "IDR" },
      })
    ).json().id as string;
  portfolioId = await mk(owner, "Owner Depot");
  await mk(other, "Other Depot");
  chooser = await jwt("propose-chooser");
  chooserDepot = await mk(chooser, "Chooser A");
  await mk(chooser, "Chooser B");
});
afterAll(async () => {
  await app.close();
  await closeDb();
  delete process.env.PUBLIC_WEB_URL;
  delete process.env.RATE_LIMIT_MAX;
});

describe("auth and scope", () => {
  it("requires authentication", async () => {
    expect((await propose(null, { transactions: [BUY] })).statusCode).toBe(401);
  });

  it("refuses a read-only token — a draft is still a write", async () => {
    const mint = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(owner),
      payload: { name: "ro", scope: "read" },
    });
    const res = await propose(mint.json().token, { transactions: [BUY] });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe("read_only_token");
  });

  it("accepts a write-scoped token", async () => {
    const mint = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(owner),
      payload: { name: "rw", scope: "write" },
    });
    const res = await propose(mint.json().token, {
      transactions: [{ ...BUY, description: "write token" }],
    });
    expect(res.statusCode).toBe(201);
  });
});

describe("validation", () => {
  const bad = async (body: unknown) => {
    const res = await propose(owner, body);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_request");
    return res.json();
  };

  it("rejects empty, oversized and unknown-field proposals", async () => {
    await bad({});
    await bad({ transactions: [] });
    await bad({ transactions: Array.from({ length: 101 }, () => BUY) });
    await bad({ transactions: [BUY], surprise: true });
    await bad({ transactions: [{ ...BUY, externalId: "forged" }] });
    await bad({ transactions: [{ ...BUY, confidence: 1 }] });
    await bad({ transactions: [{ ...BUY, taxComponents: { quellensteuer: "5" } }] });
    await bad({ transactions: [{ ...BUY, attention: [] }] });
  });

  it("rejects malformed values and a security with no identifier, reporting where", async () => {
    await bad({ transactions: [{ ...BUY, quantity: "ten" }] });
    await bad({ transactions: [{ ...BUY, currency: "euro" }] });
    await bad({ transactions: [{ ...BUY, executedAt: "not a date" }] });
    await bad({ transactions: [{ ...BUY, action: "gift" }] });
    const res = await bad({ transactions: [{ ...BUY, ticker: undefined, name: undefined }] });
    expect(res.issues[0].message).toMatch(/ticker, isin, wkn or name/);
    expect(res.issues.length).toBeLessThanOrEqual(5);
  });

  it("rejects a proposal whose quantity cannot be stored as an import draft", async () => {
    const res = await propose(owner, { transactions: [{ ...BUY, quantity: "-5" }] });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      error: "validation_error",
      issues: [expect.objectContaining({ path: ["quantity"] })],
    });
  });

  it("404s a portfolio that is not the caller's, and 400s a non-uuid", async () => {
    const otherPortfolio = (
      await app.inject({ method: "GET", url: "/portfolios", headers: auth(other) })
    ).json()[0].id;
    expect(
      (await propose(owner, { portfolioId: otherPortfolio, transactions: [BUY] })).statusCode,
    ).toBe(404);
    expect(
      (
        await propose(owner, {
          portfolioId: "00000000-0000-4000-8000-000000000000",
          transactions: [BUY],
        })
      ).statusCode,
    ).toBe(404);
    expect((await propose(owner, { portfolioId: "nope", transactions: [BUY] })).statusCode).toBe(
      400,
    );
  });
});

describe("a proposal is a draft — nothing is booked", () => {
  const SELL = { ...BUY, action: "sell", quantity: "40", price: "9700", description: "proposal A" };

  it("stores drafts with server-set confidence and ids, and books nothing", async () => {
    const res = await propose(owner, { portfolioId, transactions: [SELL] });
    expect(res.statusCode).toBe(201);
    const out = res.json();
    expect(out).toMatchObject({
      draftCount: 1,
      alreadyExists: false,
      alreadyConfirmed: false,
      likelyDuplicates: 0,
      portfolioId,
      materialized: true,
      reviewPath: `/transactions?scope=p:${portfolioId}&status=draft`,
      // PUBLIC_WEB_URL (trailing slash tolerated) turns the path into a link external clients can open.
      reviewUrl: `https://pocket.example.test/transactions?scope=p:${portfolioId}&status=draft`,
    });
    expect(out.transactionIds).toHaveLength(1);
    const [imp] = await getDb()
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, out.importId));
    expect(imp).toMatchObject({ status: "confirmed", parser: "ai", portfolioId });
    const draft = (imp!.parsedJson as { drafts: Record<string, unknown>[] }).drafts[0]!;
    expect(draft.confidence).toBe(0.5);
    expect(String(draft.externalId)).toMatch(/^ai:/);

    // Visible in the normal review API, like any other draft import.
    const got = await app.inject({
      method: "GET",
      url: `/imports/${out.importId}`,
      headers: auth(owner),
    });
    expect(got.statusCode).toBe(200);
    expect(got.json().status).toBe("confirmed");
  });

  it("is idempotent: the same proposal is the same import", async () => {
    const body = { portfolioId, transactions: [{ ...SELL, description: "idempotent" }] };
    const first = (await propose(owner, body)).json();
    const again = await propose(owner, body);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ importId: first.importId, alreadyExists: true });
    // …and it is per user: someone else's identical text is their own import.
    const mine = (
      await propose(other, { transactions: [{ ...SELL, description: "idempotent" }] })
    ).json();
    expect(mine.importId).not.toBe(first.importId);
    // A different target depot is a different proposal.
    const otherDepot = (await propose(owner, { transactions: body.transactions })).json();
    expect(otherDepot.importId).not.toBe(first.importId);
  });

  it("defaults the depot to the user's only one", async () => {
    const res = await propose(owner, { transactions: [{ ...SELL, description: "sole depot" }] });
    expect(res.json().portfolioId).toBe(portfolioId);
  });

  it("flags a missing cost basis on an inbound transfer, and confirm refuses it", async () => {
    const res = await propose(chooser, {
      transactions: [{ ...BUY, action: "transfer_in", price: "0", description: "depot transfer" }],
    });
    const { importId } = res.json();
    const [imp] = await getDb()
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, importId));
    const drafts = (imp!.parsedJson as { drafts: Record<string, unknown>[] }).drafts;
    expect(drafts[0]!.attention).toEqual(["needs_cost_basis"]);
    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(chooser),
      payload: { portfolioId: chooserDepot, transactions: drafts },
    });
    expect(confirm.statusCode).toBe(400);
    expect(confirm.json().error).toBe("transfer_cost_basis_required");
  });
});

describe("confirming a proposal", () => {
  it("books it as a manual entry, then reports the same proposal as already confirmed", async () => {
    const body = {
      transactions: [
        { ...BUY, ticker: "TLKM", name: "Telkom Indonesia", description: "confirm me" },
      ],
    };
    const { importId } = (await propose(chooser, body)).json();
    const [imp] = await getDb()
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, importId));
    const drafts = (imp!.parsedJson as { drafts: unknown[] }).drafts;

    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(chooser),
      payload: { portfolioId: chooserDepot, transactions: drafts },
    });
    expect(confirm.statusCode).toBe(201);
    expect(confirm.json().confirmed).toBe(1);

    const booked = (await rows()).filter((t) => t.portfolioId === chooserDepot);
    expect(booked).toHaveLength(1);
    expect(String(booked[0]!.externalId)).toMatch(/^ai:/);

    const again = await propose(chooser, body);
    expect(again.json()).toMatchObject({ importId, alreadyConfirmed: true, alreadyExists: false });
  });

  it("flags a cross-source duplicate as a duplicate — never enrichment — and confirm blocks it", async () => {
    const csv = [
      "date,action,assetClass,name,ticker,quantity,unit,price,fees,currency",
      "2026-02-20,buy,equity,Astra International,ASII,50,shares,5000,0,IDR",
    ].join("\n");
    const imp = (
      await app.inject({
        method: "POST",
        url: "/imports/csv",
        headers: auth(owner),
        payload: { content: csv },
      })
    ).json();
    const ok = await app.inject({
      method: "POST",
      url: `/imports/${imp.importId}/confirm`,
      headers: auth(owner),
      payload: { portfolioId, transactions: imp.drafts },
    });
    expect(ok.statusCode).toBe(201);

    const res = await propose(owner, {
      portfolioId,
      transactions: [
        {
          assetClass: "equity",
          action: "buy",
          ticker: "ASII",
          name: "Astra International",
          quantity: "50",
          unit: "shares",
          price: "5000",
          currency: "IDR",
          executedAt: "2026-02-20T00:00:00.000Z",
        },
      ],
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().likelyDuplicates).toBe(1);
    const [stored] = await getDb()
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, res.json().importId));
    const drafts = (
      stored!.parsedJson as { drafts: { likelyDuplicate?: { kind: string; source: string } }[] }
    ).drafts;
    expect(drafts[0]!.likelyDuplicate).toMatchObject({ kind: "duplicate", source: "csv" });

    // The authoritative confirm-time gate agrees: blocked until acknowledged.
    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${res.json().importId}/confirm`,
      headers: auth(owner),
      payload: { portfolioId, transactions: drafts },
    });
    expect(confirm.statusCode).toBe(409);
  });
});

describe("source mapping", () => {
  it("treats an AI proposal as a manual entry that can never enrich another source", () => {
    expect(parserToTxSource("ai")).toBe("manual");
    for (const matched of ["csv", "pdf", "pytr", "ibkr", "manual", "screenshot"]) {
      expect(classifyMatchByParser("ai", matched, false)).toBe("duplicate");
    }
  });
});

describe("a known depot: the drafts are written into the ledger", () => {
  /** A fresh user with `depots` depots, so duplicates and summaries don't cross tests. */
  async function setup(sub: string, depots = 1) {
    const token = await jwt(sub);
    const ids: string[] = [];
    for (let i = 0; i < depots; i++) {
      const res = await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(token),
        payload: { name: `Depot ${i}`, baseCurrency: "IDR" },
      });
      ids.push(res.json().id as string);
    }
    return { token, depot: ids[0]! };
  }
  const get = (token: string, url: string) =>
    app.inject({ method: "GET", url, headers: auth(token) });
  const resolve = (token: string, depot: string, ids: string[], action: "confirm" | "discard") =>
    app.inject({
      method: "POST",
      url: `/portfolios/${depot}/transactions/resolve-drafts`,
      headers: auth(token),
      payload: { ids, action },
    });
  const rowsOf = async (importId: string) =>
    getDb().select().from(transactions).where(eq(transactions.importId, importId));
  async function card(sub: string, importId: string) {
    const [user] = await getDb().select().from(users).where(eq(users.authSub, sub));
    return (await loadDraftSummaries(getDb(), user!.id, [importId])).get(importId)!;
  }

  it("reports hasDraft on the import from its rows, not from the confirmed record", async () => {
    const { token, depot } = await setup("mat-has-draft");
    const out = (
      await propose(token, {
        portfolioId: depot,
        transactions: [BUY, { ...BUY, quantity: "7", executedAt: "2026-02-03" }],
      })
    ).json();
    expect(out.materialized).toBe(true);
    const detail = async () => (await get(token, `/imports/${out.importId}`)).json();
    expect(await detail()).toMatchObject({ status: "confirmed", hasDraft: true });

    // A partial confirm leaves a draft row: still waiting.
    await resolve(token, depot, [out.transactionIds[0]], "confirm");
    expect(await detail()).toMatchObject({ status: "confirmed", hasDraft: true });

    await resolve(token, depot, [out.transactionIds[1]], "confirm");
    expect(await detail()).toMatchObject({ status: "confirmed", hasDraft: false, hasBooked: true });
  });

  it("reports hasBooked false once every written row is discarded", async () => {
    const { token, depot } = await setup("mat-discarded");
    const out = (await propose(token, { portfolioId: depot, transactions: [BUY] })).json();
    expect(out.materialized).toBe(true);
    await resolve(token, depot, out.transactionIds, "discard");
    expect(await (await get(token, `/imports/${out.importId}`)).json()).toMatchObject({
      status: "confirmed",
      hasDraft: false,
      hasBooked: false,
    });
  });

  it("lists them as marked drafts in Activity and counts them toward nothing", async () => {
    const { token, depot } = await setup("mat-list");
    const booked = (await propose(token, { transactions: [BUY] })).json();
    expect((await resolve(token, depot, booked.transactionIds, "confirm")).statusCode).toBe(200);
    const typed = await app.inject({
      method: "POST",
      url: `/portfolios/${depot}/transactions`,
      headers: auth(token),
      payload: {
        type: "fee",
        quantity: "1",
        price: "1000",
        currency: "IDR",
        executedAt: "2026-01-02",
      },
    });
    expect(typed.statusCode).toBe(201);

    const summaryBefore = (await get(token, `/portfolios/${depot}/summary`)).body;
    // Warm the list cache, so the proposal has to clear it.
    await get(token, `/portfolios/${depot}/transactions?status=draft&page=1`);

    const res = await propose(token, {
      portfolioId: depot,
      transactions: [{ ...BUY, quantity: "7", executedAt: "2026-02-03" }],
    });
    expect(res.statusCode).toBe(201);
    const out = res.json();
    expect(out).toMatchObject({ materialized: true, portfolioId: depot });

    const list = (await get(token, `/portfolios/${depot}/transactions?status=draft&page=1`)).json();
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0]).toMatchObject({
      id: out.transactionIds[0],
      source: "manual",
      status: "draft",
      importId: out.importId,
      viaAssistant: true,
    });
    const all = (await get(token, `/networth/transactions?page=1`)).json().rows as {
      id: string;
      type: string;
      viaAssistant?: boolean;
    }[];
    expect(all.find((r) => r.id === out.transactionIds[0])!.viaAssistant).toBe(true);
    expect(all.find((r) => r.type === "fee")).not.toHaveProperty("viaAssistant");

    expect((await get(token, `/portfolios/${depot}/summary`)).body).toBe(summaryBefore);
  });

  it("keeps the import draft when no depot is known", async () => {
    const { token } = await setup("mat-two", 2);
    const out = (await propose(token, { transactions: [BUY] })).json();
    expect(out).toMatchObject({
      materialized: false,
      transactionIds: [],
      portfolioId: null,
      reviewPath: `/transactions/import/${out.importId}`,
    });
    expect(await rowsOf(out.importId)).toHaveLength(0);
    expect((await get(token, `/imports/${out.importId}`)).json().status).toBe("draft");
    expect(await card("mat-two", out.importId)).toMatchObject({
      status: "draft",
      materialized: false,
      reviewPath: `/transactions/import/${out.importId}`,
    });
  });

  it("writes nothing for a duplicate of a booked or a waiting row", async () => {
    const { token, depot } = await setup("mat-dup");
    const first = (await propose(token, { portfolioId: depot, transactions: [BUY] })).json();
    // A different proposal (other text) of the same trade, while it still waits.
    const again = { portfolioId: depot, transactions: [{ ...BUY, description: "again" }] };
    const waiting = (await propose(token, again)).json();
    expect(waiting).toMatchObject({ materialized: false, transactionIds: [] });

    await resolve(token, depot, first.transactionIds, "confirm");
    const dup = (
      await propose(token, {
        portfolioId: depot,
        transactions: [{ ...BUY, description: "and again" }],
      })
    ).json();
    expect(dup).toMatchObject({ materialized: false, transactionIds: [], likelyDuplicates: 1 });
    expect(await rowsOf(dup.importId)).toHaveLength(0);
    expect((await get(token, `/imports/${dup.importId}`)).json().status).toBe("draft");
  });

  it("writes nothing when the write itself finds a waiting row that matches", async () => {
    const { token, depot } = await setup("mat-pending");
    await propose(token, { portfolioId: depot, transactions: [BUY] });
    // Other fees: a new content id and no booked match, so only the write's own check sees it.
    const out = (
      await propose(token, { portfolioId: depot, transactions: [{ ...BUY, fees: "5" }] })
    ).json();
    expect(out).toMatchObject({ materialized: false, transactionIds: [], likelyDuplicates: 0 });
    expect(await rowsOf(out.importId)).toHaveLength(0);
    expect((await get(token, `/imports/${out.importId}`)).json().status).toBe("draft");
  });

  it("never writes twice, and reports where the first one stands", async () => {
    const { token, depot } = await setup("mat-twice");
    const body = { portfolioId: depot, transactions: [BUY] };
    const first = (await propose(token, body)).json();
    const second = await propose(token, body);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({
      alreadyExists: true,
      alreadyConfirmed: false,
      materialized: true,
      transactionIds: first.transactionIds,
      reviewPath: first.reviewPath,
    });
    expect(await rowsOf(first.importId)).toHaveLength(1);
    expect(await card("mat-twice", first.importId)).toMatchObject({
      status: "draft",
      materialized: true,
      transactionId: first.transactionIds[0],
      portfolioId: depot,
      reviewPath: first.reviewPath,
    });

    await resolve(token, depot, first.transactionIds, "confirm");
    expect((await propose(token, body)).json()).toMatchObject({
      alreadyExists: false,
      alreadyConfirmed: true,
      // No drafts filter: it would show an empty list now.
      reviewPath: `/transactions?scope=p:${depot}`,
    });
    expect(await card("mat-twice", first.importId)).toMatchObject({
      status: "confirmed",
      reviewPath: `/transactions?scope=p:${depot}`,
    });

    // Deleted: nothing is left, so the same words make a new draft.
    const del = await app.inject({
      method: "DELETE",
      url: `/portfolios/${depot}/transactions/${first.transactionIds[0]}`,
      headers: auth(token),
    });
    expect(del.statusCode).toBeLessThan(300);
    expect((await card("mat-twice", first.importId)).status).toBe("discarded");
    const fresh = (await propose(token, body)).json();
    expect(fresh.importId).not.toBe(first.importId);
    expect(fresh.materialized).toBe(true);
  });

  it("reports a discarded draft as neither waiting nor booked, and leaves a re-used id to the user", async () => {
    const { token, depot } = await setup("mat-discard");
    const body = { portfolioId: depot, transactions: [BUY] };
    const first = (await propose(token, body)).json();
    await resolve(token, depot, first.transactionIds, "discard");
    const discarded = await card("mat-discard", first.importId);
    expect(discarded.status).toBe("discarded");
    expect(discarded).not.toHaveProperty("transactionId");
    expect((await propose(token, body)).json()).toMatchObject({
      alreadyExists: false,
      alreadyConfirmed: false,
      alreadyDiscarded: true,
      transactionIds: [],
    });

    // The archived row holds the same content id: an insert would drop that line silently.
    const more = (
      await propose(token, {
        portfolioId: depot,
        transactions: [BUY, { ...BUY, quantity: "3", executedAt: "2026-03-01" }],
      })
    ).json();
    expect(more).toMatchObject({ materialized: false, transactionIds: [] });
    expect((await get(token, `/imports/${more.importId}`)).json().status).toBe("draft");
  });

  it("writes a price-0 transfer_in as a draft that still cannot be confirmed", async () => {
    const { token, depot } = await setup("mat-transfer");
    const out = (
      await propose(token, {
        portfolioId: depot,
        transactions: [{ ...BUY, action: "transfer_in", price: "0" }],
      })
    ).json();
    expect(out.materialized).toBe(true);
    const res = await resolve(token, depot, out.transactionIds, "confirm");
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("transfer_cost_basis_required");
    expect((await rowsOf(out.importId))[0]!.status).toBe("draft");
  });
});

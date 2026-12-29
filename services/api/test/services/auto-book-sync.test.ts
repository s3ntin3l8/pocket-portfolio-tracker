import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { generateKeyPair, SignJWT } from "jose";
import {
  ibkrConnections,
  instruments,
  portfolios,
  transactions,
  trConnections,
  trResolvedEvents,
  users,
} from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { getDb, closeDb } from "../../src/db/client.js";
import { syncTrConnection } from "../../src/services/pytr/sync.js";
import { syncIbkrConnection } from "../../src/services/ibkr/sync.js";
import { confirmDraftRows, isAutoBookable } from "../../src/services/confirm-drafts.js";
import type { PytrRunner } from "../../src/services/pytr/runner.js";
import { enc, runnerWith } from "./pytr-sync-helpers.js";

const ISSUER = "https://auth.test/o/p/";
const AUDIENCE = "portfolio-tracker";
const ISIN = "DE0007236101";
const FLEX_XML = readFileSync(new URL("../fixtures/ibkr/activity.xml", import.meta.url), "utf8");

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

async function token(sub: string) {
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

/** A signed-up user with one cash-counted portfolio. */
async function makeUser(sub: string) {
  const t = await token(sub);
  await app.inject({ method: "GET", url: "/me", headers: auth(t) });
  const [user] = await getDb().select().from(users).where(eq(users.authSub, sub));
  const [pf] = await getDb()
    .insert(portfolios)
    .values({ userId: user!.id, name: sub, baseCurrency: "EUR", cashCounted: true })
    .returning();
  return { t, userId: user!.id, portfolioId: pf!.id };
}

async function trConnect(userId: string, portfolioId: string, autoBookSynced: boolean) {
  const [conn] = await getDb()
    .insert(trConnections)
    .values({
      userId,
      portfolioId,
      phoneEnc: enc.encryptString("+4915112345678"),
      pinEnc: enc.encryptString("1234"),
      sessionEnc: enc.encryptString("JAR"),
      status: "connected",
      autoBookSynced,
    })
    .returning();
  return conn!;
}

async function ibkrConnect(userId: string, portfolioId: string, autoBookSynced: boolean) {
  const [conn] = await getDb()
    .insert(ibkrConnections)
    .values({
      userId,
      portfolioId,
      tokenEnc: enc.encryptString("T"),
      queryId: "1",
      status: "connected",
      autoBookSynced,
    })
    .returning();
  return conn!;
}

const event = (id: string, day: string, eventType: string, extra: Record<string, unknown>) => ({
  id,
  timestamp: `2026-03-${day}T10:00:00.000Z`,
  eventType,
  currency: "EUR",
  ...extra,
});
const BUY = event("buy", "01", "ORDER_EXECUTED", { amount: -1000, shares: 10, isin: ISIN });
const DIVIDEND = event("div", "02", "CREDIT", { amount: 12, isin: ISIN });
const SAVEBACK = event("save", "03", "SAVEBACK_AGGREGATE", {
  amount: -15,
  shares: 0.5,
  isin: ISIN,
});
const TRANSFER = event("xfer", "04", "TRANSFER_IN", { amount: 0, shares: 3, isin: ISIN });
// The executed price contradicts the amount, so the mapper lowers its confidence.
const SHAKY = event("shaky", "05", "ORDER_EXECUTED", {
  amount: -500,
  shares: 4,
  executedPrice: 300,
  isin: ISIN,
});
const DUPLICATE = event("dup", "06", "ORDER_EXECUTED", { amount: -700, shares: 7, isin: ISIN });

function syncTr(conn: Awaited<ReturnType<typeof trConnect>>, events: unknown[]) {
  const runner = runnerWith(async () => ({
    events: events as Awaited<ReturnType<PytrRunner["export"]>>["events"],
    sessionData: "JAR",
  }));
  return syncTrConnection(getDb(), enc, runner, conn);
}

async function rows(portfolioId: string) {
  return getDb().select().from(transactions).where(eq(transactions.portfolioId, portfolioId));
}
async function statuses(portfolioId: string) {
  return Object.fromEntries((await rows(portfolioId)).map((r) => [r.externalId, r.status]));
}
async function ledger(portfolioId: string) {
  const res = await getDb()
    .select()
    .from(trResolvedEvents)
    .where(eq(trResolvedEvents.portfolioId, portfolioId));
  return res.map((r) => `${r.source}:${r.eventId}:${r.resolution}`).sort();
}
async function summary(t: string, portfolioId: string) {
  const res = await app.inject({
    method: "GET",
    url: `/portfolios/${portfolioId}/summary`,
    headers: auth(t),
  });
  expect(res.statusCode).toBe(200);
  return res.json();
}

describe("auto-booking synced transactions", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("base64url");
    app = await buildApp({
      authKey: kp.publicKey,
      ibkrFlex: { fetchFlexStatement: async () => FLEX_XML },
    });
    await getDb().insert(instruments).values({
      symbol: "SIE",
      isin: ISIN,
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Siemens",
    });
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
    delete process.env.DB_ENCRYPTION_KEY;
  });

  it("leaves every row a draft and writes no ledger entry with the setting off", async () => {
    const u = await makeUser("ab-off");
    const conn = await trConnect(u.userId, u.portfolioId, false);
    await syncTr(conn, [BUY, DIVIDEND, SAVEBACK]);

    expect(await statuses(u.portfolioId)).toEqual({ buy: "draft", div: "draft", save: "draft" });
    expect(await ledger(u.portfolioId)).toEqual([]);
  });

  it("books only the clean rows with the setting on, once", async () => {
    const u = await makeUser("ab-on");
    // A confirmed row from another source that the `dup` event matches and merges into.
    const [instrument] = await getDb().select().from(instruments).where(eq(instruments.isin, ISIN));
    await getDb()
      .insert(transactions)
      .values({
        portfolioId: u.portfolioId,
        instrumentId: instrument!.id,
        type: "buy",
        quantity: "7",
        price: "100",
        currency: "EUR",
        executedAt: new Date("2026-03-06T10:00:00.000Z"),
        source: "csv",
        externalId: "csv-dup",
      });
    // Cash is only tracked once the depot has a deposit or another cash-account movement.
    await getDb()
      .insert(transactions)
      .values({
        portfolioId: u.portfolioId,
        type: "deposit",
        quantity: "1",
        price: "5000",
        currency: "EUR",
        executedAt: new Date("2026-02-01T10:00:00.000Z"),
        source: "csv",
        externalId: "csv-deposit",
      });
    const conn = await trConnect(u.userId, u.portfolioId, true);
    const events = [BUY, DIVIDEND, SAVEBACK, TRANSFER, SHAKY, DUPLICATE];
    await syncTr(conn, events);

    const expected = {
      buy: "normal",
      div: "normal",
      save: "normal",
      xfer: "draft",
      shaky: "draft",
      "csv-dup": "normal",
      "csv-deposit": "normal",
    };
    expect(await statuses(u.portfolioId)).toEqual(expected);
    const booked = [
      "pytr:buy:confirmed",
      "pytr:div:confirmed",
      "pytr:dup:confirmed",
      "pytr:save:confirmed",
    ];
    expect(await ledger(u.portfolioId)).toEqual(booked);

    const body = await summary(u.t, u.portfolioId);
    // 10 bought + 0.5 saveback + 7 from the CSV row; neither draft counts.
    expect(Number(body.holdings[0].quantity)).toBe(17.5);
    // 5000 deposited − 1000 buy + 12 dividend − 700 CSV buy; the saveback is cash-neutral and
    // neither draft counts.
    expect(body.cash).toEqual({ EUR: "3312" });

    // The Activity draft filter and count leave the booked rows out.
    const list = await app.inject({
      method: "GET",
      url: `/portfolios/${u.portfolioId}/transactions?status=draft&page=1&pageSize=25`,
      headers: auth(u.t),
    });
    expect(list.json().draftCount).toBe(2);
    expect(
      list
        .json()
        .rows.map((r: { externalId: string }) => r.externalId)
        .sort(),
    ).toEqual(["shaky", "xfer"]);

    await syncTr(conn, events);
    expect(await statuses(u.portfolioId)).toEqual(expected);
    expect(await ledger(u.portfolioId)).toEqual(booked);
  });

  it("books an unrelated trade while holding back a pending cross-source match", async () => {
    const u = await makeUser("ab-pending");
    const [instrument] = await getDb().select().from(instruments).where(eq(instruments.isin, ISIN));
    await getDb()
      .insert(transactions)
      .values({
        portfolioId: u.portfolioId,
        instrumentId: instrument!.id,
        type: "buy",
        quantity: "7",
        price: "100",
        currency: "EUR",
        executedAt: new Date("2026-03-06T10:00:00.000Z"),
        source: "csv",
        externalId: "csv-pending",
        status: "draft",
      });
    const conn = await trConnect(u.userId, u.portfolioId, true);
    const result = await syncTr(conn, [BUY, DUPLICATE]);

    expect(result).toMatchObject({ drafts: 1, heldBack: 1 });
    expect(await statuses(u.portfolioId)).toEqual({ buy: "normal", "csv-pending": "draft" });
    expect(await ledger(u.portfolioId)).toEqual(["pytr:buy:confirmed"]);
  });

  it("removes booked rows when the run's import is deleted, and the figures follow", async () => {
    const u = await makeUser("ab-undo");
    const conn = await trConnect(u.userId, u.portfolioId, true);
    const result = await syncTr(conn, [BUY]);
    expect((await summary(u.t, u.portfolioId)).holdings).toHaveLength(1);

    const res = await app.inject({
      method: "DELETE",
      url: `/imports/${result.importId}`,
      headers: auth(u.t),
    });
    expect(res.statusCode).toBe(200);
    expect(await rows(u.portfolioId)).toEqual([]);
    expect((await summary(u.t, u.portfolioId)).holdings).toEqual([]);
  });

  it("removes a booked row and its ledger entry when the broker cancels the event", async () => {
    const u = await makeUser("ab-cancel");
    const conn = await trConnect(u.userId, u.portfolioId, true);
    await syncTr(conn, [BUY]);
    expect(await statuses(u.portfolioId)).toEqual({ buy: "normal" });

    await syncTr(conn, [{ ...BUY, status: "CANCELED" }]);
    expect(await rows(u.portfolioId)).toEqual([]);
    expect(await ledger(u.portfolioId)).toEqual([]);
  });

  it.each([
    ["off", false],
    ["on", true],
  ])("IBKR sync with the setting %s", async (name, on) => {
    const u = await makeUser(`ab-ibkr-${name}`);
    const conn = await ibkrConnect(u.userId, u.portfolioId, on);
    const sync = () =>
      syncIbkrConnection(getDb(), enc, { fetchFlexStatement: async () => FLEX_XML }, conn);
    await sync();
    const first = await rows(u.portfolioId);
    await sync();
    const all = await rows(u.portfolioId);
    expect(all).toHaveLength(first.length);

    const booked = all.filter((r) => r.status === "normal");
    if (!on) {
      expect(booked).toEqual([]);
      expect(await ledger(u.portfolioId)).toEqual([]);
      return;
    }
    // The transfer is mapped below the confidence threshold, so it waits for the user.
    expect(all.filter((r) => r.status === "draft").map((r) => r.type)).toEqual(["transfer_in"]);
    expect(await ledger(u.portfolioId)).toEqual(
      booked.map((r) => `ibkr:${r.externalId}:confirmed`).sort(),
    );
  });

  it("books a row once when a manual confirm and the auto-book run together", async () => {
    const u = await makeUser("ab-race");
    const conn = await trConnect(u.userId, u.portfolioId, false);
    await syncTr(conn, [BUY]);
    const ids = (await rows(u.portfolioId)).map((r) => r.id);
    const args = { portfolioId: u.portfolioId, ids, action: "confirm" as const };

    const results = await Promise.all([
      confirmDraftRows(getDb(), args),
      confirmDraftRows(getDb(), args),
    ]);

    expect(results.map((r) => ("updated" in r ? r.updated : -1)).sort()).toEqual([0, 1]);
    expect(await statuses(u.portfolioId)).toEqual({ buy: "normal" });
    expect(await ledger(u.portfolioId)).toEqual(["pytr:buy:confirmed"]);
  });

  it("never treats a flagged, shaky or price-0 transfer draft as bookable", () => {
    const base = { action: "buy", price: "10", confidence: 1 } as Parameters<
      typeof isAutoBookable
    >[0];
    expect(isAutoBookable(base)).toBe(true);
    expect(isAutoBookable({ ...base, attention: ["needs_cost_basis"] })).toBe(false);
    expect(isAutoBookable({ ...base, confidence: 0.89 })).toBe(false);
    expect(isAutoBookable({ ...base, action: "transfer_in", price: "0" })).toBe(false);
  });

  describe.each([
    ["tr", trConnect],
    ["ibkr", ibkrConnect],
  ] as const)("PATCH /%s/connection", (broker, connect) => {
    const url = `/${broker}/connection`;
    const patch = (t: string, payload: Record<string, unknown>) =>
      app.inject({ method: "PATCH", url, headers: auth(t), payload });
    const get = async (t: string) =>
      (await app.inject({ method: "GET", url, headers: auth(t) })).json();

    it("changes only the caller's own flag and refuses read tokens and bad bodies", async () => {
      const a = await makeUser(`ab-patch-a-${broker}`);
      const b = await makeUser(`ab-patch-b-${broker}`);
      await connect(a.userId, a.portfolioId, false);

      expect((await get(a.t)).autoBookSynced).toBe(false);
      const res = await patch(a.t, { autoBookSynced: true });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ autoBookSynced: true, status: "connected" });
      expect((await get(a.t)).autoBookSynced).toBe(true);

      expect((await get(b.t)).autoBookSynced).toBe(false);
      const other = await patch(b.t, { autoBookSynced: false });
      expect(other.statusCode).toBe(404);
      expect(other.json()).toEqual({ error: "no_connection" });
      expect((await get(a.t)).autoBookSynced).toBe(true);

      const minted = await app.inject({
        method: "POST",
        url: "/me/tokens",
        headers: auth(a.t),
        payload: { name: "ro", scope: "read" },
      });
      expect((await patch(minted.json().token, { autoBookSynced: false })).statusCode).toBe(403);
      expect((await patch(a.t, { autoBookSynced: "yes" })).statusCode).toBe(400);
      expect((await patch(a.t, { autoBookSynced: false, status: "error" })).statusCode).toBe(400);
      expect((await get(a.t)).autoBookSynced).toBe(true);
    });
  });

  it("keeps the flag when the connection is saved again", async () => {
    const u = await makeUser("ab-reconnect");
    await ibkrConnect(u.userId, u.portfolioId, true);
    const res = await app.inject({
      method: "POST",
      url: "/ibkr/connection",
      headers: auth(u.t),
      payload: { token: "T2", queryId: "2", portfolioId: u.portfolioId },
    });
    expect(res.statusCode).toBe(200);
    const [conn] = await getDb()
      .select()
      .from(ibkrConnections)
      .where(eq(ibkrConnections.userId, u.userId));
    expect(conn).toMatchObject({ queryId: "2", autoBookSynced: true });
  });
});

/**
 * `POST /imports/:id/resolve-manual`: an assistant draft the user added through the By hand form
 * is closed as confirmed and linked to that transaction; nothing is written from the draft.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { instruments, screenshotImports, transactions } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb, getDb } from "../../src/db/client.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;
let alice: string;
let bob: string;
let depot: string;
let otherDepot: string;
let bobDepot: string;
let instrumentId: string;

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

const draft = (over: Record<string, unknown> = {}) => ({
  action: "buy",
  isin: "DE000HAND0001",
  quantity: "3",
  price: "101.25",
  currency: "EUR",
  executedAt: "2026-03-04",
  ...over,
});

async function propose(body: Record<string, unknown> = {}, token = alice) {
  const res = await app.inject({
    method: "POST",
    url: "/imports/propose",
    headers: auth(token),
    payload: { transactions: [draft()], ...body },
  });
  expect(res.statusCode).toBe(201);
  return res.json().importId as string;
}

/**
 * A draft that names a depot but is not in the ledger (as after a duplicate, or a failed write):
 * a proposal with a known depot writes its rows, so they are taken out again.
 */
async function proposeNaming(portfolioId: string) {
  const importId = await propose({ portfolioId });
  await getDb().delete(transactions).where(eq(transactions.importId, importId));
  await getDb()
    .update(screenshotImports)
    .set({ status: "draft" })
    .where(eq(screenshotImports.id, importId));
  return importId;
}

async function addByHand(portfolioId = depot, token = alice) {
  const res = await app.inject({
    method: "POST",
    url: `/portfolios/${portfolioId}/transactions`,
    headers: auth(token),
    payload: {
      type: "buy",
      instrumentId,
      quantity: "3",
      price: "101.30",
      currency: "EUR",
      executedAt: "2026-03-04T00:00:00.000Z",
    },
  });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}

const resolve = (importId: string, transactionId: string, token = alice) =>
  app.inject({
    method: "POST",
    url: `/imports/${importId}/resolve-manual`,
    headers: auth(token),
    payload: { transactionId },
  });
const importRow = async (id: string) =>
  (await getDb().select().from(screenshotImports).where(eq(screenshotImports.id, id)))[0]!;
const txRows = () => getDb().select().from(transactions);

/** The refusal changed nothing: the import keeps its status and no row got linked. */
async function expectRefused(
  res: Awaited<ReturnType<typeof resolve>>,
  code: number,
  error: string,
  importId: string,
  status = "draft",
) {
  expect([res.statusCode, res.json().error]).toEqual([code, error]);
  expect((await importRow(importId)).status).toBe(status);
  expect((await txRows()).filter((t) => t.importId === importId)).toHaveLength(0);
}

beforeAll(async () => {
  const kp = await generateKeyPair("ES256");
  privateKey = kp.privateKey;
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.RATE_LIMIT_MAX = "10000";
  app = await buildApp({ authKey: kp.publicKey });
  alice = await jwt("hand-alice");
  bob = await jwt("hand-bob");
  const mk = async (token: string, name: string) => {
    const res = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(token),
      payload: { name, baseCurrency: "EUR" },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  };
  depot = await mk(alice, "Hand Depot");
  otherDepot = await mk(alice, "Second Depot");
  bobDepot = await mk(bob, "Other Depot");
  const [row] = await getDb()
    .insert(instruments)
    .values({
      symbol: "HAND",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Hand Test AG",
      isin: "DE000HAND0001",
    })
    .returning();
  instrumentId = row!.id;
});
afterAll(async () => {
  await app.close();
  await closeDb();
});
beforeEach(async () => {
  await getDb().delete(transactions);
  await getDb().delete(screenshotImports);
});

describe("POST /imports/:importId/resolve-manual", () => {
  it("marks the import confirmed and links the transaction, writing nothing new", async () => {
    const importId = await propose();
    const transactionId = await addByHand();
    const res = await resolve(importId, transactionId);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      importId,
      status: "confirmed",
      transactionId,
      portfolioId: depot,
    });
    const rows = await txRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: transactionId, importId, price: "101.30" });
    expect(await importRow(importId)).toMatchObject({ status: "confirmed", portfolioId: depot });
  });

  it("shows as already added in the import responses and cannot be confirmed again", async () => {
    const importId = await propose();
    // Prime the cached list and detail, so a stale entry would show.
    const get = (url: string) => app.inject({ method: "GET", url, headers: auth(alice) });
    expect((await get("/imports")).json()[0].status).toBe("draft");
    expect((await get(`/imports/${importId}`)).json().status).toBe("draft");
    await resolve(importId, await addByHand());

    expect((await get("/imports")).json()).toMatchObject([
      { id: importId, status: "confirmed", portfolioId: depot, count: 1 },
    ]);
    expect((await get(`/imports/${importId}`)).json()).toMatchObject({
      status: "confirmed",
      portfolioId: depot,
    });
    const post = (url: string, payload: Record<string, unknown> = {}) =>
      app.inject({ method: "POST", url, headers: auth(alice), payload });
    for (const res of [
      await post(`/imports/${importId}/confirm`, { transactions: [draft()] }),
      await post(`/imports/${importId}/materialize`, { portfolioId: depot }),
      await post(`/imports/${importId}/discard`),
    ]) {
      expect([res.statusCode, res.json().error]).toEqual([409, "already_confirmed"]);
    }
    expect(await txRows()).toHaveLength(1);
  });

  it("keeps the import confirmed when the same content is proposed again", async () => {
    const importId = await propose();
    await resolve(importId, await addByHand());
    const again = await app.inject({
      method: "POST",
      url: "/imports/propose",
      headers: auth(alice),
      payload: { transactions: [draft()] },
    });
    expect(again.json()).toMatchObject({ importId, alreadyConfirmed: true });
    expect((await importRow(importId)).status).toBe("confirmed");
  });

  it("removes the linked transaction when the import is undone", async () => {
    const importId = await propose();
    await resolve(importId, await addByHand());
    const res = await app.inject({
      method: "DELETE",
      url: `/imports/${importId}`,
      headers: auth(alice),
    });
    expect(res.json()).toEqual({ removed: 1 });
    expect(await txRows()).toHaveLength(0);
  });

  it("refuses a second call", async () => {
    const importId = await propose();
    const transactionId = await addByHand();
    expect((await resolve(importId, transactionId)).statusCode).toBe(200);
    const second = await resolve(importId, transactionId);
    expect([second.statusCode, second.json().error]).toEqual([409, "already_confirmed"]);
    expect((await txRows())[0]!.importId).toBe(importId);
  });

  it("lets only one of two concurrent calls through", async () => {
    const importId = await propose();
    const [a, b] = [await addByHand(), await addByHand()];
    const results = await Promise.all([resolve(importId, a), resolve(importId, b)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await txRows()).filter((t) => t.importId === importId)).toHaveLength(1);
  });

  it("refuses a discarded import", async () => {
    const importId = await propose();
    await app.inject({
      method: "POST",
      url: `/imports/${importId}/discard`,
      headers: auth(alice),
    });
    await expectRefused(
      await resolve(importId, await addByHand()),
      409,
      "not_draft",
      importId,
      "discarded",
    );
  });

  it("refuses an import that is not from the assistant", async () => {
    const [imp] = await getDb()
      .insert(screenshotImports)
      .values({
        userId: (await importRow(await propose())).userId,
        parser: "csv",
        parsedJson: { drafts: [draft()] },
      })
      .returning();
    await expectRefused(
      await resolve(imp!.id, await addByHand()),
      409,
      "not_resolvable_by_hand",
      imp!.id,
    );
  });

  it("refuses a draft with several rows", async () => {
    const importId = await propose({ transactions: [draft(), draft({ quantity: "4" })] });
    await expectRefused(
      await resolve(importId, await addByHand()),
      409,
      "not_resolvable_by_hand",
      importId,
    );
  });

  it("does not reveal another user's import or transaction", async () => {
    const importId = await propose();
    const foreignTx = await addByHand(bobDepot, bob);
    await expectRefused(await resolve(importId, foreignTx), 404, "transaction_not_found", importId);
    await expectRefused(await resolve(importId, foreignTx, bob), 404, "import_not_found", importId);
  });

  it("moves the import to the depot of a transaction added to another depot", async () => {
    const importId = await proposeNaming(depot);
    const get = (url: string) => app.inject({ method: "GET", url, headers: auth(alice) });
    // Prime the cached list and detail, so the old depot would show if they stayed stale.
    expect((await get("/imports")).json()[0].portfolioId).toBe(depot);
    expect((await get(`/imports/${importId}`)).json().portfolioId).toBe(depot);
    const transactionId = await addByHand(otherDepot);
    const res = await resolve(importId, transactionId);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      importId,
      status: "confirmed",
      transactionId,
      portfolioId: otherDepot,
    });
    expect(await importRow(importId)).toMatchObject({
      status: "confirmed",
      portfolioId: otherDepot,
    });
    expect((await txRows())[0]).toMatchObject({ importId, portfolioId: otherDepot });
    expect((await get("/imports")).json()).toMatchObject([
      { id: importId, status: "confirmed", portfolioId: otherDepot },
    ]);
    expect((await get(`/imports/${importId}`)).json()).toMatchObject({
      status: "confirmed",
      portfolioId: otherDepot,
    });
    // The same content, still naming the first depot, is the same import: not a new draft.
    const again = await app.inject({
      method: "POST",
      url: "/imports/propose",
      headers: auth(alice),
      payload: { transactions: [draft()], portfolioId: depot },
    });
    expect(again.json()).toMatchObject({
      importId,
      alreadyConfirmed: true,
      portfolioId: otherDepot,
    });
    // Undo removes the transaction from the depot it was added to.
    const undo = await app.inject({
      method: "DELETE",
      url: `/imports/${importId}`,
      headers: auth(alice),
    });
    expect(undo.json()).toEqual({ removed: 1 });
    expect(await txRows()).toHaveLength(0);
  });

  it("treats the same content proposed for the new depot as a new draft", async () => {
    const importId = await proposeNaming(depot);
    expect((await resolve(importId, await addByHand(otherDepot))).statusCode).toBe(200);
    // The content hash covers the depot the proposal names, so this is not the moved import.
    const again = await app.inject({
      method: "POST",
      url: "/imports/propose",
      headers: auth(alice),
      payload: { transactions: [draft()], portfolioId: otherDepot },
    });
    expect(again.statusCode).toBe(201);
    expect(again.json().importId).not.toBe(importId);
    expect(again.json().alreadyConfirmed).toBeFalsy();
    // The hand-added transaction is there now: a likely duplicate, so it stays an import draft.
    expect(again.json()).toMatchObject({ materialized: false, likelyDuplicates: 1 });
    expect(await importRow(again.json().importId)).toMatchObject({
      status: "draft",
      portfolioId: otherDepot,
    });
    expect(await importRow(importId)).toMatchObject({
      status: "confirmed",
      portfolioId: otherDepot,
    });
  });

  it("answers 404 for another user's depot when the draft names one", async () => {
    const importId = await proposeNaming(depot);
    await expectRefused(
      await resolve(importId, await addByHand(bobDepot, bob)),
      404,
      "transaction_not_found",
      importId,
    );
    expect((await importRow(importId)).portfolioId).toBe(depot);
  });

  it("refuses a transaction that another import owns, or that was not entered by hand", async () => {
    const first = await propose();
    const linked = await addByHand();
    await resolve(first, linked);
    const importId = await propose({ transactions: [draft({ quantity: "5" })] });
    await expectRefused(await resolve(importId, linked), 409, "transaction_not_linkable", importId);

    const synced = await addByHand();
    await getDb().update(transactions).set({ source: "pytr" }).where(eq(transactions.id, synced));
    await expectRefused(await resolve(importId, synced), 409, "transaction_not_linkable", importId);
  });

  it("is refused for a read-scoped token", async () => {
    const minted = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(alice),
      payload: { name: "reader", scope: "read" },
    });
    const importId = await propose();
    const res = await resolve(importId, await addByHand(), minted.json().token);
    expect(res.statusCode).toBe(403);
    expect((await importRow(importId)).status).toBe("draft");
  });
});

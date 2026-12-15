/** Display order of account holders and of a holder's depots (`sortOrder`). */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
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

async function mkHolder(t: string, name: string) {
  const res = await app.inject({
    method: "POST",
    url: "/account-holders",
    headers: auth(t),
    payload: { name, type: "other" },
  });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}
async function mkDepot(t: string, name: string, accountHolderId: string | null) {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name, baseCurrency: "EUR", accountHolderId },
  });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}
const holderIds = async (t: string) =>
  (await app.inject({ method: "GET", url: "/account-holders", headers: auth(t) }))
    .json()
    .map((h: { id: string }) => h.id) as string[];
const depotIds = async (t: string, holderId: string) =>
  (await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) }))
    .json()
    .filter((p: { accountHolderId: string | null }) => p.accountHolderId === holderId)
    .map((p: { id: string }) => p.id) as string[];
const putHolders = (t: string, ids: string[]) =>
  app.inject({ method: "PUT", url: "/account-holders/order", headers: auth(t), payload: { ids } });
const putDepots = (t: string, holderId: string, ids: string[]) =>
  app.inject({
    method: "PUT",
    url: `/account-holders/${holderId}/portfolios/order`,
    headers: auth(t),
    payload: { ids },
  });

describe("display order of holders and depots", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
  });
  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("appends a new holder and a new depot, and lists them in that order", async () => {
    const t = await jwt("ord-append");
    const a = await mkHolder(t, "A");
    const b = await mkHolder(t, "B");
    const c = await mkHolder(t, "C");
    expect(await holderIds(t)).toEqual([a, b, c]);
    const list = (
      await app.inject({ method: "GET", url: "/account-holders", headers: auth(t) })
    ).json();
    expect(list.map((h: { sortOrder: number }) => h.sortOrder)).toEqual([0, 1, 2]);

    const d1 = await mkDepot(t, "D1", a);
    const d2 = await mkDepot(t, "D2", a);
    const other = await mkDepot(t, "Other", b);
    expect(await depotIds(t, a)).toEqual([d1, d2]);
    expect(await depotIds(t, b)).toEqual([other]);
  });

  it("reorders holders from the array position", async () => {
    const t = await jwt("ord-holders");
    const a = await mkHolder(t, "A");
    const b = await mkHolder(t, "B");
    const c = await mkHolder(t, "C");
    const res = await putHolders(t, [c, a, b]);
    expect(res.statusCode).toBe(204);
    expect(await holderIds(t)).toEqual([c, a, b]);
    // A holder created afterwards goes last.
    const d = await mkHolder(t, "D");
    expect(await holderIds(t)).toEqual([c, a, b, d]);
  });

  it("reorders one holder's depots and leaves other holders' depots alone", async () => {
    const t = await jwt("ord-depots");
    const h1 = await mkHolder(t, "H1");
    const h2 = await mkHolder(t, "H2");
    const a = await mkDepot(t, "a", h1);
    const b = await mkDepot(t, "b", h1);
    const c = await mkDepot(t, "c", h1);
    const x = await mkDepot(t, "x", h2);
    const y = await mkDepot(t, "y", h2);
    expect((await putDepots(t, h1, [c, b, a])).statusCode).toBe(204);
    expect(await depotIds(t, h1)).toEqual([c, b, a]);
    expect(await depotIds(t, h2)).toEqual([x, y]);
  });

  it("appends a depot that changes holder to the new holder's list", async () => {
    const t = await jwt("ord-move");
    const h1 = await mkHolder(t, "H1");
    const h2 = await mkHolder(t, "H2");
    const a = await mkDepot(t, "a", h1);
    const b = await mkDepot(t, "b", h1);
    const x = await mkDepot(t, "x", h2);
    const patch = await app.inject({
      method: "PATCH",
      url: `/portfolios/${a}`,
      headers: auth(t),
      payload: { accountHolderId: h2 },
    });
    expect(patch.statusCode).toBe(200);
    expect(await depotIds(t, h2)).toEqual([x, a]);
    expect(await depotIds(t, h1)).toEqual([b]);
    // Saving the same holder again keeps the place.
    await app.inject({
      method: "PATCH",
      url: `/portfolios/${x}`,
      headers: auth(t),
      payload: { accountHolderId: h2, name: "x2" },
    });
    expect(await depotIds(t, h2)).toEqual([x, a]);
  });

  it("rejects a foreign, unknown, missing or repeated id and changes nothing", async () => {
    const t = await jwt("ord-bad");
    const intruder = await jwt("ord-bad-other");
    const a = await mkHolder(t, "A");
    const b = await mkHolder(t, "B");
    const foreign = await mkHolder(intruder, "F");
    const d1 = await mkDepot(t, "d1", a);
    const d2 = await mkDepot(t, "d2", a);
    const foreignDepot = await mkDepot(intruder, "fd", foreign);

    for (const ids of [
      [b, foreign],
      [b],
      [b, a, a],
      [b, a, "00000000-0000-0000-0000-000000000000"],
      [b, a, foreign],
    ]) {
      expect((await putHolders(t, ids)).statusCode).toBe(400);
    }
    expect((await putHolders(t, ["not-a-uuid"])).statusCode).toBe(400);
    expect(await holderIds(t)).toEqual([a, b]);
    expect(await holderIds(intruder)).toEqual([foreign]);

    for (const ids of [[d2], [d2, d1, foreignDepot], [d2, d2], [foreignDepot, d1]]) {
      expect((await putDepots(t, a, ids)).statusCode).toBe(400);
    }
    expect(await depotIds(t, a)).toEqual([d1, d2]);
    // Another user's holder is a 404, not an order change.
    expect((await putDepots(t, foreign, [foreignDepot])).statusCode).toBe(404);
    expect(await depotIds(intruder, foreign)).toEqual([foreignDepot]);
  });

  it("blocks both order routes for a read-scoped token", async () => {
    const t = await jwt("ord-pat");
    const a = await mkHolder(t, "A");
    const b = await mkHolder(t, "B");
    const d1 = await mkDepot(t, "d1", a);
    const d2 = await mkDepot(t, "d2", a);
    const mint = async (scope: "read" | "write") =>
      (
        await app.inject({
          method: "POST",
          url: "/me/tokens",
          headers: auth(t),
          payload: { name: `t-${scope}`, scope },
        })
      ).json().token as string;
    const read = await mint("read");
    const write = await mint("write");

    expect((await putHolders(read, [b, a])).statusCode).toBe(403);
    expect((await putDepots(read, a, [d2, d1])).statusCode).toBe(403);
    expect(await holderIds(t)).toEqual([a, b]);
    expect(await depotIds(t, a)).toEqual([d1, d2]);

    expect((await putHolders(write, [b, a])).statusCode).toBe(204);
    expect(await holderIds(t)).toEqual([b, a]);
  });
});

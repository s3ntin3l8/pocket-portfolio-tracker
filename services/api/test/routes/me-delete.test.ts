/**
 * `DELETE /me`: a user deleting their own account.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { randomBytes } from "node:crypto";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import {
  adminAuditLog,
  apiTokens,
  documents,
  portfolios,
  transactions,
  users,
} from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { hashPassword, hashToken } from "../../src/plugins/auth.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
const PASSWORD = "correct-horse-battery"; // pragma: allowlist secret

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function oidcToken(sub: string, email: string) {
  return new SignJWT({ email })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

// Each request comes from its own address, so the route's rate limit never couples tests.
let caller = 0;
const nextAddress = () => `10.0.${Math.floor(++caller / 250)}.${caller % 250}`;

const deleteMe = (token: string, payload?: object) =>
  app.inject({
    method: "DELETE",
    url: "/me",
    headers: auth(token),
    remoteAddress: nextAddress(),
    ...(payload ? { payload } : {}),
  });

/** A local account with one depot, one transaction and one stored document. */
async function localUser(opts: { isAdmin?: boolean } = {}) {
  const email = `${randomBytes(6).toString("hex")}@test.example`;
  const [user] = await app.db
    .insert(users)
    .values({
      authSub: `local|${email}`,
      email,
      passwordHash: hashPassword(PASSWORD),
      isAdmin: opts.isAdmin ?? false,
    })
    .returning();
  const [portfolio] = await app.db
    .insert(portfolios)
    .values({ userId: user.id, name: "Depot" })
    .returning();
  await app.db.insert(transactions).values({
    portfolioId: portfolio.id,
    type: "buy",
    quantity: "5",
    price: "50",
    currency: "EUR",
    executedAt: new Date(),
  });
  const storageKey = `test/${user.id}.pdf`;
  await app.storage.put(storageKey, Buffer.from("%PDF-1.4"), { mimeType: "application/pdf" });
  await app.db.insert(documents).values({
    userId: user.id,
    storageKey,
    mimeType: "application/pdf",
    sizeBytes: 8,
  });
  const login = await app.inject({
    method: "POST",
    url: "/auth/local/login",
    remoteAddress: nextAddress(),
    payload: { email, password: PASSWORD },
  });
  expect(login.statusCode).toBe(200);
  return {
    id: user.id,
    email,
    authSub: user.authSub,
    portfolioId: portfolio.id,
    storageKey,
    token: (login.json() as { accessToken: string }).accessToken,
  };
}

/** How much of an account is still there. */
async function remains(u: { id: string; portfolioId: string; storageKey: string }) {
  return {
    users: (await app.db.select().from(users).where(eq(users.id, u.id))).length,
    portfolios: (await app.db.select().from(portfolios).where(eq(portfolios.userId, u.id))).length,
    transactions: (
      await app.db.select().from(transactions).where(eq(transactions.portfolioId, u.portfolioId))
    ).length,
    documents: (await app.db.select().from(documents).where(eq(documents.userId, u.id))).length,
    file: await app.storage.exists(u.storageKey),
  };
}

const ALL = { users: 1, portfolios: 1, transactions: 1, documents: 1, file: true };
const NOTHING = { users: 0, portfolios: 0, transactions: 0, documents: 0, file: false };

describe("DELETE /me", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.AUTH_LOCAL_SECRET = randomBytes(36).toString("base64");
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
  });

  beforeEach(async () => {
    await app.db.delete(users);
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.AUTH_LOCAL_SECRET;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("deletes the caller's account and files, ends the session and leaves others alone", async () => {
    const me = await localUser();
    const other = await localUser();
    expect(await remains(me)).toEqual(ALL);

    const res = await deleteMe(me.token, { password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ deleted: true });

    expect(await remains(me)).toEqual(NOTHING);
    expect(await remains(other)).toEqual(ALL);
    const after = await app.inject({ method: "GET", url: "/me", headers: auth(me.token) });
    expect(after.statusCode).toBe(401);

    const log = await app.db
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.target, me.authSub));
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      actorSub: me.authSub,
      action: "delete_own_account",
      meta: { docCount: 1 },
    });
  });

  it.each(["read", "write"] as const)("refuses a %s personal access token", async (scope) => {
    const me = await localUser();
    const secret = `pt_${randomBytes(24).toString("base64url")}`;
    await app.db.insert(apiTokens).values({
      userId: me.id,
      name: "t",
      scope,
      tokenHash: hashToken(secret),
      tokenPrefix: secret.slice(0, 12),
    });

    const res = await deleteMe(secret, { password: PASSWORD });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      error: scope === "read" ? "read_only_token" : "interactive_session_required",
    });
    expect(await remains(me)).toEqual(ALL);
  });

  it.each([
    ["a wrong password", { password: "not-the-password" }], // pragma: allowlist secret
    ["its e-mail instead of the password", "email"],
    ["no body", undefined],
  ])("refuses %s and deletes nothing", async (_name, payload) => {
    const me = await localUser();
    const res = await deleteMe(
      me.token,
      payload === "email" ? { email: me.email } : (payload as object | undefined),
    );
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "confirmation_mismatch" });
    expect(await remains(me)).toEqual(ALL);
  });

  it("confirms a single sign-on account by its e-mail, ignoring case", async () => {
    const token = await oidcToken("sso-user", "Sso.User@test.example");
    expect((await app.inject({ method: "GET", url: "/me", headers: auth(token) })).statusCode).toBe(
      200,
    );

    for (const payload of [{ email: "someone@test.example" }, { password: PASSWORD }]) {
      const res = await deleteMe(token, payload);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: "confirmation_mismatch" });
    }
    expect(await app.db.select().from(users)).toHaveLength(1);

    const res = await deleteMe(token, { email: " sso.user@TEST.example " });
    expect(res.statusCode).toBe(200);
    expect(await app.db.select().from(users)).toHaveLength(0);
  });

  it("never confirms an account with no stored e-mail by an empty one", async () => {
    const token = await oidcToken("sso-no-email", "");
    expect((await app.inject({ method: "GET", url: "/me", headers: auth(token) })).statusCode).toBe(
      200,
    );
    await app.db.update(users).set({ email: "" });

    for (const payload of [undefined, {}, { email: "" }, { email: "  " }]) {
      expect((await deleteMe(token, payload)).statusCode).toBe(400);
    }
    expect(await app.db.select().from(users)).toHaveLength(1);
  });

  it("rate-limits guesses like a password change", async () => {
    const me = await localUser();
    const guess = () =>
      app.inject({
        method: "DELETE",
        url: "/me",
        headers: auth(me.token),
        remoteAddress: "10.9.9.9",
        payload: { password: "guess" }, // pragma: allowlist secret
      });
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) codes.push((await guess()).statusCode);
    expect(codes).toContain(429);
    expect(codes).not.toContain(200);
  });

  it("refuses the only admin while other users exist", async () => {
    const admin = await localUser({ isAdmin: true });
    const member = await localUser();

    const res = await deleteMe(admin.token, { password: PASSWORD });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "last_admin" });
    expect(await remains(admin)).toEqual(ALL);
    expect(await remains(member)).toEqual(ALL);
  });

  it("lets one of two admins go, then refuses the one who is left", async () => {
    const first = await localUser({ isAdmin: true });
    const second = await localUser({ isAdmin: true });
    await localUser();

    const results = await Promise.all([
      deleteMe(first.token, { password: PASSWORD }),
      deleteMe(second.token, { password: PASSWORD }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  });

  it("lets a sole user delete themselves and reopens first-run setup", async () => {
    const me = await localUser({ isAdmin: true });

    expect((await deleteMe(me.token, { password: PASSWORD })).statusCode).toBe(200);

    const setup = await app.inject({
      method: "POST",
      url: "/auth/local/setup",
      remoteAddress: nextAddress(),
      payload: { email: "fresh@test.example", password: PASSWORD },
    });
    expect(setup.statusCode).toBe(200);
  });
});

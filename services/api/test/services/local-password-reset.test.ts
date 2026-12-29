import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { users, apiTokens, adminAuditLog } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { hashPassword, hashToken } from "../../src/plugins/auth.js";
import { resetLocalPassword } from "../../src/services/local-password-reset.js";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;

const OLD_PASSWORD = randomBytes(12).toString("hex");

const login = (email: string, password: string) =>
  app.inject({ method: "POST", url: "/auth/local/login", payload: { email, password } });

async function seed(email: string, authSub: string, password: string | null) {
  const [user] = await app.db
    .insert(users)
    .values({ authSub, email, passwordHash: password ? hashPassword(password) : null })
    .returning();
  await app.db.insert(apiTokens).values({
    userId: user.id,
    name: "t",
    scope: "read",
    tokenHash: hashToken(`pt_${randomBytes(24).toString("base64url")}`),
    tokenPrefix: "pt_test",
  });
  return user;
}

const userRow = async (id: string) =>
  (await app.db.select().from(users).where(eq(users.id, id)))[0];
const tokensOf = (id: string) => app.db.select().from(apiTokens).where(eq(apiTokens.userId, id));
const auditFor = (id: string) =>
  app.db.select().from(adminAuditLog).where(eq(adminAuditLog.target, id));

describe("resetLocalPassword", () => {
  beforeAll(async () => {
    process.env.AUTH_LOCAL_SECRET = randomBytes(32).toString("hex");
    app = await buildApp();
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTH_LOCAL_SECRET;
  });

  it("replaces the password, ends sessions, deletes tokens and writes an audit row", async () => {
    const email = "admin@test.example";
    const user = await seed(email, `local|${email}`, OLD_PASSWORD);
    const oldSession = (await login(email, OLD_PASSWORD)).json().accessToken as string;
    // Session revocation compares whole seconds.
    await new Promise((resolve) => setTimeout(resolve, 1100));

    // Normalized like login: surrounding space and capitals don't matter.
    const result = await resetLocalPassword(app.db, "  Admin@Test.Example ");
    if (result.status !== "reset") throw new Error(result.status);

    expect((await login(email, result.tempPassword)).statusCode).toBe(200);
    expect((await login(email, OLD_PASSWORD)).statusCode).toBe(401);
    const stale = await app.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: `Bearer ${oldSession}` },
    });
    expect(stale.statusCode).toBe(401);
    expect(await tokensOf(user.id)).toHaveLength(0);

    const audit = await auditFor(user.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorSub: "cli", action: "cli_set_password" });
    expect(JSON.stringify(audit)).not.toContain(result.tempPassword);
  });

  it("reports an unknown e-mail and changes nothing", async () => {
    const before = await app.db.select().from(users);
    const tokens = await app.db.select().from(apiTokens);
    const audit = await app.db.select().from(adminAuditLog);

    expect(await resetLocalPassword(app.db, "nobody@test.example")).toEqual({
      status: "not_found",
    });

    expect(await app.db.select().from(users)).toEqual(before);
    expect(await app.db.select().from(apiTokens)).toEqual(tokens);
    expect(await app.db.select().from(adminAuditLog)).toEqual(audit);
  });

  it("refuses an OIDC-only user unless allowLocalFallback is passed", async () => {
    const email = "oidc@test.example";
    const user = await seed(email, "oidc|only-user", null);

    expect(await resetLocalPassword(app.db, email)).toEqual({ status: "refused" });
    expect((await userRow(user.id)).passwordHash).toBeNull();
    expect(await tokensOf(user.id)).toHaveLength(1);
    expect(await auditFor(user.id)).toHaveLength(0);

    const result = await resetLocalPassword(app.db, email, { allowLocalFallback: true });
    if (result.status !== "reset") throw new Error(result.status);
    expect((await login(email, result.tempPassword)).statusCode).toBe(200);
    expect((await auditFor(user.id))[0].meta).toMatchObject({
      allowLocalFallback: true,
      oidcOnly: true,
    });
  });
});

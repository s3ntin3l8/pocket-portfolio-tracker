import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { adminAuditLog, users } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
const ADMIN_GROUP = "portfolio-admins";

type App = Awaited<ReturnType<typeof buildApp>>;

let app: App;
let privateKey: CryptoKey;

async function auth(sub: string, groups?: string[]) {
  const token = await new SignJWT({ email: `${sub}@example.com`, ...(groups ? { groups } : {}) })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
  return { authorization: `Bearer ${token}` };
}

describe("GET /admin/audit", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.AUTHENTIK_ADMIN_GROUP = ADMIN_GROUP;
    app = await buildApp({ authKey: kp.publicKey });
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.AUTHENTIK_ADMIN_GROUP;
  });

  it("returns entries newest first with the actor's e-mail, null once the actor is deleted", async () => {
    const admin = await auth("audit-admin", [ADMIN_GROUP]);
    const gone = await auth("audit-gone", [ADMIN_GROUP]);
    // The first request of each creates its user row.
    await app.inject({ method: "GET", url: "/me", headers: admin });
    await app.inject({ method: "GET", url: "/me", headers: gone });
    await app.db.insert(adminAuditLog).values([
      {
        actorSub: "audit-gone",
        action: "trigger_job",
        target: "scrape-antam",
        at: new Date("2026-01-01T00:00:00Z"),
      },
      {
        actorSub: "audit-admin",
        action: "create_user",
        target: "someone",
        meta: { isAdmin: false },
        at: new Date("2026-01-02T00:00:00Z"),
      },
    ]);
    await app.db.delete(users).where(eq(users.authSub, "audit-gone"));

    const res = await app.inject({ method: "GET", url: "/admin/audit", headers: admin });
    expect(res.statusCode).toBe(200);
    const entries = res.json() as Record<string, unknown>[];
    expect(entries).toMatchObject([
      {
        actorSub: "audit-admin",
        actorEmail: "audit-admin@example.com",
        action: "create_user",
        meta: { isAdmin: false },
        at: "2026-01-02T00:00:00.000Z",
      },
      { actorSub: "audit-gone", actorEmail: null, action: "trigger_job" },
    ]);
    // The e-mail is the only user field the join adds.
    expect(Object.keys(entries[0]!).sort()).toEqual(
      ["action", "actorEmail", "actorSub", "at", "id", "meta", "target"].sort(),
    );
  });

  it("refuses a non-admin with 403", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/admin/audit",
      headers: await auth("audit-plain"),
    });
    expect(res.statusCode).toBe(403);
  });
});

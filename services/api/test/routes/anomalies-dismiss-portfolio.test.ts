import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { trConnections, dismissedPortfolioAnomalies } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { clearDerivationCache } from "../../src/lib/derivation-cache.js";
import { anomalyFingerprint } from "../../src/services/anomaly-dismissal.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
type Listed = {
  code: string;
  fingerprint?: string;
  dismissed?: boolean;
  meta?: Record<string, unknown>;
};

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

const reconciliation = (diff: string) => ({
  cash: [{ currency: "EUR", reported: "100", derived: "90", diff }],
  positions: [{ isin: "XS0000000001", reported: "2", derived: "1", diff: "1" }],
});

/** A sync moves the figure; syncs don't clear the derivation cache, so the test does. */
async function setGap(portfolioId: string, diff: string) {
  await app.db
    .update(trConnections)
    .set({ lastReconciliation: reconciliation(diff) })
    .where(eq(trConnections.portfolioId, portfolioId));
  clearDerivationCache();
}

async function setup(sub: string) {
  const t = await token(sub);
  const me = await app.inject({ method: "GET", url: "/me", headers: auth(t) });
  const created = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name: "Recon", baseCurrency: "EUR" },
  });
  const portfolioId = created.json().id as string;
  await app.db.insert(trConnections).values({
    userId: me.json().id,
    portfolioId,
    phoneEnc: "x",
    pinEnc: "x",
    status: "connected",
    lastReconciliation: reconciliation("10"),
  });
  clearDerivationCache();
  return { t, portfolioId };
}

async function list(t: string, url: string): Promise<Listed[]> {
  const res = await app.inject({ method: "GET", url, headers: auth(t) });
  expect(res.statusCode).toBe(200);
  return res.json().anomalies;
}

const anomaliesOf = (t: string, portfolioId: string) =>
  list(t, `/portfolios/${portfolioId}/anomalies`);
const find = (items: Listed[], code: string) => items.find((a) => a.code === code)!;
const ref = (a: Listed) => ({ code: a.code, fingerprint: a.fingerprint! });

function send(method: "POST" | "DELETE", t: string, portfolioId: string, items: unknown[]) {
  return app.inject({
    method,
    url: `/portfolios/${portfolioId}/anomalies/dismiss`,
    headers: auth(t),
    payload: { items },
  });
}

describe("portfolio-level anomaly dismissal", () => {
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

  it("flags a dismissed gap on every list, without dropping it", async () => {
    const { t, portfolioId } = await setup("flag");
    const gap = find(await anomaliesOf(t, portfolioId), "reconciliation_gap");
    expect(gap.fingerprint).toBeDefined();
    expect(gap.dismissed).toBeUndefined();

    expect((await send("POST", t, portfolioId, [ref(gap)])).statusCode).toBe(204);
    // Idempotent.
    expect((await send("POST", t, portfolioId, [ref(gap)])).statusCode).toBe(204);

    for (const url of [
      `/portfolios/${portfolioId}/anomalies`,
      `/portfolios/${portfolioId}/holdings`,
      "/networth/anomalies",
    ]) {
      const items = await list(t, url);
      // Still reported (the assistant and integrity checks read these), only flagged.
      expect(find(items, "reconciliation_gap").dismissed).toBe(true);
      // The other gap of the same portfolio is untouched.
      expect(find(items, "position_gap").dismissed).toBeUndefined();
    }
  });

  it("shows the gap again when its amount changes", async () => {
    const { t, portfolioId } = await setup("changed");
    const gap = find(await anomaliesOf(t, portfolioId), "reconciliation_gap");
    await send("POST", t, portfolioId, [ref(gap)]);

    await setGap(portfolioId, "12");
    const changed = find(await anomaliesOf(t, portfolioId), "reconciliation_gap");
    expect(changed.dismissed).toBeUndefined();
    expect(changed.fingerprint).not.toBe(gap.fingerprint);

    await setGap(portfolioId, "10");
    expect(find(await anomaliesOf(t, portfolioId), "reconciliation_gap").dismissed).toBe(true);
  });

  it("refuses to dismiss a figure that is no longer reported", async () => {
    const { t, portfolioId } = await setup("stale");
    const items = await anomaliesOf(t, portfolioId);
    const gap = find(items, "reconciliation_gap");
    await setGap(portfolioId, "12");

    const res = await send("POST", t, portfolioId, [ref(find(items, "position_gap")), ref(gap)]);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("anomaly_changed");
    expect(
      await app.db
        .select()
        .from(dismissedPortfolioAnomalies)
        .where(eq(dismissedPortfolioAnomalies.portfolioId, portfolioId)),
    ).toHaveLength(0);
  });

  it("undo brings it back", async () => {
    const { t, portfolioId } = await setup("undo");
    const items = await anomaliesOf(t, portfolioId);
    const refs = [ref(find(items, "reconciliation_gap")), ref(find(items, "position_gap"))];
    await send("POST", t, portfolioId, refs);

    expect((await send("DELETE", t, portfolioId, [refs[0]])).statusCode).toBe(204);
    const after = await anomaliesOf(t, portfolioId);
    expect(find(after, "reconciliation_gap").dismissed).toBeUndefined();
    expect(find(after, "position_gap").dismissed).toBe(true);
  });

  it("rejects a portfolio that is not the caller's", async () => {
    const owner = await setup("owner");
    const stranger = await setup("stranger");
    const gap = ref(find(await anomaliesOf(owner.t, owner.portfolioId), "reconciliation_gap"));

    expect((await send("POST", stranger.t, owner.portfolioId, [gap])).statusCode).toBe(404);
    await send("POST", owner.t, owner.portfolioId, [gap]);
    expect((await send("DELETE", stranger.t, owner.portfolioId, [gap])).statusCode).toBe(404);
    expect(
      find(await anomaliesOf(owner.t, owner.portfolioId), "reconciliation_gap").dismissed,
    ).toBe(true);
  });

  it("is write-scoped", async () => {
    const { t, portfolioId } = await setup("readonly");
    const gap = ref(find(await anomaliesOf(t, portfolioId), "reconciliation_gap"));
    const pat = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(t),
      payload: { name: "ro", scope: "read" },
    });
    const readToken = pat.json().token as string;

    expect((await send("POST", readToken, portfolioId, [gap])).statusCode).toBe(403);
    expect((await send("DELETE", readToken, portfolioId, [gap])).statusCode).toBe(403);
    expect(find(await anomaliesOf(t, portfolioId), "reconciliation_gap").dismissed).toBeUndefined();
  });

  it("fingerprints only portfolio-level gaps, per broker", () => {
    const gap = (broker: string) =>
      anomalyFingerprint({
        code: "reconciliation_gap",
        severity: "warning",
        scope: "portfolio",
        meta: { broker, currency: "EUR", diff: "10" },
      });
    expect(gap("tr")).not.toBe(gap("ibkr"));
    expect(
      anomalyFingerprint({
        code: "unmapped_broker_events",
        severity: "warning",
        scope: "portfolio",
      }),
    ).toBeNull();
  });
});

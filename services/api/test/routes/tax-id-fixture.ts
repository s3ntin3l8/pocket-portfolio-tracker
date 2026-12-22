import { generateKeyPair, SignJWT } from "jose";
import { expect } from "vitest";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
export let app: App;
let privateKey: CryptoKey;

export async function token(sub: string) {
  return new SignJWT({ email: `${sub}@example.com` })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

export const auth = (t: string) => ({ authorization: `Bearer ${t}` });

export async function setTaxRegime(t: string, regime: "DE" | "ID") {
  const res = await app.inject({
    method: "PUT",
    url: "/me/preferences",
    headers: auth(t),
    payload: { taxRegime: regime },
  });
  expect(res.statusCode).toBe(200);
}

export async function seedTransaction(
  app: App,
  portfolioId: string,
  headers: Record<string, string>,
  payload: Record<string, unknown>,
) {
  const res = await app.inject({
    method: "POST",
    url: `/portfolios/${portfolioId}/transactions`,
    headers,
    payload,
  });
  if (res.statusCode !== 201) throw new Error(`seed tx failed: ${res.body}`);
  return res.json();
}

export async function createHolder(t: string, opts: Record<string, unknown> = {}): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/account-holders",
    headers: auth(t),
    payload: { name: "ID Holder", type: "self", ...opts },
  });
  return res.json().id as string;
}

export async function createPortfolio(
  t: string,
  opts: Record<string, unknown> = {},
): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name: "ID Portfolio", baseCurrency: "EUR", ...opts },
  });
  return res.json().id as string;
}

// Call from each describe's own beforeAll/afterAll, so every block gets its own app.
export async function setupTaxIdApp() {
  const kp = await generateKeyPair("ES256");
  privateKey = kp.privateKey;
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.RATE_LIMIT_MAX = "10000";
  app = await buildApp({ authKey: kp.publicKey });
}

export async function teardownTaxIdApp() {
  await app.close();
  closeDb();
}

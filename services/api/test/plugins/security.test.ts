import { describe, it, expect, afterEach, vi } from "vitest";
import fp from "fastify-plugin";
import { generateKeyPair, SignJWT } from "jose";
import { closeDb } from "../../src/db/client.js";
import { credentialHash } from "../../src/lib/verified-credentials.js";
import { buildApp } from "../../src/app.js";
import type * as EnvModule from "../../src/plugins/env.js";

// Hooks to stand in for a `.env` load, which is skipped under Vitest. `early` runs where
// buildApp calls loadDotenvEarly; `late` runs after Fastify is constructed but before the
// env plugin reads the environment. Both are no-ops unless a test sets them.
const dotenv = vi.hoisted(() => ({
  early: undefined as (() => void) | undefined,
  late: undefined as (() => void) | undefined,
}));
vi.mock("../../src/plugins/env.js", async (importOriginal) => {
  const actual = await importOriginal<typeof EnvModule>();
  return {
    ...actual,
    loadDotenvEarly: () => dotenv.early?.(),
    envPlugin: fp(async (app) => {
      dotenv.late?.();
      await app.register(actual.envPlugin);
    }),
  };
});

describe("security plugin", () => {
  afterEach(() => {
    delete process.env.RATE_LIMIT_MAX;
    delete process.env.TRUSTED_PROXY_CIDRS;
    delete process.env.CORS_ORIGIN;
    dotenv.early = undefined;
    dotenv.late = undefined;
  });

  it("sets security headers from helmet", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBeDefined();
    await app.close();
  });

  it("rate-limits requests beyond the configured max", async () => {
    process.env.RATE_LIMIT_MAX = "2";
    const app = await buildApp();

    const first = await app.inject({ method: "GET", url: "/health" });
    const second = await app.inject({ method: "GET", url: "/health" });
    const third = await app.inject({ method: "GET", url: "/health" });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(third.statusCode).toBe(429);
    await app.close();
  });

  it("uses forwarded IPs as independent buckets only from trusted proxies", async () => {
    process.env.RATE_LIMIT_MAX = "1";
    process.env.TRUSTED_PROXY_CIDRS = "127.0.0.1";
    const app = await buildApp();

    const first = await app.inject({
      method: "GET",
      url: "/health",
      headers: { "x-forwarded-for": "203.0.113.10" },
    });
    const second = await app.inject({
      method: "GET",
      url: "/health",
      headers: { "x-forwarded-for": "203.0.113.11" },
    });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    await app.close();
  });

  it("ignores forwarded IPs when no trusted proxy is configured", async () => {
    process.env.RATE_LIMIT_MAX = "1";
    const app = await buildApp();

    const first = await app.inject({
      method: "GET",
      url: "/health",
      headers: { "x-forwarded-for": "203.0.113.10" },
    });
    const second = await app.inject({
      method: "GET",
      url: "/health",
      headers: { "x-forwarded-for": "203.0.113.11" },
    });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(429);
    await app.close();
  });

  it("loads .env before trustProxy is built", async () => {
    process.env.RATE_LIMIT_MAX = "1";
    dotenv.early = () => {
      process.env.TRUSTED_PROXY_CIDRS = "127.0.0.1";
    };
    const app = await buildApp();
    const get = (ip: string) =>
      app.inject({ method: "GET", url: "/health", headers: { "x-forwarded-for": ip } });

    expect((await get("203.0.113.10")).statusCode).toBe(200);
    expect((await get("203.0.113.11")).statusCode).toBe(200);
    await app.close();
  });

  it("refuses to start when TRUSTED_PROXY_CIDRS differs from what trustProxy was built from", async () => {
    dotenv.late = () => {
      process.env.TRUSTED_PROXY_CIDRS = "127.0.0.1";
    };
    await expect(buildApp()).rejects.toThrow(/TRUSTED_PROXY_CIDRS changed after/);
  });

  it("counts made-up Bearer values against the caller's IP bucket", async () => {
    process.env.RATE_LIMIT_MAX = "2";
    const app = await buildApp();
    const get = (token: string) =>
      app.inject({ method: "GET", url: "/health", headers: { authorization: `Bearer ${token}` } });

    expect((await get("token-a")).statusCode).toBe(200);
    expect((await get("token-b")).statusCode).toBe(200);
    expect((await get("token-c")).statusCode).toBe(429);
    await app.close();
  });

  it("gives each verified credential its own bucket from the same IP", async () => {
    process.env.RATE_LIMIT_MAX = "2";
    const kp = await generateKeyPair("ES256");
    const app = await buildApp({ authKey: kp.publicKey });
    const token = (sub: string) =>
      new SignJWT({ email: `${sub}@example.com` })
        .setProtectedHeader({ alg: "ES256" })
        .setSubject(sub)
        .setIssuedAt()
        .setExpirationTime("1h")
        .sign(kp.privateKey);
    const [a, b] = [await token("limit-a"), await token("limit-b")];
    const get = (t?: string) =>
      app.inject({
        method: "GET",
        url: "/me",
        headers: t ? { authorization: `Bearer ${t}` } : {},
      });

    // The first request of each counts against the IP, which is then used up.
    expect((await get(a)).statusCode).toBe(200);
    expect((await get(b)).statusCode).toBe(200);
    expect((await get()).statusCode).toBe(429);
    for (const t of [a, b]) {
      expect((await get(t)).statusCode).toBe(200);
      expect((await get(t)).statusCode).toBe(200);
      expect((await get(t)).statusCode).toBe(429);
    }
    await app.close();
    await closeDb();
  });

  it("limits rotating made-up personal access tokens on an authenticated route", async () => {
    process.env.RATE_LIMIT_MAX = "2";
    const app = await buildApp();
    const get = (n: number) =>
      app.inject({
        method: "GET",
        url: "/me",
        headers: { authorization: `Bearer pt_made-up-${n}` },
      });

    expect((await get(1)).statusCode).toBe(401);
    expect((await get(2)).statusCode).toBe(401);
    expect((await get(3)).statusCode).toBe(429);
    await app.close();
    await closeDb();
  });

  it("limits rotating made-up tokens on the public storage route", async () => {
    const app = await buildApp();
    const get = (n: number) =>
      app.inject({
        method: "GET",
        url: "/storage/x?exp=1&sig=y",
        headers: { authorization: `Bearer pt_made-up-${n}` },
      });

    for (let n = 0; n < 60; n++) expect((await get(n)).statusCode).not.toBe(429);
    expect((await get(60)).statusCode).toBe(429);
    await app.close();
  });

  it("does not share verified credentials between app instances", async () => {
    const first = await buildApp();
    const second = await buildApp();
    first.verifiedCredentials.add("Bearer x");

    expect(second.verifiedCredentials.has(credentialHash("Bearer x"))).toBe(false);
    await first.close();
    await second.close();
  });

  it("reflects an allowlisted CORS origin", async () => {
    process.env.CORS_ORIGIN = "https://app.example.com";
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://app.example.com" },
    });
    expect(res.headers["access-control-allow-origin"]).toBe("https://app.example.com");
    await app.close();
  });

  it("allows PATCH on a preflight from an allowlisted origin", async () => {
    process.env.CORS_ORIGIN = "https://app.example.com";
    const app = await buildApp();
    const res = await app.inject({
      method: "OPTIONS",
      url: "/me",
      headers: {
        origin: "https://app.example.com",
        "access-control-request-method": "PATCH",
      },
    });
    expect(res.headers["access-control-allow-methods"]).toContain("PATCH");
    await app.close();
  });
});

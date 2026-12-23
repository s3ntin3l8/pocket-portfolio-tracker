/** The vision task's fallback provider: admin validation, the local-or-nothing rule, the parse. */
import crypto from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { desc, eq, like } from "drizzle-orm";
import { adminAuditLog, aiTaskSettings, providerCredentials } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb, getDb } from "../../src/db/client.js";
import { FallbackScreenshotParser } from "../../src/services/ai/fallback-parser.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
const ADMIN_GROUP = "portfolio-admins";
const LOCAL_URL = "http://192.168.1.20:11434";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;
let calls: string[] = [];
let upload = 0;
const receipts = mkdtempSync(path.join(tmpdir(), "ai-fallback-"));

async function headers(sub: string, groups?: string[]) {
  const t = await new SignJWT({ email: `${sub}@example.com`, ...(groups ? { groups } : {}) })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
  return { authorization: `Bearer ${t}` };
}
const admin = () => headers("fallback-admin", [ADMIN_GROUP]);

const patch = async (task: string, payload: object) =>
  app.inject({
    method: "PATCH",
    url: `/admin/ai/tasks/${task}`,
    headers: await admin(),
    payload,
  });

const setVision = (primary: [string, string], fallback: [string, string]) =>
  patch("vision", {
    provider: primary[0],
    model: primary[1],
    fallback: { provider: fallback[0], model: fallback[1] },
  });

const CLAUDE: [string, string] = ["claude", "claude-model"];
const GEMINI: [string, string] = ["gemini", "gemini-model"];
const OLLAMA: [string, string] = ["ollama", "local-model"];

const draft = {
  assetClass: "gold",
  action: "buy",
  name: "Antam Gold",
  quantity: "5",
  unit: "grams",
  price: "1150000",
  fees: "0",
  currency: "IDR",
  executedAt: "2026-02-08T00:00:00.000Z",
  confidence: 0.9,
};
const content = JSON.stringify({ transactions: [draft] });
const ok: Record<string, object> = {
  claude: { content: [{ type: "tool_use", input: { transactions: [draft] } }] },
  gemini: { candidates: [{ content: { parts: [{ text: content }] } }] },
  ollama: { choices: [{ message: { content } }] },
};

const providerOf = (url: string) =>
  url.includes("anthropic") ? "claude" : url.includes("googleapis") ? "gemini" : "ollama";

/** Each provider answers 200 unless given a status or an error to throw. */
function stubProviders(failures: Record<string, number | Error> = {}) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: unknown) => {
      const provider = providerOf(String(input));
      calls.push(provider);
      const failure = failures[provider];
      if (failure instanceof Error) throw failure;
      return new Response(JSON.stringify(ok[provider]), { status: failure ?? 200 });
    }),
  );
}

async function importImage() {
  const boundary = "----FallbackBoundary";
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    // Distinct bytes per upload, so none is deduplicated.
    Buffer.from(`image-${upload++}`),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return app.inject({
    method: "POST",
    url: "/imports/screenshot",
    headers: {
      ...(await headers("fallback-user")),
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload,
  });
}

const visionView = async () => {
  const res = await app.inject({ method: "GET", url: "/admin/ai", headers: await admin() });
  return (res.json().tasks as { task: string; fallback: unknown }[]).find(
    (t) => t.task === "vision",
  )!;
};

describe("vision fallback provider", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.AUTHENTIK_ADMIN_GROUP = ADMIN_GROUP;
    process.env.RATE_LIMIT_MAX = "10000";
    process.env.DB_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64url");
    // Receipts go to a temp folder, not to the default S3 endpoint.
    process.env.STORAGE_PROVIDER = "folder";
    process.env.STORAGE_FOLDER_PATH = receipts;
    app = await buildApp({ authKey: kp.publicKey });
  });
  afterAll(async () => {
    await app.close();
    await closeDb();
    for (const k of [
      "AUTHENTIK_ISSUER",
      "AUTHENTIK_AUDIENCE",
      "AUTHENTIK_ADMIN_GROUP",
      "RATE_LIMIT_MAX",
      "DB_ENCRYPTION_KEY",
      "STORAGE_PROVIDER",
      "STORAGE_FOLDER_PATH",
    ])
      delete process.env[k];
    rmSync(receipts, { recursive: true, force: true });
  });
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development"); // the DB-backed path
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    vi.stubEnv("GEMINI_API_KEY", "k");
    vi.stubEnv("OPENROUTER_API_KEY", "");
    vi.stubEnv("OLLAMA_BASE_URL", LOCAL_URL);
    vi.stubEnv("OPENAI_COMPAT_BASE_URL", "");
    stubProviders();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await getDb().delete(aiTaskSettings);
    await getDb().delete(providerCredentials).where(like(providerCredentials.provider, "ai:%"));
  });

  it.each([
    ["503", 503],
    ["429", 429],
    ["a failed request", new TypeError("fetch failed")],
    ["a timeout", new DOMException("timed out", "TimeoutError")],
    ["an aborted request", new DOMException("aborted", "AbortError")],
  ])("falls back once when the primary answers %s", async (_label, failure) => {
    expect((await setVision(CLAUDE, GEMINI)).statusCode).toBe(200);
    stubProviders({ claude: failure });
    const res = await importImage();
    expect(res.statusCode).toBe(201);
    expect(res.json().parser).toBe("gemini");
    expect(res.json().drafts).toHaveLength(1);
    expect(calls).toEqual(["claude", "gemini"]);
  });

  it("tags the import with the primary when it answers", async () => {
    await setVision(CLAUDE, GEMINI);
    const res = await importImage();
    expect(res.json().parser).toBe("claude");
    expect(calls).toEqual(["claude"]);
  });

  it.each([401, 403, 400])("does not fall back on a %i", async (status) => {
    await setVision(CLAUDE, GEMINI);
    stubProviders({ claude: status });
    const res = await importImage();
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({
      error: "screenshot_parse_failed",
      provider: "claude",
      providerStatus: status,
    });
    expect(calls).toEqual(["claude"]);
  });

  it("does not fall back when the answer can't be read", async () => {
    await setVision(CLAUDE, GEMINI);
    calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown) => {
        calls.push(providerOf(String(input)));
        return new Response("not json");
      }),
    );
    expect((await importImage()).statusCode).toBe(502);
    expect(calls).toEqual(["claude"]);
  });

  it.each(["ollama_pdf_not_supported", "claude_parser_not_configured"])(
    "does not fall back on %s",
    async (code) => {
      const parse = vi.fn();
      const parser = new FallbackScreenshotParser(
        {
          name: "primary",
          isConfigured: () => true,
          parse: async () => {
            throw new Error(code);
          },
        },
        { name: "secondary", isConfigured: () => true, parse },
      );
      await expect(parser.parse({ data: Buffer.from(""), mimeType: "image/png" })).rejects.toThrow(
        code,
      );
      expect(parse).not.toHaveBeenCalled();
    },
  );

  it("describes the primary's failure when both fail", async () => {
    await setVision(CLAUDE, GEMINI);
    stubProviders({ claude: 503, gemini: 401 });
    const res = await importImage();
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ provider: "claude", providerStatus: 503 });
    expect(calls).toEqual(["claude", "gemini"]);
  });

  it("allows a local fallback of a cloud primary", async () => {
    expect((await setVision(CLAUDE, OLLAMA)).statusCode).toBe(200);
    stubProviders({ claude: 503 });
    expect((await importImage()).json().parser).toBe("ollama");
    expect(calls).toEqual(["claude", "ollama"]);
  });

  it("refuses a non-local fallback of a local primary", async () => {
    const res = await setVision(OLLAMA, GEMINI);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("fallback_not_local");
  });

  it("refuses making the primary local while a cloud fallback stays stored", async () => {
    await setVision(CLAUDE, GEMINI);
    const kept = await patch("vision", { provider: "ollama", model: "local-model" });
    expect(kept.json().error).toBe("fallback_not_local");
    const cleared = await patch("vision", {
      provider: "ollama",
      model: "local-model",
      fallback: null,
    });
    expect(cleared.statusCode).toBe(200);
    expect((await visionView()).fallback).toBeNull();
  });

  it("never calls a cloud fallback after the primary's URL was repointed to a local one", async () => {
    // The primary is a remote Ollama when the fallback is saved, then moves onto the LAN.
    vi.stubEnv("OLLAMA_BASE_URL", "https://llm.example.com");
    expect((await setVision(OLLAMA, GEMINI)).statusCode).toBe(200);
    const repointed = await app.inject({
      method: "PUT",
      url: "/admin/ai/providers/ollama/credential",
      headers: await admin(),
      payload: { urlOverride: LOCAL_URL },
    });
    expect(repointed.statusCode).toBe(200);
    expect((await visionView()).fallback).toEqual({
      provider: "gemini",
      model: "gemini-model",
      usable: false,
      local: false,
    });
    stubProviders({ ollama: 503 });
    const res = await importImage();
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ provider: "ollama", providerStatus: 503 });
    expect(calls).toEqual(["ollama"]);
  });

  it("treats a primary URL without a scheme as local", async () => {
    vi.stubEnv("OLLAMA_BASE_URL", "localhost:11434");
    const res = await setVision(OLLAMA, GEMINI);
    expect(res.json().error).toBe("fallback_not_local");
  });

  it("shows, keeps, audits and clears the stored fallback", async () => {
    await setVision(CLAUDE, OLLAMA);
    const stored = { provider: "ollama", model: "local-model", usable: true, local: true };
    expect((await visionView()).fallback).toEqual(stored);

    await patch("vision", { provider: "claude", model: "other-model" });
    expect((await visionView()).fallback).toEqual(stored);
    const [audit] = await getDb()
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.action, "update_ai_task"))
      .orderBy(desc(adminAuditLog.at))
      .limit(1);
    expect(audit!.meta).toMatchObject({
      fallback: { provider: "ollama", model: "local-model" },
    });

    await patch("vision", { provider: null });
    expect((await visionView()).fallback).toBeNull();
    const [row] = await getDb().select().from(aiTaskSettings);
    expect([row!.fallbackProvider, row!.fallbackModel]).toEqual([null, null]);
  });

  it.each([
    ["chat", { provider: "claude", model: "m", fallback: { provider: "gemini", model: "m" } }],
  ])("refuses a fallback for %s", async (task, body) => {
    const res = await patch(task, body);
    expect(res.json().error).toBe("fallback_unsupported_task");
  });

  it.each([
    ["fallback_needs_primary", { provider: null, fallback: { provider: "gemini", model: "m" } }],
    ["unknown_provider", { fallback: { provider: "nope", model: "m" } }],
    ["provider_not_configured", { fallback: { provider: "openrouter", model: "m" } }],
    ["fallback_model_required", { fallback: { provider: "gemini", model: " " } }],
    ["fallback_model_required", { fallback: { provider: "gemini" } }],
    ["fallback_same_as_primary", { fallback: { provider: "claude", model: "claude-model" } }],
  ])("answers 400 %s", async (error, body) => {
    const res = await patch("vision", { provider: "claude", model: "claude-model", ...body });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe(error);
  });

  it("accepts the same provider with another model, and refuses a primary moved onto it", async () => {
    expect((await setVision(CLAUDE, ["claude", "second"])).statusCode).toBe(200);
    const res = await patch("vision", { provider: "claude", model: "second" });
    expect(res.json().error).toBe("fallback_same_as_primary");
  });

  it("refuses a non-admin", async () => {
    const res = await app.inject({
      method: "PATCH",
      url: "/admin/ai/tasks/vision",
      headers: await headers("fallback-user"),
      payload: { provider: "claude", model: "m", fallback: { provider: "gemini", model: "m" } },
    });
    expect(res.statusCode).toBe(403);
  });
});

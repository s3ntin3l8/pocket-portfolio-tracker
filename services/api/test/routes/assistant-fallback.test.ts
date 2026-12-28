/**
 * The chat task's fallback provider through `POST /assistant/chat`: stored settings, real
 * adapters, stubbed provider HTTP.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { like } from "drizzle-orm";
import { aiTaskSettings, providerCredentials } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb, getDb } from "../../src/db/client.js";
import { runChat, type ChatEvent } from "../../src/services/chat/loop.js";
import { ChatProviderError, type ChatProvider } from "../../src/services/chat/types.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
const ADMIN_GROUP = "portfolio-admins";
const LOCAL_URL = "http://192.168.1.20:11434";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;
let calls: string[] = [];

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
const user = () => headers("chat-fallback-user");

type Provider = "claude" | "openrouter" | "ollama";
/** What one chat call of a provider does: a status, a thrown error, or an SSE body. */
type Turn = number | Error | string;

const frames = (...data: object[]) => data.map((d) => `data: ${JSON.stringify(d)}\n\n`).join("");
const choice = (delta: object, finish?: string) => ({
  choices: [{ delta, ...(finish ? { finish_reason: finish } : {}) }],
});
const answer = (text: string) => frames(choice({ content: text }, "stop"));
/** A delta, then the stream ends without a finish: the adapter reports a broken turn. */
const cutOff = (text: string) => frames(choice({ content: text }));
const toolCall = frames(
  choice(
    { tool_calls: [{ index: 0, id: "t1", function: { name: "nope", arguments: "{}" } }] },
    "tool_calls",
  ),
);

/** Script the chat calls per provider; anything else (model lists) is a 404. */
function stubProviders(script: Partial<Record<Provider, Turn[]>>) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: unknown) => {
      const url = String(input);
      if (!/\/(chat\/completions|messages)$/.test(url)) return new Response("{}", { status: 404 });
      const provider: Provider = url.includes("anthropic")
        ? "claude"
        : url.includes("openrouter")
          ? "openrouter"
          : "ollama";
      calls.push(provider);
      const turn = script[provider]?.shift() ?? 500;
      if (turn instanceof Error) throw turn;
      return typeof turn === "number"
        ? new Response("{}", { status: turn })
        : new Response(turn, { status: 200 });
    }),
  );
}

async function store(primary: Provider, fallback: Provider | null) {
  await getDb()
    .insert(aiTaskSettings)
    .values({
      task: "chat",
      provider: primary,
      model: `${primary}-model`,
      fallbackProvider: fallback,
      fallbackModel: fallback ? `${fallback}-model` : null,
    });
}

async function chat(attachments?: unknown[]) {
  const res = await app.inject({
    method: "POST",
    url: "/assistant/chat",
    headers: await user(),
    payload: {
      messages: [{ role: "user", content: "hi", ...(attachments ? { attachments } : {}) }],
    },
  });
  expect(res.statusCode).toBe(200);
  return [...res.body.matchAll(/^event: (.*)\ndata: (.*)$/gm)].map((m) => ({
    event: m[1]!,
    data: JSON.parse(m[2]!) as Record<string, unknown>,
  }));
}
const names = (events: { event: string }[]) => events.map((e) => e.event);

beforeAll(async () => {
  const kp = await generateKeyPair("ES256");
  privateKey = kp.privateKey;
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.AUTHENTIK_ADMIN_GROUP = ADMIN_GROUP;
  process.env.RATE_LIMIT_MAX = "10000";
  process.env.ASSISTANT_RATE_LIMIT_MAX = "10000";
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
    "ASSISTANT_RATE_LIMIT_MAX",
  ])
    delete process.env[k];
});
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development"); // the DB-backed path
  vi.stubEnv("ANTHROPIC_API_KEY", "k");
  vi.stubEnv("OPENROUTER_API_KEY", "k");
  vi.stubEnv("OLLAMA_BASE_URL", LOCAL_URL);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await getDb().delete(aiTaskSettings);
  await getDb().delete(providerCredentials).where(like(providerCredentials.provider, "ai:%"));
});

describe("chat fallback provider", () => {
  it.each([
    ["503", 503],
    ["429", 429],
    ["a failed request", new TypeError("fetch failed")],
  ])("answers from the fallback when the primary answers %s", async (_label, failure) => {
    await store("openrouter", "ollama");
    stubProviders({ openrouter: [failure], ollama: [answer("from fallback")] });
    const events = await chat();
    expect(names(events)).toEqual(["status", "status", "delta", "message", "done"]);
    expect(events[0]!.data).toEqual({ provider: "openrouter", local: false });
    expect(events[1]!.data).toEqual({ provider: "ollama", local: true });
    expect(events[3]!.data).toEqual({ text: "from fallback" });
    expect(calls).toEqual(["openrouter", "ollama"]);
  });

  it("keeps the fallback for the later tool rounds", async () => {
    await store("openrouter", "ollama");
    stubProviders({ openrouter: [503], ollama: [toolCall, answer("done")] });
    const events = await chat();
    expect(names(events)).toEqual([
      "status",
      "status",
      "tool_call",
      "tool_result",
      "delta",
      "message",
      "done",
    ]);
    expect(calls).toEqual(["openrouter", "ollama", "ollama"]);
  });

  it("does not fall back after a delta", async () => {
    await store("openrouter", "ollama");
    stubProviders({ openrouter: [cutOff("half")], ollama: [answer("no")] });
    const events = await chat();
    expect(names(events)).toEqual(["status", "delta", "error"]);
    expect(calls).toEqual(["openrouter"]);
  });

  it("does not fall back after a delta even on a retryable error", async () => {
    await store("openrouter", "ollama");
    // The connection dies mid-answer: `provider_unreachable`, but text is already out.
    let sent = false;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent) return c.error(new TypeError("terminated"));
        sent = true;
        c.enqueue(new TextEncoder().encode(cutOff("half")));
      },
    });
    calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown) => {
        calls.push(String(input).includes("openrouter") ? "openrouter" : "ollama");
        return new Response(body, { status: 200 });
      }),
    );
    const events = await chat();
    expect(names(events)).toEqual(["status", "delta", "error"]);
    expect(events[2]!.data).toEqual({ error: "provider_unreachable" });
    expect(calls).toEqual(["openrouter"]);
  });

  it("does not fall back on a later tool round", async () => {
    await store("openrouter", "ollama");
    stubProviders({ openrouter: [toolCall, 503], ollama: [answer("no")] });
    const events = await chat();
    expect(events.at(-1)).toEqual({
      event: "error",
      data: { error: "provider_error", status: 503 },
    });
    expect(calls).toEqual(["openrouter", "openrouter"]);
  });

  it.each([401, 403, 400])("does not fall back on a %i", async (status) => {
    await store("openrouter", "ollama");
    stubProviders({ openrouter: [status], ollama: [answer("no")] });
    const events = await chat();
    expect(names(events)).toEqual(["status", "error"]);
    expect(events[1]!.data).toEqual({ error: "provider_error", status });
    expect(calls).toEqual(["openrouter"]);
  });

  it("reports the primary's error when the fallback fails too", async () => {
    await store("openrouter", "ollama");
    stubProviders({ openrouter: [429], ollama: [500] });
    const events = await chat();
    expect(names(events)).toEqual(["status", "error"]);
    expect(events[1]!.data).toEqual({ error: "provider_error", status: 429 });
    expect(calls).toEqual(["openrouter", "ollama"]);
  });

  it("reports the fallback's error once it has said something", async () => {
    await store("openrouter", "ollama");
    stubProviders({ openrouter: [429], ollama: [cutOff("half")] });
    const events = await chat();
    expect(names(events)).toEqual(["status", "status", "delta", "error"]);
    expect(events[3]!.data).not.toEqual({ error: "provider_error", status: 429 });
    expect(calls).toEqual(["openrouter", "ollama"]);
  });

  it("behaves as before without a fallback", async () => {
    await store("openrouter", null);
    stubProviders({ openrouter: [503] });
    const events = await chat();
    expect(names(events)).toEqual(["status", "error"]);
    expect(calls).toEqual(["openrouter"]);
  });

  it("refuses a cloud fallback for a local primary", async () => {
    const res = await app.inject({
      method: "PATCH",
      url: "/admin/ai/tasks/chat",
      headers: await headers("chat-fallback-admin", [ADMIN_GROUP]),
      payload: {
        provider: "ollama",
        model: "m",
        fallback: { provider: "openrouter", model: "m" },
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("fallback_not_local");
  });

  it("stores a chat fallback through the admin route and uses it", async () => {
    const res = await app.inject({
      method: "PATCH",
      url: "/admin/ai/tasks/chat",
      headers: await headers("chat-fallback-admin", [ADMIN_GROUP]),
      payload: {
        provider: "openrouter",
        model: "m",
        fallback: { provider: "ollama", model: "m" },
      },
    });
    expect(res.statusCode).toBe(200);
    stubProviders({ openrouter: [502], ollama: [answer("ok")] });
    expect(names(await chat())).toContain("done");
    expect(calls).toEqual(["openrouter", "ollama"]);
  });

  it("never calls a cloud fallback stored before the primary became local", async () => {
    await store("ollama", "openrouter");
    stubProviders({ ollama: [503], openrouter: [answer("leak")] });
    const events = await chat();
    expect(names(events)).toEqual(["status", "error"]);
    expect(calls).toEqual(["ollama"]);
  });

  const pdf = {
    name: "a.pdf",
    mediaType: "application/pdf",
    data: Buffer.from("%PDF-1.4\nx").toString("base64"),
  };
  const png = {
    name: "a.png",
    mediaType: "image/png",
    data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]).toString("base64"),
  };
  const attach = async () =>
    app.inject({
      method: "PUT",
      url: "/me/preferences",
      headers: await user(),
      payload: { assistantAttachments: true },
    });

  it("does not fall back when the fallback can't read an attachment", async () => {
    await attach();
    await store("claude", "openrouter"); // only Claude takes the PDF natively
    stubProviders({ claude: [503], openrouter: [answer("no")] });
    const events = await chat([pdf]);
    expect(events.at(-1)).toEqual({
      event: "error",
      data: { error: "provider_error", status: 503 },
    });
    expect(calls).toEqual(["claude"]);
  });

  it("falls back with an attachment the fallback reads", async () => {
    await attach();
    await store("claude", "openrouter");
    stubProviders({ claude: [503], openrouter: [answer("read")] });
    expect(names(await chat([png]))).toContain("done");
    expect(calls).toEqual(["claude", "openrouter"]);
  });
});

describe("runChat fallback and client abort", () => {
  const provider = (name: string, complete: ChatProvider["complete"]): ChatProvider => ({
    name,
    label: name,
    local: true,
    isConfigured: () => true,
    complete,
  });
  const run = async (primary: ChatProvider, abort: AbortController) => {
    const events: ChatEvent[] = [];
    await runChat({
      provider: primary,
      system: "s",
      history: [{ role: "user", content: "hi" }],
      tools: [],
      signal: abort.signal,
      emit: (e) => events.push(e),
    });
    return events;
  };

  it("does not call the fallback once the client has left", async () => {
    const abort = new AbortController();
    const secondary = vi.fn();
    const primary = provider("a", async () => {
      abort.abort();
      throw new ChatProviderError("provider_unreachable");
    });
    primary.fallback = provider("b", secondary);
    expect(await run(primary, abort)).toEqual([]);
    expect(secondary).not.toHaveBeenCalled();
  });

  it("hands the fallback the same abort signal", async () => {
    const abort = new AbortController();
    const primary = provider("a", async () => {
      throw new ChatProviderError("provider_unreachable");
    });
    primary.fallback = provider("b", async (req) => {
      expect(req.signal).toBe(abort.signal);
      abort.abort();
      throw new Error("aborted");
    });
    expect(await run(primary, abort)).toEqual([]);
  });
});

/**
 * The two behaviours of the /mcp HTTP glue that `app.inject` cannot see (it never closes a
 * connection): the disconnect abort, and a failed SDK body read. Real sockets here.
 */
import { createServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { abortOnDisconnect, sendSdkResponse } from "../../src/routes/mcp.js";

let server: Server | undefined;
afterEach(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = undefined;
});
const listen = async (s: Server) => {
  server = s;
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return (s.address() as AddressInfo).port;
};

describe("abortOnDisconnect", () => {
  it("aborts when the client drops the connection before the response is written", async () => {
    let signal: AbortSignal | undefined;
    let onAbort!: () => void;
    const aborted = new Promise<void>((resolve) => (onAbort = resolve));
    const port = await listen(
      createServer((_req, res) => {
        signal = abortOnDisconnect(res);
        signal.addEventListener("abort", onAbort);
        // Never answers: the client gives up, only once the request has arrived.
        req.destroy();
      }),
    );
    const req = httpRequest({ port, method: "POST", path: "/mcp" });
    req.on("error", () => {});
    req.end("{}");
    await aborted;
    expect(signal?.aborted).toBe(true);
  });

  it("does not abort a response that was written in full", async () => {
    let signal: AbortSignal | undefined;
    const port = await listen(
      createServer((_req, res) => {
        signal = abortOnDisconnect(res);
        res.end("ok");
      }),
    );
    await new Promise<void>((resolve, reject) => {
      const req = httpRequest({ port, path: "/" }, (res) => {
        res.resume();
        res.on("end", () => resolve());
      });
      req.on("error", reject);
      req.end();
    });
    // Let the server-side `close` fire after the full write.
    await new Promise((r) => setTimeout(r, 20));
    expect(signal?.aborted).toBe(false);
  });
});

describe("sendSdkResponse", () => {
  const failingBody = () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new Error("body broke"));
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );

  it("answers a JSON-RPC 500 when the SDK body fails and the client is still there", async () => {
    const app = Fastify();
    app.post("/x", (_req, reply) =>
      sendSdkResponse(reply, failingBody(), new AbortController().signal),
    );
    const res = await app.inject({ method: "POST", url: "/x" });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe(-32603);
    await app.close();
  });

  it("copies the SDK's status, headers and body, minus framing/hop-by-hop headers", async () => {
    const app = Fastify();
    app.post("/x", (_req, reply) =>
      sendSdkResponse(
        reply,
        new Response('{"ok":true}', {
          status: 202,
          headers: { "content-type": "application/json", "mcp-x": "1", connection: "close" },
        }),
        new AbortController().signal,
      ),
    );
    const res = await app.inject({ method: "POST", url: "/x" });
    expect(res.statusCode).toBe(202);
    expect(res.headers["mcp-x"]).toBe("1");
    expect(res.headers.connection).not.toBe("close");
    expect(res.json()).toEqual({ ok: true });
    await app.close();
  });
});

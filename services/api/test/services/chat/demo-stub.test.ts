import { describe, it, expect } from "vitest";
import { z } from "zod";
import type { AiTool } from "@portfolio/ai-tools";
import { runChat, type ChatEvent } from "../../../src/services/chat/loop.js";
import {
  DRAFT_ANSWER,
  DRAFT_EXAMPLE,
  DRAFT_TRADE,
  HOLD_QUESTION,
  LONG_DRAFT_ANSWER,
  LONG_DRAFT_QUESTION,
  LONG_DRAFT_TRADES,
  OVERVIEW_QUESTION,
  STUB_ANSWER,
  STUB_THINKING_NOTE,
  createDemoChatProvider,
  demoChatProviderFromEnv,
} from "../../../src/services/chat/demo-stub.js";

const netWorth: AiTool = {
  name: "get_net_worth",
  title: "Net worth",
  description: "Net worth",
  inputSchema: z.object({}),
  handler: async () => ({ ok: true }),
};

async function ask(question: string, signal?: AbortSignal) {
  const events: ChatEvent[] = [];
  await runChat({
    provider: createDemoChatProvider(),
    system: "",
    history: [{ role: "user", content: question }],
    tools: [netWorth],
    emit: (e) => events.push(e),
    signal,
  });
  return events;
}

describe("demo chat stub", () => {
  it("answers the overview question with a note, one tool call and a fixed answer", async () => {
    const events = await ask(OVERVIEW_QUESTION);
    expect(events.map((e) => e.type)).toEqual([
      "thinking",
      "tool_call",
      "tool_result",
      "delta",
      "message",
      "done",
    ]);
    expect(events[0]).toEqual({ type: "thinking", text: STUB_THINKING_NOTE });
    expect(events.find((e) => e.type === "message")).toEqual({
      type: "message",
      text: STUB_ANSWER,
    });
  });

  it("answers anything else with the fixed text", async () => {
    const events = await ask("Is my allocation close to my targets?");
    expect(events.map((e) => e.type)).toEqual(["delta", "message", "done"]);
  });

  it("is deterministic: the same question gives the same events", async () => {
    expect(await ask(OVERVIEW_QUESTION)).toEqual(await ask(OVERVIEW_QUESTION));
  });

  it("holds after the progress note until the client aborts, and never answers", async () => {
    const controller = new AbortController();
    const events: ChatEvent[] = [];
    const finished = runChat({
      provider: createDemoChatProvider(),
      system: "",
      history: [{ role: "user", content: HOLD_QUESTION }],
      tools: [netWorth],
      emit: (e) => events.push(e),
      signal: controller.signal,
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(events).toEqual([{ type: "thinking", text: STUB_THINKING_NOTE }]);
    controller.abort();
    await finished; // released by the abort
    expect(events.map((e) => e.type)).toEqual(["thinking"]);
  });
});

describe("demo chat stub draft script", () => {
  const PORTFOLIO_ID = "00000000-0000-4000-8000-000000000001";
  function tools(proposed: unknown[]): AiTool[] {
    return [
      {
        name: "list_portfolios",
        title: "List portfolios",
        description: "List portfolios",
        inputSchema: z.object({}),
        handler: async () => [
          { id: "00000000-0000-4000-8000-000000000002", name: "Other" },
          { id: PORTFOLIO_ID, name: "Main Depot — Equities" },
        ],
      },
      {
        name: "propose_transactions",
        title: "Propose",
        description: "Propose",
        inputSchema: z.object({}).passthrough(),
        handler: async (input) => {
          proposed.push(input);
          return { importId: "imp-1", draftCount: 1 };
        },
      },
    ];
  }

  async function run(question: string, context?: string) {
    const proposed: unknown[] = [];
    const events: ChatEvent[] = [];
    await runChat({
      provider: createDemoChatProvider(),
      system: "",
      context,
      history: [{ role: "user", content: question }],
      tools: tools(proposed),
      emit: (e) => events.push(e),
    });
    return { proposed, events };
  }

  it("lists the depots, proposes the fixed buy for the one the starter names, then answers", async () => {
    const { proposed, events } = await run(
      `Record this in Main Depot — Equities: ${DRAFT_EXAMPLE}`,
    );
    expect(events.filter((e) => e.type === "tool_call").map((e) => e.name)).toEqual([
      "list_portfolios",
      "propose_transactions",
    ]);
    expect(proposed).toEqual([{ portfolioId: PORTFOLIO_ID, transactions: [DRAFT_TRADE] }]);
    expect(events.find((e) => e.type === "message")).toEqual({
      type: "message",
      text: DRAFT_ANSWER,
    });
  });

  it("reads the depot from the attachments starter too", async () => {
    const { proposed } = await run(
      `Record this in Main Depot — Equities — paste the text or attach a statement: ${DRAFT_EXAMPLE}`,
    );
    expect(proposed).toEqual([{ portfolioId: PORTFOLIO_ID, transactions: [DRAFT_TRADE] }]);
  });

  it("reads the depot from the request context when there is no starter", async () => {
    const { proposed } = await run(
      DRAFT_EXAMPLE,
      `- The user is currently viewing: portfolio ${PORTFOLIO_ID}.`,
    );
    expect(proposed).toEqual([{ portfolioId: PORTFOLIO_ID, transactions: [DRAFT_TRADE] }]);
  });

  it("leaves the depot to the review when the starter names none it knows", async () => {
    const { proposed } = await run(DRAFT_EXAMPLE);
    expect(proposed).toEqual([{ transactions: [DRAFT_TRADE] }]);
  });

  it("proposes three long-named buys without tickers for the phone draft card scene", async () => {
    const { proposed, events } = await run(LONG_DRAFT_QUESTION);
    expect(events.filter((e) => e.type === "tool_call").map((e) => e.name)).toEqual([
      "propose_transactions",
    ]);
    expect(proposed).toEqual([{ transactions: [...LONG_DRAFT_TRADES] }]);
    expect(LONG_DRAFT_TRADES.length).toBeGreaterThanOrEqual(3);
    for (const trade of LONG_DRAFT_TRADES) {
      expect(trade.name.length).toBeGreaterThanOrEqual(30);
    }
    expect(events.find((e) => e.type === "message")).toEqual({
      type: "message",
      text: LONG_DRAFT_ANSWER,
    });
  });
});

describe("demo chat stub hold", () => {
  it("gives up on its own when nothing aborts it (no signal)", async () => {
    const events: ChatEvent[] = [];
    await runChat({
      provider: createDemoChatProvider({ holdMs: 20 }),
      system: "",
      history: [{ role: "user", content: HOLD_QUESTION }],
      tools: [netWorth],
      emit: (e) => events.push(e),
    });
    expect(events.map((e) => e.type)).toEqual(["thinking", "error"]);
    expect(events[1]).toEqual({ type: "error", error: "provider_unreachable" });
  });
});

describe("demoChatProviderFromEnv", () => {
  it("is off unless the flag is set", () => {
    expect(demoChatProviderFromEnv({ DATABASE_URL: "pglite://x" })).toBeNull();
    expect(demoChatProviderFromEnv({ DEMO_CHAT_STUB: "0", DATABASE_URL: "pglite://x" })).toBeNull();
    expect(demoChatProviderFromEnv({})).toBeNull();
  });

  it("is on with the flag and an embedded database", () => {
    const provider = demoChatProviderFromEnv({ DEMO_CHAT_STUB: "1", DATABASE_URL: "pglite://x" });
    expect(provider?.label).toBe("Demo");
    expect(provider?.isConfigured()).toBe(true);
  });

  it("refuses to start against a real database", () => {
    expect(() =>
      demoChatProviderFromEnv({ DEMO_CHAT_STUB: "1", DATABASE_URL: "postgres://db/prod" }),
    ).toThrow(/pglite/);
    expect(() => demoChatProviderFromEnv({ DEMO_CHAT_STUB: "1" })).toThrow(/pglite/);
  });
});

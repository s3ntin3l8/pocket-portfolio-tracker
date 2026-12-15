import { describe, expect, it } from "vitest";
import { ApiError, type AssistantDraftSummary } from "@portfolio/api-client";
import {
  applyEvent,
  displayText,
  markDepotQuestionsAnswered,
  settleTurn,
  currentScope,
  errorKey,
  errorKeyFor,
  MAX_HISTORY_MESSAGES,
  MAX_MESSAGE_CHARS,
  splitAttachmentMarkers,
  storedDrafts,
  toRequestMessages,
  turnParts,
  withDraft,
  type ChatTurn,
} from "@/lib/assistant-chat";

const turn = (over: Partial<ChatTurn> & Pick<ChatTurn, "role" | "content">): ChatTurn => ({
  id: Math.random().toString(36),
  steps: [],
  ...over,
});
const GUID = "11111111-1111-1111-1111-111111111111";

describe("toRequestMessages", () => {
  it("sends text only, skipping pending and empty assistant turns", () => {
    const out = toRequestMessages([
      turn({ role: "user", content: "hi" }),
      turn({ role: "assistant", content: "", error: "provider_error" }), // failed: no text
      turn({ role: "user", content: "again" }),
      turn({ role: "assistant", content: "partial", pending: true }), // still streaming
    ]);
    expect(out).toEqual([
      { role: "user", content: "hi" },
      { role: "user", content: "again" },
    ]);
  });

  it(`keeps the last ${MAX_HISTORY_MESSAGES} messages and starts on a user message`, () => {
    const turns: ChatTurn[] = [];
    for (let i = 0; i < 15; i++) {
      turns.push(
        turn({ role: "user", content: `q${i}` }),
        turn({ role: "assistant", content: `a${i}` }),
      );
    }
    const out = toRequestMessages(turns);
    expect(out.length).toBeLessThanOrEqual(MAX_HISTORY_MESSAGES);
    expect(out[0]!.role).toBe("user");
    expect(out.at(-1)).toEqual({ role: "assistant", content: "a14" });
  });

  it("clips overlong messages to the API cap", () => {
    const [m] = toRequestMessages([
      turn({ role: "user", content: "x".repeat(MAX_MESSAGE_CHARS + 500) }),
    ]);
    expect(m!.content).toHaveLength(MAX_MESSAGE_CHARS);
  });
});

describe("applyEvent", () => {
  const base = turn({ role: "assistant", content: "" });

  it("joins several model messages as paragraphs", () => {
    const a = applyEvent(base, { type: "message", text: "First." });
    expect(applyEvent(a, { type: "message", text: "Second." }).content).toBe("First.\n\nSecond.");
  });

  it("tracks tool steps from running to done or failed, by id", () => {
    let t = applyEvent(base, { type: "tool_call", id: "a", name: "get_net_worth", input: {} });
    t = applyEvent(t, { type: "tool_call", id: "b", name: "get_holdings", input: {} });
    t = applyEvent(t, { type: "tool_result", id: "b", name: "get_holdings", ok: false });
    t = applyEvent(t, { type: "tool_result", id: "a", name: "get_net_worth", ok: true });
    expect(t.steps).toEqual([
      { id: "a", name: "get_net_worth", status: "done" },
      { id: "b", name: "get_holdings", status: "failed" },
    ]);
  });

  it("maps server error codes to message keys and ignores status/done", () => {
    expect(applyEvent(base, { type: "error", error: "refused" }).error).toBe("refused");
    expect(applyEvent(base, { type: "error", error: "something_new" }).error).toBe("generic");
    expect(applyEvent(base, { type: "done", rounds: 1 })).toBe(base);
    expect(applyEvent(base, { type: "status", provider: "x", local: false })).toBe(base);
  });
});

describe("attachments in the request", () => {
  const file = { name: "s.png", mediaType: "image/png" as const, data: "AQID" };

  it("sends a turn's files with that turn only, and never for an assistant turn", () => {
    const first = turn({ id: "u1", role: "user", content: "Record this" });
    const answer = turn({ id: "a1", role: "assistant", content: "Price?" });
    const follow = turn({ id: "u2", role: "user", content: "In the document" });
    const files = new Map([
      ["u1", [file]],
      ["a1", [file]],
    ]);
    expect(toRequestMessages([first, answer, follow], files)).toEqual([
      { role: "user", content: "Record this", attachments: [file] },
      { role: "assistant", content: "Price?" },
      { role: "user", content: "In the document" },
    ]);
  });

  it("names an answered turn's files instead of sending them: whole, safe lines within the limit", () => {
    const read = turn({
      id: "u1",
      role: "user",
      content: "x".repeat(MAX_MESSAGE_CHARS),
      attachments: [{ name: "a\nb<i>.png" }, { name: "n".repeat(500) }, { name: "" }],
    });
    const [m] = toRequestMessages([read]);
    expect(m!.attachments).toBeUndefined();
    expect(m!.content).toHaveLength(MAX_MESSAGE_CHARS);
    const lines = m!.content.split("\n").slice(1);
    // A line break or markup in a name cannot start a line of its own; a long name is cut whole.
    expect(lines).toEqual(["📎 a b i .png", `📎 ${"n".repeat(120)}`, "📎 file"]);
  });

  it("omits the field when there are no files", () => {
    const msgs = toRequestMessages([turn({ id: "u1", role: "user", content: "hi" })]);
    expect(msgs[0]).toEqual({ role: "user", content: "hi" });
  });

  it("splits stored 📎 markers off the text and flags them to be attached again", () => {
    expect(splitAttachmentMarkers("Record this\n📎 a.pdf\n📎 b one.png")).toEqual({
      content: "Record this",
      attachments: [
        { name: "a.pdf", reattach: true },
        { name: "b one.png", reattach: true },
      ],
    });
    expect(splitAttachmentMarkers("no files")).toEqual({ content: "no files" });
  });
});

describe("error keys", () => {
  it("covers every server code and falls back to generic", () => {
    for (const code of [
      "provider_error",
      "truncated",
      "assistant_rate_limited",
      "chat_not_configured",
    ]) {
      expect(errorKey(code)).toBe(code);
    }
    expect(errorKey("attachments_disabled")).toBe("attachments_disabled");
    expect(errorKey("attachment_unsupported")).toBe("attachment_unsupported");
    expect(errorKey("nope")).toBe("generic");
  });

  it("maps pre-stream HTTP failures and network errors", () => {
    expect(errorKeyFor(new ApiError(401, "{}"))).toBe("unauthorized");
    expect(errorKeyFor(new ApiError(429, "{}"))).toBe("assistant_rate_limited");
    expect(errorKeyFor(new ApiError(503, "{}"))).toBe("chat_not_configured");
    expect(errorKeyFor(new ApiError(400, "{}"))).toBe("invalid_request");
    expect(errorKeyFor(new ApiError(400, '{"error":"attachments_disabled"}'))).toBe(
      "attachments_disabled",
    );
    expect(errorKeyFor(new ApiError(400, '{"error":"attachment_unsupported"}'))).toBe(
      "attachment_unsupported",
    );
    expect(errorKeyFor(new ApiError(400, '{"error":"something_else"}'))).toBe("invalid_request");
    expect(errorKeyFor(new ApiError(500, "{}"))).toBe("chat_failed");
    expect(errorKeyFor(new TypeError("fetch failed"))).toBe("network");
  });
});

describe("currentScope", () => {
  it("prefers the URL's ?scope=, in the API's grammar", () => {
    expect(currentScope(`?scope=p:${GUID}`, "all")).toBe(`p:${GUID}`);
    expect(currentScope(`?scope=h:${GUID}&range=1y`, null)).toBe(`h:${GUID}`);
    expect(currentScope("?scope=all", `holder:${GUID}`)).toBe("all");
  });

  it("falls back to the scope the layout rendered for (cookie encoding)", () => {
    expect(currentScope("", GUID)).toBe(`p:${GUID}`);
    expect(currentScope("", `holder:${GUID}`)).toBe(`h:${GUID}`);
    expect(currentScope("", "all")).toBe("all");
    expect(currentScope("", null)).toBe("all");
  });

  it("ignores an invalid URL scope rather than sending it", () => {
    expect(currentScope("?scope=p:../../me", "all")).toBe("all");
  });
});

describe("streaming deltas", () => {
  const base: ChatTurn = { id: "a", role: "assistant", content: "", steps: [], pending: true };

  it("accumulates deltas into a preview that the turn's message replaces", () => {
    let t = applyEvent(base, { type: "delta", text: "Hel" });
    t = applyEvent(t, { type: "delta", text: "lo" });
    expect(t.content).toBe("");
    expect(displayText(t)).toBe("Hello");
    t = applyEvent(t, { type: "message", text: "Hello!" });
    expect(t.streaming).toBeUndefined();
    expect(displayText(t)).toBe("Hello!");
  });

  it("shows earlier messages and the one streaming in as paragraphs", () => {
    const t = applyEvent({ ...base, content: "First." }, { type: "delta", text: "Second" });
    expect(displayText(t)).toBe("First.\n\nSecond");
  });

  it("keeps the partial text of a stopped turn so it counts as history", () => {
    const settled = settleTurn(applyEvent(base, { type: "delta", text: "half an ans" }));
    expect(settled).toMatchObject({ content: "half an ans", streaming: undefined });
    expect(settleTurn(settled)).toBe(settled);
  });
});

describe("progress notes", () => {
  const base: ChatTurn = { id: "a", role: "assistant", content: "", steps: [], pending: true };

  it("keeps the latest note until the answer text starts, then drops it", () => {
    let t = applyEvent(base, { type: "thinking", text: "Looking up your holdings." });
    t = applyEvent(t, { type: "thinking", text: "Comparing with last year." });
    expect(t.progress).toBe("Comparing with last year.");
    expect(displayText(t)).toBe(""); // a note is never part of the answer
    t = applyEvent(t, { type: "delta", text: "You" });
    expect(t.progress).toBeUndefined();
  });

  it("drops the note when a message ends the turn", () => {
    const t = applyEvent(applyEvent(base, { type: "thinking", text: "Working." }), {
      type: "message",
      text: "Done.",
    });
    expect(t.progress).toBeUndefined();
  });
});

describe("draft summaries on a turn", () => {
  const draft = (importId: string, status: "draft" | "confirmed" = "draft") => ({
    importId,
    status,
    portfolioId: null,
    draftCount: 1,
    likelyDuplicates: 0,
    materialized: false,
    reviewPath: `/transactions/import/${importId}`,
    items: [],
  });
  const base = turn({ role: "assistant", content: "" });

  it("adds a successful proposal's draft, and only that", () => {
    let t = applyEvent(base, {
      type: "tool_result",
      id: "a",
      name: "propose_transactions",
      ok: true,
      draft: draft("i1"),
    });
    t = applyEvent(t, { type: "tool_result", id: "b", name: "propose_transactions", ok: false });
    expect(t.drafts).toEqual([draft("i1")]);
    expect(
      applyEvent(base, { type: "tool_result", id: "c", name: "get_holdings", ok: true }).drafts,
    ).toBeUndefined();
  });

  it("keeps one entry per import: the first position, the latest data", () => {
    const list = withDraft(
      withDraft(withDraft(undefined, draft("i1")), draft("i2")),
      draft("i1", "confirmed"),
    );
    expect(list.map((d) => [d.importId, d.status])).toEqual([
      ["i1", "confirmed"],
      ["i2", "draft"],
    ]);
  });

  it("reads stored drafts the same way, and none as undefined", () => {
    expect(storedDrafts(undefined)).toBeUndefined();
    expect(storedDrafts([])).toBeUndefined();
    expect(storedDrafts([draft("i1"), { importId: "i1", status: "deleted" }])).toEqual([
      { importId: "i1", status: "deleted" },
    ]);
  });
});

describe("arrival order", () => {
  const base: ChatTurn = { id: "a", role: "assistant", content: "", steps: [], pending: true };
  const draft = { importId: "imp-1", status: "deleted" as const };
  const proposed = {
    type: "tool_result" as const,
    id: "t1",
    name: "propose_transactions",
    ok: true,
    // Only the id matters here; the wire event carries the full summary.
    draft: draft as unknown as AssistantDraftSummary,
  };

  it("keeps text and cards as they arrived, one place per import", () => {
    let t = applyEvent(base, { type: "message", text: "One." });
    t = applyEvent(t, { type: "message", text: "Two." });
    t = applyEvent(t, proposed);
    t = applyEvent(t, proposed);
    t = applyEvent(t, { type: "delta", text: "Thr" });
    expect(turnParts(t)).toEqual([
      { type: "text", text: "One.\n\nTwo." },
      { type: "draft", importId: "imp-1" },
      { type: "text", text: "Thr" },
    ]);
    // A stop keeps the partial text where it was, and the sent text is the joined one.
    t = settleTurn(t);
    expect(turnParts(t).at(-1)).toEqual({ type: "text", text: "Thr" });
    expect(t.content).toBe("One.\n\nTwo.\n\nThr");
  });

  it("falls back to text, then cards, for a turn without an order", () => {
    expect(turnParts({ ...base, content: "Saved.", drafts: [draft] })).toEqual([
      { type: "text", text: "Saved." },
      { type: "draft", importId: "imp-1" },
    ]);
  });
});

describe("depotQuestion", () => {
  const base: ChatTurn = { id: "a", role: "assistant", content: "", steps: [], pending: true };
  const question = { portfolios: [{ id: "p1" }, { id: "p2" }], reason: "Pick a depot." };

  it("puts depotQuestion on the turn in arrival order", () => {
    let t = applyEvent(base, {
      type: "tool_result",
      id: "t1",
      name: "ask_depot",
      ok: true,
      depotQuestion: question,
    });
    t = applyEvent(t, { type: "message", text: "Which depot?" });
    expect(t.depotQuestion).toEqual(question);
    expect(turnParts(t)).toEqual([
      { type: "depotQuestion" },
      { type: "text", text: "Which depot?" },
    ]);
  });

  it("marks unanswered depotQuestion as answered on a later user message", () => {
    const t = applyEvent(base, {
      type: "tool_result",
      id: "t1",
      name: "ask_depot",
      ok: true,
      depotQuestion: question,
    });
    const chosen = markDepotQuestionsAnswered([t], { portfolioId: "p1", name: "Main" });
    expect(chosen[0]!.depotQuestion?.answered).toEqual({ portfolioId: "p1", name: "Main" });

    const superseded = markDepotQuestionsAnswered([t]);
    expect(superseded[0]!.depotQuestion?.answered).toBe("superseded");
  });
});

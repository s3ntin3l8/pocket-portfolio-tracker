import { act, useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type {
  AssistantDraftSummary,
  AssistantEvent,
  AssistantStatus,
  AssistantStoredDraft,
} from "@portfolio/api-client";
import { ApiError } from "@portfolio/api-client";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import { announceImportChanged } from "@/lib/import-events";
import { DraftReviewClient } from "@/components/draft-review-client";
import type { ImportDraft } from "@/components/import-flow/types";
import { AssistantButton } from "@/components/assistant/assistant-button";
import {
  AssistantProvider,
  AssistantSlot,
  useAssistant,
} from "@/components/assistant/assistant-provider";
import { ShellAddProvider, useRegisterShellFlow } from "@/components/shell-add";

const A = messages.Assistant;
const PORTFOLIO = "22222222-2222-2222-2222-222222222222";
const PORTFOLIO_2 = "33333333-3333-3333-3333-333333333333";
const STARTER = "Record this in Main depot: ";

const DRAFT: AssistantDraftSummary = {
  importId: "imp-1",
  status: "draft",
  portfolioId: PORTFOLIO,
  draftCount: 1,
  likelyDuplicates: 0,
  materialized: false,
  reviewPath: "/transactions/import/imp-1",
  items: [
    {
      type: "buy",
      instrumentId: null,
      symbol: "VWCE",
      name: "<b>Vanguard</b> FTSE All-World",
      isin: "IE00BK5BQT80",
      quantity: "10",
      price: "128.44",
      fees: "1",
      tax: null,
      total: "1285.4",
      currency: "EUR",
      date: "2026-10-14",
      likelyDuplicate: false,
    },
  ],
};

let script: AssistantEvent[] = [];
let stored: { role: "user" | "assistant"; content: string; drafts?: AssistantStoredDraft[] }[] = [];
let status: AssistantStatus = { available: true, provider: "demo", label: "Demo", local: true };
const client = {
  getAssistantStatus: vi.fn(async () => status),
  streamAssistantChat: vi.fn(() =>
    (async function* (): AsyncGenerator<AssistantEvent> {
      for (const e of script) yield e;
    })(),
  ),
  putPreferences: vi.fn(async () => ({})),
  listPortfolios: vi.fn(
    async (): Promise<
      { id: string; name: string; accountHolderId: string | null; country: string }[]
    > => [
      { id: PORTFOLIO, name: "Main depot", accountHolderId: null, country: "DE" },
      { id: PORTFOLIO_2, name: "Savings depot", accountHolderId: null, country: "DE" },
    ],
  ),
  listAccountHolders: vi.fn(async () => [] as { id: string; name: string }[]),
  listAssistantConversations: vi.fn(async () => ({
    conversations: [
      {
        id: "c1",
        title: "A draft",
        scope: null,
        updatedAt: "2026-10-14T10:00:00Z",
        messageCount: 2,
      },
    ],
  })),
  getAssistantConversation: vi.fn(async () => ({
    id: "c1",
    title: "A draft",
    scope: null,
    updatedAt: "2026-10-14T10:00:00Z",
    messages: stored,
  })),
  deleteAssistantConversation: vi.fn(async () => undefined),
  getImport: vi.fn(
    async (_id: string) =>
      ({ status: "confirmed", hasDraft: false }) as {
        status: string;
        hasDraft: boolean;
        hasBooked?: boolean;
      },
  ),
  confirmImport: vi.fn(async () => ({ confirmed: 1, transactions: [] })),
  discardImport: vi.fn(async () => undefined),
  checkImportDuplicates: vi.fn(async () => ({ annotations: [] })),
};
vi.mock("@/lib/api", () => ({ useApiClient: () => client }));

const push = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push, refresh: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
const suppressNextHistoryBack = vi.hoisted(() => vi.fn());
vi.mock("@/lib/back-to-close-stack", async (orig) => ({
  ...(await orig<typeof import("@/lib/back-to-close-stack")>()),
  suppressNextHistoryBack,
}));

const captured: { current: ReturnType<typeof useAssistant> | null } = { current: null };
function Capture() {
  const assistant = useAssistant();
  useEffect(() => {
    captured.current = assistant;
  });
  return null;
}

const openFlow = vi.fn();
function FlowOwner() {
  useRegisterShellFlow(openFlow);
  return null;
}

function Shell({
  locale = "en",
  msgs = messages,
}: {
  locale?: "en" | "id";
  msgs?: typeof messages;
} = {}) {
  return (
    <NextIntlClientProvider locale={locale} messages={msgs}>
      <ShellAddProvider>
        <FlowOwner />
        <AssistantProvider serverScope="all">
          <AssistantButton />
          <Capture />
          <AssistantSlot />
        </AssistantProvider>
      </ShellAddProvider>
    </NextIntlClientProvider>
  );
}

function setWide(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

beforeEach(() => {
  script = [];
  stored = [];
  status = { available: true, provider: "demo", label: "Demo", local: true };
  client.listPortfolios.mockImplementation(async () => [
    { id: PORTFOLIO, name: "Main depot", accountHolderId: null, country: "DE" },
    { id: PORTFOLIO_2, name: "Savings depot", accountHolderId: null, country: "DE" },
  ]);
  client.listAccountHolders.mockImplementation(async () => []);
  client.streamAssistantChat.mockClear();
  push.mockClear();
  openFlow.mockClear();
  suppressNextHistoryBack.mockClear();
  setWide(true);
});

const openButton = () => screen.findByRole("button", { name: "Open the assistant" });
async function openFromAdd(scope: string | null = `p:${PORTFOLIO}`) {
  render(<Shell />);
  await openButton();
  act(() => captured.current!.open({ ...(scope ? { scope } : {}), intent: "add" }));
  return screen.findByLabelText(A.inputLabel);
}

describe("the add intro", () => {
  it("shows Describe a transaction and the depot chip above the composer, with an empty field", async () => {
    const input = await openFromAdd();
    expect(await screen.findByText(A.addIntro.title)).toBeInTheDocument();
    expect(screen.queryByText(A.emptyHint)).toBeNull();
    expect(input).toHaveValue("");
    expect(await screen.findByRole("button", { name: /^Into: Main depot/ })).toBeInTheDocument();
    expect(screen.getByText(A.addIntro.into)).toBeInTheDocument();
  });

  it("leaves the composer unfocused on a phone, so the keyboard stays closed", async () => {
    setWide(false);
    const input = await openFromAdd(null);
    expect(input).not.toHaveFocus();
  });

  it("starts in the composer on a wide screen", async () => {
    const input = await openFromAdd(null);
    await waitFor(() => expect(input).toHaveFocus());
  });

  it("shows Choose a depot on the depot chip when opened without a scope", async () => {
    await openFromAdd(null);
    expect(await screen.findByRole("button", { name: "Into: Choose a depot" })).toBeInTheDocument();
  });

  it("clears a stale depot pin once portfolios load so the chip and next send agree", async () => {
    script = [
      { type: "message", text: "Ok." },
      { type: "done", rounds: 1 },
    ];
    const input = await openFromAdd("p:missing-depot");
    expect(await screen.findByRole("button", { name: "Into: Choose a depot" })).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "Bought 1 AAPL" } });
    fireEvent.click(screen.getByRole("button", { name: A.send }));
    await waitFor(() => expect(client.streamAssistantChat).toHaveBeenCalled());
    const [body] = client.streamAssistantChat.mock.calls[0] as unknown as [{ scope?: string }];
    expect(body.scope).toBe("all");
  });

  it("keeps the message field empty across close and reopen with add intent", async () => {
    render(<Shell />);
    const toggle = await openButton();
    act(() => captured.current!.open({ intent: "add", scope: `p:${PORTFOLIO}` }));
    const input = await screen.findByLabelText(A.inputLabel);
    expect(input).toHaveValue("");
    expect(await screen.findByRole("button", { name: /^Into: Main depot/ })).toBeInTheDocument();

    fireEvent.click(toggle);
    await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());

    act(() => captured.current!.open({ intent: "add", scope: `p:${PORTFOLIO}` }));
    expect(await screen.findByLabelText(A.inputLabel)).toHaveValue("");
    expect(await screen.findByRole("button", { name: /^Into: Main depot/ })).toBeInTheDocument();
  });

  it("preserves text typed before a second open with add intent", async () => {
    render(<Shell />);
    const toggle = await openButton();
    act(() => captured.current!.open({ intent: "add", scope: `p:${PORTFOLIO}` }));
    const input = await screen.findByLabelText(A.inputLabel);
    fireEvent.change(input, { target: { value: "Bought 5 AAPL" } });

    fireEvent.click(toggle);
    await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());

    act(() => captured.current!.open({ intent: "add", scope: `p:${PORTFOLIO}` }));
    expect(await screen.findByLabelText(A.inputLabel)).toHaveValue("Bought 5 AAPL");
  });

  it("fills the composer from an example chip and never sends", async () => {
    const input = await openFromAdd();
    const examples = screen.getByRole("group", { name: A.addIntro.examples });
    fireEvent.click(within(examples).getByRole("button", { name: A.addIntro.example.dividend }));
    expect(input).toHaveValue(A.addIntro.example.dividend);
    expect(input).toHaveFocus();
    expect(client.streamAssistantChat).not.toHaveBeenCalled();
  });

  it("shows the attachment chip when attachments are enabled and opens the file chooser once", async () => {
    status = {
      available: true,
      provider: "demo",
      label: "Demo",
      local: true,
      attachments: { enabled: true, images: "yes", pdf: true, optedIn: true },
    };
    const input = await openFromAdd();
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const clickSpy = vi.spyOn(fileInput, "click").mockImplementation(() => {});

    const examples = screen.getByRole("group", { name: A.addIntro.examples });
    fireEvent.click(within(examples).getByRole("button", { name: A.addIntro.example.attach }));
    expect(input).toHaveValue(A.addIntro.example.attach);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(client.streamAssistantChat).not.toHaveBeenCalled();

    // Once a file is attached, clicking the chip again does not re-open the file chooser.
    const file = new File(["hello"], "statement.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [file] } });
    await screen.findByText("statement.pdf");
    fireEvent.click(within(examples).getByRole("button", { name: A.addIntro.example.attach }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it("shows the compact chip row above the depot chip when the chat already has turns", async () => {
    script = [
      { type: "message", text: "Hello!" },
      { type: "done", rounds: 1 },
    ];
    render(<Shell />);
    await openButton();
    act(() => captured.current!.open("How is my portfolio doing?"));
    expect(await screen.findByText("Hello!")).toBeInTheDocument();

    act(() => captured.current!.open({ intent: "add", scope: `p:${PORTFOLIO}` }));
    const examples = await screen.findByRole("group", { name: A.addIntro.examples });
    expect(examples).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: A.suggestions.overview })).toBeNull();
    expect(await screen.findByRole("button", { name: /^Into: Main depot/ })).toBeInTheDocument();

    const input = screen.getByLabelText(A.inputLabel);
    fireEvent.click(within(examples).getByRole("button", { name: A.addIntro.example.buy }));
    expect(input).toHaveValue(A.addIntro.example.buy);
    expect(client.streamAssistantChat).toHaveBeenCalledTimes(1);
  });

  it("updates the next send's scope when the depot chip is changed", async () => {
    script = [
      { type: "message", text: "Recorded." },
      { type: "done", rounds: 1 },
    ];
    const input = await openFromAdd();
    const picker = await screen.findByRole("button", { name: /^Into: Main depot/ });
    fireEvent.pointerDown(picker, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Savings depot/ }));
    expect(await screen.findByRole("button", { name: /^Into: Savings depot/ })).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "Bought 10 VWCE" } });
    fireEvent.click(screen.getByRole("button", { name: A.send }));
    await waitFor(() => expect(client.streamAssistantChat).toHaveBeenCalledTimes(1));
    expect(client.streamAssistantChat).toHaveBeenCalledWith(
      expect.objectContaining({ scope: `p:${PORTFOLIO_2}` }),
      expect.anything(),
    );
  });

  it("opens By hand from 'Rather fill in a form?'", async () => {
    await openFromAdd();
    fireEvent.click(screen.getByRole("button", { name: A.addIntro.form }));
    expect(openFlow).toHaveBeenCalledWith("manual", undefined);
    expect(suppressNextHistoryBack).not.toHaveBeenCalled(); // docked: nothing to leave
  });

  it("on the phone page leaves it before opening By hand", async () => {
    setWide(false);
    await openFromAdd();
    fireEvent.click(screen.getByRole("button", { name: A.addIntro.form }));
    expect(suppressNextHistoryBack).toHaveBeenCalledTimes(1);
    expect(openFlow).toHaveBeenCalledWith("manual", undefined);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("is not shown for the normal Assistant button, nor after the add opening was closed", async () => {
    render(<Shell />);
    const toggle = await openButton();
    fireEvent.click(toggle);
    expect(await screen.findByText(A.emptyHint)).toBeInTheDocument();
    expect(screen.queryByText(A.addIntro.title)).toBeNull();

    act(() => captured.current!.open({ scope: `p:${PORTFOLIO}`, intent: "add" }));
    expect(await screen.findByText(A.addIntro.title)).toBeInTheDocument();
    fireEvent.click(toggle); // close
    await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());
    fireEvent.click(toggle); // a plain reopen
    expect(await screen.findByText(A.emptyHint)).toBeInTheDocument();
    expect(screen.queryByText(A.addIntro.title)).toBeNull();
  });

  it("is not shown for a prefill without the add intent, and does not duplicate prefill", async () => {
    render(<Shell />);
    await openButton();
    act(() => captured.current!.open({ prefill: STARTER }));
    expect(await screen.findByText(A.emptyHint)).toBeInTheDocument();
    const input = screen.getByLabelText(A.inputLabel);
    expect(input).toHaveValue(STARTER);

    act(() => captured.current!.open({ prefill: STARTER }));
    expect(input).toHaveValue(STARTER);
  });
});

async function sendDraftQuestion() {
  const input = await openFromAdd();
  fireEvent.change(input, { target: { value: `${STARTER}bought 10 VWCE` } });
  fireEvent.click(screen.getByRole("button", { name: A.send }));
  return screen.findByRole("group", { name: A.draftCard.label });
}

describe("the draft card", () => {
  it("draws the proposal live from the tool_result event", async () => {
    script = [
      { type: "tool_call", id: "t1", name: "propose_transactions", input: {} },
      { type: "tool_result", id: "t1", name: "propose_transactions", ok: true, draft: DRAFT },
      { type: "message", text: "Saved as a draft." },
      { type: "done", rounds: 2 },
    ];
    const card = await sendDraftQuestion();
    expect(card).toHaveClass("grid-cols-[minmax(0,1fr)]");
    expect(card.querySelector(".grid.gap-0\\.5")).toHaveClass("grid-cols-[minmax(0,1fr)]");
    expect(card.querySelector(".grid.min-w-0.flex-1")).toHaveClass("grid-cols-[minmax(0,1fr)]");
    expect(card).toHaveTextContent("Draft · 1 transaction");
    expect(card).toHaveTextContent(A.draftCard.notAdded);
    expect(card).toHaveTextContent("Buy · VWCE");
    // Model-supplied text renders as text, never as markup.
    expect(within(card).getByText("<b>Vanguard</b> FTSE All-World")).toBeInTheDocument();
    expect(card.querySelector("b b")).toBeNull();
    // The stored total, formatted; never quantity × price.
    expect(card).toHaveTextContent("€1,285.40");
    expect(card).toHaveTextContent("10 × €128.44 + €1.00 fees · 14 Oct 2026");
    expect(await within(card).findByText("Main depot")).toBeInTheDocument();
    expect(card).toHaveTextContent(A.draftCard.noDuplicates);

    fireEvent.click(within(card).getByRole("button", { name: A.draftCard.review }));
    expect(push).toHaveBeenCalledWith("/transactions/import/imp-1");
    // Docked: the page stays beside the dock, so nothing closes.
    expect(suppressNextHistoryBack).not.toHaveBeenCalled();

    fireEvent.click(within(card).getByRole("button", { name: A.draftCard.editByHand }));
    expect(openFlow).toHaveBeenCalledWith("manual", { draft: "imp-1" });
  });

  it("offers no Edit by hand for a draft already in the ledger; Review goes to Activity", async () => {
    const reviewPath = `/transactions?scope=p:${PORTFOLIO}&status=draft`;
    const draft = { ...DRAFT, materialized: true, transactionId: "tx-1", reviewPath };
    script = [
      { type: "tool_call", id: "t1", name: "propose_transactions", input: {} },
      { type: "tool_result", id: "t1", name: "propose_transactions", ok: true, draft },
      { type: "done", rounds: 2 },
    ];
    const card = await sendDraftQuestion();
    expect(within(card).queryByRole("button", { name: A.draftCard.editByHand })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: A.draftCard.review }));
    expect(push).toHaveBeenCalledWith(reviewPath);
  });

  it("lists several drafts compactly with +N more, depot left to review, and no Edit by hand", async () => {
    const item = DRAFT.items[0]!;
    script = [
      {
        type: "tool_result",
        id: "t1",
        name: "propose_transactions",
        ok: true,
        draft: {
          ...DRAFT,
          portfolioId: null,
          draftCount: 12,
          likelyDuplicates: 2,
          items: Array.from({ length: 10 }, (_, i) => ({
            ...item,
            symbol: `S${i}`,
            total: i === 1 ? null : item.total,
            likelyDuplicate: i === 0,
          })),
        },
      },
      { type: "message", text: "Saved." },
      { type: "done", rounds: 1 },
    ];
    const card = await sendDraftQuestion();
    expect(card).toHaveClass("grid-cols-[minmax(0,1fr)]");
    expect(within(card).getByRole("list")).toHaveClass("grid-cols-[minmax(0,1fr)]");
    expect(card).toHaveTextContent("Draft · 12 transactions");
    expect(within(card).getAllByRole("listitem")).toHaveLength(4);
    expect(card).toHaveTextContent("Buy · S0 · 14 Oct · likely duplicate");
    expect(card).toHaveTextContent("+9 more");
    expect(card).toHaveTextContent(A.draftCard.depotInReview);
    expect(card).toHaveTextContent("2 likely duplicates");
    expect(within(card).queryByRole("button", { name: A.draftCard.editByHand })).toBeNull();
  });

  it("keeps one card per import when the same proposal comes back", async () => {
    script = [
      { type: "tool_result", id: "t1", name: "propose_transactions", ok: true, draft: DRAFT },
      {
        type: "tool_result",
        id: "t2",
        name: "propose_transactions",
        ok: true,
        draft: { ...DRAFT, status: "confirmed" },
      },
      { type: "message", text: "Already there." },
      { type: "done", rounds: 1 },
    ];
    await sendDraftQuestion();
    const cards = screen.getAllByRole("group", { name: A.draftCard.label });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toHaveTextContent(A.draftCard.added);
  });

  it("on the phone page closes before it navigates to the review", async () => {
    setWide(false);
    script = [
      { type: "tool_result", id: "t1", name: "propose_transactions", ok: true, draft: DRAFT },
      { type: "message", text: "Saved." },
      { type: "done", rounds: 1 },
    ];
    const card = await sendDraftQuestion();
    fireEvent.click(within(card).getByRole("button", { name: A.draftCard.review }));
    expect(suppressNextHistoryBack).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/transactions/import/imp-1");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("on the phone page closes before it opens By hand over it", async () => {
    setWide(false);
    script = [
      { type: "tool_result", id: "t1", name: "propose_transactions", ok: true, draft: DRAFT },
      { type: "message", text: "Saved." },
      { type: "done", rounds: 1 },
    ];
    const card = await sendDraftQuestion();
    fireEvent.click(within(card).getByRole("button", { name: A.draftCard.editByHand }));
    expect(suppressNextHistoryBack).toHaveBeenCalledTimes(1);
    expect(openFlow).toHaveBeenCalledWith("manual", { draft: "imp-1" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows a fund's unit price and a fractional quantity as stored", async () => {
    script = [
      {
        type: "tool_result",
        id: "t1",
        name: "propose_transactions",
        ok: true,
        draft: {
          ...DRAFT,
          items: [
            { ...DRAFT.items[0]!, quantity: "0.00012", price: "1523.4567", fees: "0", total: null },
          ],
        },
      },
      { type: "message", text: "Saved." },
      { type: "done", rounds: 1 },
    ];
    const card = await sendDraftQuestion();
    expect(card).toHaveTextContent("0.00012 × €1,523.4567 · 14 Oct 2026");
  });
});

/** The answer's text blocks and cards as they stand in the log, top to bottom. */
function answerOrder() {
  const log = screen.getByRole("log");
  return Array.from(log.querySelectorAll('[role="group"], p')).flatMap((el) => {
    if (el.getAttribute("aria-label") === A.draftCard.label) return ["card"];
    const text = el.textContent!;
    return ["Before.", "After.", A.stopped].includes(text) ? [text] : [];
  });
}

describe("the order of an answer's text and draft cards", () => {
  const result: AssistantEvent = {
    type: "tool_result",
    id: "t1",
    name: "propose_transactions",
    ok: true,
    draft: DRAFT,
  };

  it("keeps a card that arrived first above the answer text", async () => {
    script = [result, { type: "message", text: "After." }, { type: "done", rounds: 2 }];
    await sendDraftQuestion();
    await screen.findByText("After.");
    expect(answerOrder()).toEqual(["card", "After."]);
  });

  it("shows text, card, text in that order and sends the joined text with the next question", async () => {
    script = [
      { type: "message", text: "Before." },
      result,
      { type: "delta", text: "After." },
      { type: "message", text: "After." },
      { type: "done", rounds: 2 },
    ];
    await sendDraftQuestion();
    await screen.findByText("After.");
    expect(answerOrder()).toEqual(["Before.", "card", "After."]);

    fireEvent.change(screen.getByLabelText(A.inputLabel), { target: { value: "Thanks" } });
    fireEvent.click(await screen.findByRole("button", { name: A.send }));
    await waitFor(() => expect(client.streamAssistantChat).toHaveBeenCalledTimes(2));
    const [body] = client.streamAssistantChat.mock.calls[1] as unknown as [{ messages: unknown }];
    expect(body.messages).toEqual([
      { role: "user", content: `${STARTER}bought 10 VWCE` },
      { role: "assistant", content: "Before.\n\nAfter." },
      { role: "user", content: "Thanks" },
    ]);
  });

  it("says Stopped below a card that was already there", async () => {
    client.streamAssistantChat.mockImplementationOnce(((
      _body: unknown,
      opts: { signal: AbortSignal },
    ) =>
      (async function* (): AsyncGenerator<AssistantEvent> {
        yield result;
        await new Promise((_resolve, reject) =>
          opts.signal.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        );
      })()) as never);
    await sendDraftQuestion();
    fireEvent.click(screen.getByRole("button", { name: A.stop }));
    await screen.findByText(A.stopped);
    expect(answerOrder()).toEqual(["card", A.stopped]);
  });
});

describe("draft cards on a reopened chat", () => {
  it("replays each import's current status, with no buttons once it is not a draft", async () => {
    status = { ...status, saveHistory: true };
    stored = [
      { role: "user", content: "Record these" },
      {
        role: "assistant",
        content: "Saved them.",
        drafts: [
          { ...DRAFT, importId: "a", status: "confirmed" },
          { ...DRAFT, importId: "b", status: "discarded" },
          { importId: "c", status: "deleted" },
          { ...DRAFT, importId: "d" },
        ],
      },
    ];
    render(<Shell />);
    fireEvent.click(await openButton());
    fireEvent.click(await screen.findByRole("button", { name: A.history }));
    fireEvent.click(await screen.findByRole("button", { name: /^A draft.*, Open$/ }));
    await screen.findByText("Saved them.");
    const cards = screen.getAllByRole("group", { name: A.draftCard.label });
    // Nothing stored says what arrived first: the text, then the cards.
    expect(
      screen.getByText("Saved them.").compareDocumentPosition(cards[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(cards.map((c) => c.textContent)).toEqual([
      expect.stringContaining(A.draftCard.added),
      expect.stringContaining(A.draftCard.discarded),
      expect.stringContaining(A.draftCard.gone),
      expect.stringContaining(A.draftCard.notAdded),
    ]);
    expect(within(cards[0]!).queryByRole("button", { name: A.draftCard.review })).toBeNull();
    fireEvent.click(within(cards[0]!).getByRole("button", { name: A.draftCard.seeActivity }));
    expect(push).toHaveBeenCalledWith("/transactions");
    expect(within(cards[1]!).queryAllByRole("button")).toHaveLength(0);
    expect(within(cards[2]!).queryAllByRole("button")).toHaveLength(0);
    expect(within(cards[3]!).getByRole("button", { name: A.draftCard.review })).toBeInTheDocument();
  });
});

describe("a draft card whose import is closed elsewhere", () => {
  const proposal: AssistantEvent[] = [
    { type: "tool_result", id: "t1", name: "propose_transactions", ok: true, draft: DRAFT },
    { type: "message", text: "Saved as a draft." },
    { type: "done", rounds: 2 },
  ];
  async function liveCard() {
    script = proposal;
    client.getImport.mockClear();
    return sendDraftQuestion();
  }

  it("reads the import again and says Added, with the way to Activity", async () => {
    const card = await liveCard();
    act(() => announceImportChanged("imp-1"));
    await waitFor(() => expect(card).toHaveTextContent(A.draftCard.added));
    expect(client.getImport).toHaveBeenCalledWith("imp-1");
    expect(within(card).queryByRole("button", { name: A.draftCard.review })).toBeNull();
    expect(within(card).getByRole("button", { name: A.draftCard.seeActivity })).toBeInTheDocument();
  });

  it("keeps the card waiting when the record is confirmed but a ledger draft remains", async () => {
    const card = await liveCard();
    client.getImport.mockResolvedValueOnce({ status: "confirmed", hasDraft: true });
    act(() => announceImportChanged("imp-1"));
    await waitFor(() => expect(client.getImport).toHaveBeenCalledWith("imp-1"));
    await act(async () => {});
    expect(card).not.toHaveTextContent(A.draftCard.added);
    expect(within(card).getByRole("button", { name: A.draftCard.review })).toBeInTheDocument();
  });

  it("says Discarded when the record is confirmed but no row of it is left", async () => {
    const card = await liveCard();
    client.getImport.mockResolvedValueOnce({
      status: "confirmed",
      hasDraft: false,
      hasBooked: false,
    });
    act(() => announceImportChanged("imp-1"));
    await waitFor(() => expect(card).toHaveTextContent(A.draftCard.discarded));
  });

  it("says Discarded when that is what the import says, and gone when it was cleared", async () => {
    const card = await liveCard();
    client.getImport.mockResolvedValueOnce({ status: "discarded", hasDraft: false });
    act(() => announceImportChanged("imp-1"));
    await waitFor(() => expect(card).toHaveTextContent(A.draftCard.discarded));

    client.getImport.mockRejectedValueOnce(new ApiError(404, "import_not_found"));
    act(() => announceImportChanged("imp-1"));
    await waitFor(() => expect(card).toHaveTextContent(A.draftCard.gone));
  });

  it("keeps what it showed when the import cannot be read, and ignores other imports", async () => {
    const card = await liveCard();
    act(() => announceImportChanged("another-import"));
    expect(client.getImport).not.toHaveBeenCalled();

    client.getImport.mockRejectedValueOnce(new ApiError(500, "boom"));
    await act(async () => announceImportChanged("imp-1"));
    expect(client.getImport).toHaveBeenCalledTimes(1);
    expect(card).toHaveTextContent(A.draftCard.notAdded);
  });

  it("hears it while the phone page is closed", async () => {
    setWide(false);
    await liveCard();
    act(() => captured.current!.close());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(async () => announceImportChanged("imp-1"));
    act(() => captured.current!.open());
    const card = await screen.findByRole("group", { name: A.draftCard.label });
    expect(card).toHaveTextContent(A.draftCard.added);
  });

  it("shows Added after the review page's confirm handler runs for the same import, without remounting", async () => {
    const card = await liveCard();
    expect(card).toHaveTextContent(A.draftCard.notAdded);

    const reviewDraft: ImportDraft = {
      assetClass: "etf",
      action: "buy",
      ticker: "VWCE",
      isin: "IE00BK5BQT80",
      name: "Vanguard FTSE All-World",
      quantity: "10",
      unit: "shares",
      price: "128.44",
      fees: "1",
      currency: "EUR",
      executedAt: "2026-10-14",
      confidence: 1,
    };
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftReviewClient importId="imp-1" initialPortfolioId={PORTFOLIO} drafts={[reviewDraft]} />
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      within(screen.getByTestId("import-review-end")).getByRole("button", {
        name: messages.Import.confirm,
      }),
    );

    await waitFor(() => expect(client.confirmImport).toHaveBeenCalled());
    await waitFor(() => expect(card).toHaveTextContent(A.draftCard.added));
    expect(card.isConnected).toBe(true);
    expect(within(card).queryByRole("button", { name: A.draftCard.review })).toBeNull();
    expect(within(card).getByRole("button", { name: A.draftCard.seeActivity })).toBeInTheDocument();
  });
});

describe("depot owner next to depot names", () => {
  it("shows the right owner on the draft card for two same-named depots, as plain text", async () => {
    client.listAccountHolders.mockResolvedValue([
      { id: "h1", name: "<b>Alice</b>" },
      { id: "h2", name: "Bob" },
    ]);
    client.listPortfolios.mockResolvedValue([
      { id: PORTFOLIO, name: "Main depot", accountHolderId: "h1", country: "DE" },
      { id: PORTFOLIO_2, name: "Main depot", accountHolderId: "h2", country: "DE" },
    ]);
    script = [
      {
        type: "tool_result",
        id: "t1",
        name: "propose_transactions",
        ok: true,
        draft: { ...DRAFT, portfolioId: PORTFOLIO_2 },
      },
      { type: "message", text: "Saved." },
      { type: "done", rounds: 1 },
    ];

    const input = await openFromAdd();
    fireEvent.change(input, { target: { value: `${STARTER}bought 10 VWCE` } });
    fireEvent.click(screen.getByRole("button", { name: A.send }));
    const card = await screen.findByRole("group", { name: A.draftCard.label });
    expect(await within(card).findByText("Main depot · Bob")).toBeInTheDocument();
  });

  it("omits the owner on the draft card when there is one account holder", async () => {
    client.listAccountHolders.mockResolvedValue([{ id: "h1", name: "Alice" }]);
    client.listPortfolios.mockResolvedValue([
      { id: PORTFOLIO, name: "Main depot", accountHolderId: "h1", country: "DE" },
    ]);
    script = [
      { type: "tool_result", id: "t1", name: "propose_transactions", ok: true, draft: DRAFT },
      { type: "message", text: "Saved." },
      { type: "done", rounds: 1 },
    ];

    const input = await openFromAdd();
    fireEvent.change(input, { target: { value: `${STARTER}bought 10 VWCE` } });
    fireEvent.click(screen.getByRole("button", { name: A.send }));
    const card = await screen.findByRole("group", { name: A.draftCard.label });
    expect(await within(card).findByText("Main depot")).toBeInTheDocument();
    expect(within(card).queryByText(/Alice/)).toBeNull();
  });

  it("renders depot · owner in Indonesian locale as well", async () => {
    client.listAccountHolders.mockResolvedValue([
      { id: "h1", name: "Alice" },
      { id: "h2", name: "Bob" },
    ]);
    client.listPortfolios.mockResolvedValue([
      { id: PORTFOLIO, name: "Main depot", accountHolderId: "h1", country: "DE" },
      { id: PORTFOLIO_2, name: "Main depot", accountHolderId: "h2", country: "DE" },
    ]);
    script = [
      {
        type: "tool_result",
        id: "t1",
        name: "propose_transactions",
        ok: true,
        draft: { ...DRAFT, portfolioId: PORTFOLIO_2 },
      },
      { type: "message", text: "Tersimpan." },
      { type: "done", rounds: 1 },
    ];

    render(<Shell locale="id" msgs={idMessages} />);
    await screen.findByRole("button", { name: idMessages.Assistant.open });
    act(() => captured.current!.open({ scope: `p:${PORTFOLIO}`, intent: "add" }));
    const input = await screen.findByLabelText(idMessages.Assistant.inputLabel);
    expect(await screen.findByText(idMessages.Assistant.addIntro.into)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: `${STARTER}beli 10 VWCE` } });
    fireEvent.click(screen.getByRole("button", { name: idMessages.Assistant.send }));
    const card = await screen.findByRole("group", { name: idMessages.Assistant.draftCard.label });
    expect(await within(card).findByText("Main depot · Bob")).toBeInTheDocument();
  });
});

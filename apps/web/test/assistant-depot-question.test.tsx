// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AssistantChatRequest, AssistantEvent, AssistantStatus } from "@portfolio/api-client";
import en from "../messages/en.json";
import AssistantHost from "../src/components/assistant/assistant-host";
import { DepotQuestionCard } from "../src/components/assistant/assistant-depot-question-card";

const mockStream = vi.fn<(req: AssistantChatRequest) => AsyncGenerator<AssistantEvent>>();
const mockListPortfolios = vi.fn();

vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    listPortfolios: mockListPortfolios,
    listAccountHolders: async () => [],
    streamAssistantChat: (req: AssistantChatRequest) => mockStream(req),
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/holdings",
}));

vi.mock("@/lib/use-media-query", () => ({ useMediaQuery: () => true }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const STATUS: AssistantStatus = {
  available: true,
  provider: "demo",
  label: "Demo",
  local: true,
  saveHistory: false,
  attachments: { enabled: false, optedIn: false, images: "no", pdf: false },
};

describe("DepotQuestionCard & AssistantHost", () => {
  it("choosing a depot sends 'Use <name>.' and pins scope to p:<id>", async () => {
    const p1 = "11111111-1111-4111-8111-111111111111";
    const p2 = "22222222-2222-4222-8222-222222222222";
    mockListPortfolios.mockResolvedValue([
      {
        id: p1,
        name: "Trade Republic",
        brokerage: "Trade Republic",
        accountHolder: null,
        country: "DE",
      },
      { id: p2, name: "DKB", brokerage: "DKB", accountHolder: null, country: "DE" },
    ]);
    const sentRequests: AssistantChatRequest[] = [];
    mockStream.mockImplementation(async function* (req) {
      sentRequests.push(req);
      if (sentRequests.length === 1) {
        yield {
          type: "tool_result",
          id: "t1",
          name: "ask_depot",
          ok: true,
          depotQuestion: { portfolios: [{ id: p1 }, { id: p2 }], reason: "**Pick** one" },
        };
        yield { type: "message", text: "Which depot?" };
      } else {
        yield { type: "message", text: "Recorded." };
      }
      yield { type: "done", rounds: 1 };
    });

    const slot = document.createElement("div");
    document.body.appendChild(slot);
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <AssistantHost
          open
          onOpenChange={vi.fn()}
          status={STATUS}
          seed={null}
          serverScope={null}
          slot={slot}
        />
      </NextIntlClientProvider>,
    );

    const input = screen.getByLabelText("Message to the assistant");
    fireEvent.change(input, { target: { value: "Bought 10 VWCE" } });
    fireEvent.submit(input.closest("form")!);

    const group = await screen.findByRole("group", { name: "Which depot?" });
    // `reason` renders as plain text, never Markdown/HTML.
    expect(group.textContent).toContain("**Pick** one");
    expect(group.querySelector("strong")).toBeNull();

    const btn = await screen.findByRole("button", { name: /Trade Republic/ });
    fireEvent.click(btn);

    await screen.findByText("Recorded.");
    expect(sentRequests).toHaveLength(2);
    expect(sentRequests[1]!.messages.at(-1)?.content).toBe("Use Trade Republic.");
    expect(sentRequests[1]!.scope).toBe(`p:${p1}`);
    // Card now shows the choice and its buttons are gone.
    expect(screen.queryByRole("button", { name: /DKB/ })).toBeNull();
    expect(screen.getByText("Chosen")).toBeTruthy();
    slot.remove();
  });

  it("renders PortfolioPicker + Use this depot from six depots on", () => {
    const portfolios = Array.from({ length: 6 }, (_, i) => ({
      id: `p${i + 1}`,
      name: `Depot ${i + 1}`,
      brokerage: null,
      accountHolder: null,
      country: "DE",
    }));
    const depots = new Map(portfolios.map((p) => [p.id, { name: p.name }]));
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <DepotQuestionCard
          question={{ portfolios: portfolios.map((p) => ({ id: p.id })) }}
          depots={depots}
          portfolios={portfolios}
          interactive
          onChoose={vi.fn()}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Which depot?: Choose a depot" })).toBeTruthy();
    const confirm = screen.getByRole("button", { name: "Use this depot" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
  });

  it("disables buttons while streaming and renders non-interactive cards as text", () => {
    const depots = new Map([
      ["p1", { name: "Depot 1" }],
      ["p2", { name: "Depot 2" }],
    ]);
    const { rerender } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <DepotQuestionCard
          question={{ portfolios: [{ id: "p1" }, { id: "p2" }], reason: "Need a depot." }}
          depots={depots}
          interactive
          disabled
          onChoose={vi.fn()}
        />
      </NextIntlClientProvider>,
    );
    expect((screen.getByRole("button", { name: "Depot 1" }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <DepotQuestionCard
          question={{ portfolios: [{ id: "p1" }, { id: "p2" }], reason: "Need a depot." }}
          depots={depots}
          interactive={false}
          onChoose={vi.fn()}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Need a depot.")).toBeTruthy();
  });

  it("disables buttons with a neutral placeholder until labels resolve and offers retry on failure", () => {
    const onChoose = vi.fn();
    const onRetry = vi.fn();
    const uuid = "11111111-1111-4111-8111-111111111111";
    const { rerender } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <DepotQuestionCard
          question={{ portfolios: [{ id: uuid }, { id: "22222222-2222-4222-8222-222222222222" }] }}
          depots={null}
          interactive
          onChoose={onChoose}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByText(uuid)).toBeNull();
    const placeholders = screen.getAllByRole("button", { name: "Loading…" }) as HTMLButtonElement[];
    expect(placeholders).toHaveLength(2);
    expect(placeholders.every((b) => b.disabled)).toBe(true);
    expect(onChoose).not.toHaveBeenCalled();

    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <DepotQuestionCard
          question={{ portfolios: [{ id: uuid }, { id: "22222222-2222-4222-8222-222222222222" }] }}
          depots={null}
          directoryFailed
          onRetry={onRetry}
          interactive
          onChoose={onChoose}
        />
      </NextIntlClientProvider>,
    );
    // Auto-retries once when directoryFailed transitions to true after mount.
    expect(onRetry).toHaveBeenCalledTimes(1);

    // Does not loop if a retry clears and fails again; manual Try again still works.
    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <DepotQuestionCard
          question={{ portfolios: [{ id: uuid }, { id: "22222222-2222-4222-8222-222222222222" }] }}
          depots={null}
          directoryFailed={false}
          onRetry={onRetry}
          interactive
          onChoose={onChoose}
        />
      </NextIntlClientProvider>,
    );
    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <DepotQuestionCard
          question={{ portfolios: [{ id: uuid }, { id: "22222222-2222-4222-8222-222222222222" }] }}
          depots={null}
          directoryFailed
          onRetry={onRetry}
          interactive
          onChoose={onChoose}
        />
      </NextIntlClientProvider>,
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(2);
  });
});

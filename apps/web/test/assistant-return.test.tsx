import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import {
  clearAssistantReturn,
  consumeAssistantReturn,
  scheduleAssistantReopen,
  setAssistantReturn,
  shouldAssistantReopen,
} from "@/lib/assistant-return";

let currentPathname = "/transactions/import/imp1";
const push = vi.fn();

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push, refresh: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    getAssistantStatus: vi.fn(async () => ({
      available: true,
      provider: "claude",
      label: "Claude",
      local: false,
    })),
  }),
}));

vi.mock("@/components/shell-add", () => ({
  useOpenShellFlow: () => vi.fn(),
}));

import { AssistantProvider, useAssistant } from "@/components/assistant/assistant-provider";
import { DraftCard } from "@/components/assistant/assistant-draft-card";

function OpenProbe() {
  const { isOpen } = useAssistant();
  return <span data-testid="assistant-open">{String(isOpen)}</span>;
}

describe("assistant return", () => {
  beforeEach(() => {
    currentPathname = "/transactions/import/imp1";
    push.mockClear();
    clearAssistantReturn();
  });

  it("defers reopening AssistantProvider until pathname reaches the scheduled return target", async () => {
    scheduleAssistantReopen("/holdings?scope=all");
    const { rerender } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AssistantProvider serverScope="all">
          <OpenProbe />
        </AssistantProvider>
      </NextIntlClientProvider>,
    );

    // Still on the review page: the panel stays closed so its history marker is not pushed there.
    expect(screen.getByTestId("assistant-open")).toHaveTextContent("false");

    // Once the navigation to /holdings commits, AssistantProvider reopens once.
    currentPathname = "/holdings";
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AssistantProvider serverScope="all">
          <OpenProbe />
        </AssistantProvider>
      </NextIntlClientProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("assistant-open")).toHaveTextContent("true"));
  });

  it("reopens AssistantProvider when the scheduled return target has the same pathname", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AssistantProvider serverScope="all">
          <OpenProbe />
        </AssistantProvider>
      </NextIntlClientProvider>,
    );

    expect(screen.getByTestId("assistant-open")).toHaveTextContent("false");

    act(() => {
      scheduleAssistantReopen("/en/transactions/import/imp1");
    });

    await waitFor(() => expect(screen.getByTestId("assistant-open")).toHaveTextContent("true"));
  });

  it("clears the pending reopen when navigation commits to a different route", async () => {
    const { rerender } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AssistantProvider serverScope="all">
          <OpenProbe />
        </AssistantProvider>
      </NextIntlClientProvider>,
    );

    act(() => {
      scheduleAssistantReopen("/holdings");
    });

    // Redirected to /transactions instead of /holdings: the pending reopen is cleared.
    currentPathname = "/transactions";
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AssistantProvider serverScope="all">
          <OpenProbe />
        </AssistantProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("assistant-open")).toHaveTextContent("false");
    expect(shouldAssistantReopen("/holdings")).toBe(false);

    // Visiting /holdings later does not reopen the assistant.
    currentPathname = "/holdings";
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AssistantProvider serverScope="all">
          <OpenProbe />
        </AssistantProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("assistant-open")).toHaveTextContent("false");
  });

  it("sets the return marker only when reviewPath is an import review page, clearing any stale marker otherwise", () => {
    window.history.replaceState({}, "", "/en/holdings");
    const baseDraft = {
      importId: "imp-new",
      status: "draft" as const,
      portfolioId: null,
      draftCount: 1,
      likelyDuplicates: 0,
      items: [
        {
          type: "buy" as const,
          instrumentId: null,
          name: "Apple Inc",
          symbol: "AAPL",
          isin: null,
          quantity: "1",
          price: "180",
          fees: "0",
          tax: null,
          total: "180",
          currency: "USD",
          date: "2026-03-01",
          likelyDuplicate: false,
        },
      ],
    };

    const { rerender } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftCard
          draft={{
            ...baseDraft,
            materialized: false,
            reviewPath: "/transactions/import/imp-new",
          }}
        />
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: messages.Assistant.draftCard.review }));
    expect(consumeAssistantReturn("imp-new")).toBe("/holdings");

    // A materialized draft navigates to Activity: any stale marker is cleared instead of set.
    setAssistantReturn("imp-stale", "/en/holdings");
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DraftCard
          draft={{
            ...baseDraft,
            importId: "imp-mat",
            materialized: true,
            reviewPath: "/transactions?scope=all&status=draft",
          }}
        />
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: messages.Assistant.draftCard.review }));
    expect(consumeAssistantReturn("imp-mat")).toBeNull();
    expect(consumeAssistantReturn("imp-stale")).toBeNull();
  });
});

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { IbkrConnection } from "@portfolio/api-client";
import { DepotConnection } from "../src/components/accounts/depot-sections";
import messages from "../messages/en.json";

vi.mock("@/lib/api", () => ({ useApiClient: () => ({}) }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const m = messages.InteractiveBrokers;
const portfolio = {
  id: "p-ibkr",
  brokerage: "Interactive Brokers",
  portfolioType: "standard",
  cashCounted: false,
} as const;

function connection(portfolioId: string): IbkrConnection {
  return {
    status: "connected",
    portfolioId,
    flexAccountId: "test-account",
    lastSyncAt: "2026-10-01T10:00:00Z",
    lastError: null,
    lastReconciliation: null,
    syncing: false,
    autoBookSynced: false,
  };
}

function depot(initialIbkr: IbkrConnection) {
  return (
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <DepotConnection portfolio={portfolio} initialTr={null} initialIbkr={initialIbkr} />
    </NextIntlClientProvider>
  );
}

describe("DepotConnection", () => {
  it("offers a fresh IBKR connect form when another depot owns the connection", () => {
    render(depot(connection("other")));

    expect(screen.getByRole("note")).toHaveTextContent(m.boundElsewhere);
    expect(screen.getByText(messages.PortfolioForm.connectionNotConnected)).toBeInTheDocument();
    expect(screen.queryByText(messages.PortfolioForm.connectionConnected)).not.toBeInTheDocument();
    expect(screen.getByLabelText(m.flexToken)).toBeInTheDocument();
    expect(screen.getByLabelText(m.queryId)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: m.connect })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: m.syncNow })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: m.disconnect })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: m.reimport.action })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More options" })).not.toBeInTheDocument();
    expect(screen.queryByText("test-account")).not.toBeInTheDocument();
  });

  it("shows the connected controls on the depot that owns the connection", () => {
    render(depot(connection(portfolio.id)));

    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.getByText(messages.PortfolioForm.connectionConnected)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: m.syncNow })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More options" })).toBeInTheDocument();
    expect(screen.queryByLabelText(m.flexToken)).not.toBeInTheDocument();
  });

  it("removes the connected controls if a server refresh reports a move to another depot", () => {
    const { rerender } = render(depot(connection(portfolio.id)));
    expect(screen.getByRole("button", { name: m.syncNow })).toBeInTheDocument();

    rerender(depot(connection("other")));

    expect(screen.getByRole("note")).toHaveTextContent(m.boundElsewhere);
    expect(screen.getByLabelText(m.flexToken)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: m.syncNow })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More options" })).not.toBeInTheDocument();
  });
});

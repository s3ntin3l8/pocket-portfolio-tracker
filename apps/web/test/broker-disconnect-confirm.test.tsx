import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { IbkrConnection, TrConnection } from "@portfolio/api-client";
import { TrConnectFlow, type TrConnectClient } from "../src/components/tr-connect-flow";
import { IbkrConnectFlow, type IbkrConnectClient } from "../src/components/ibkr-connect-flow";
import messages from "../messages/en.json";

/**
 * The Disconnect button on a broker card's full connected body (settings without `compact`, the
 * onboarding step) only opens the same confirm the ⋯ menu uses: neutral starter, red confirm,
 * Cancel leaves the connection alone and hands focus back to the button.
 */

const TR_CONNECTED: TrConnection = {
  status: "connected",
  portfolioId: "p1",
  lastSyncAt: null,
  lastError: null,
  lastReconciliation: null,
  syncing: false,
  autoBookSynced: false,
};

const IBKR_CONNECTED: IbkrConnection = {
  status: "connected",
  portfolioId: "p1",
  flexAccountId: null,
  lastSyncAt: null,
  lastError: null,
  lastReconciliation: null,
  syncing: false,
  autoBookSynced: false,
};

function wrap(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

type Case = {
  name: string;
  broker: string;
  mount: () => { disconnect: ReturnType<typeof vi.fn> };
};

const cases: Case[] = [
  {
    name: "TrConnectFlow",
    broker: "Trade Republic",
    mount: () => {
      const disconnect = vi.fn(async () => undefined);
      const client = {
        connectTr: vi.fn(),
        verifyTr: vi.fn(),
        syncTr: vi.fn(),
        disconnectTr: disconnect,
        getTrConnection: vi.fn(),
        reimportTr: vi.fn(),
        reprocessTrDocuments: vi.fn(),
      } as unknown as TrConnectClient;
      wrap(
        <TrConnectFlow
          client={client}
          portfolioId="p1"
          cashCounted={false}
          initial={TR_CONNECTED}
          onChanged={vi.fn()}
        />,
      );
      return { disconnect };
    },
  },
  {
    name: "IbkrConnectFlow",
    broker: "Interactive Brokers",
    mount: () => {
      const disconnect = vi.fn(async () => undefined);
      const client = {
        connectIbkr: vi.fn(),
        syncIbkr: vi.fn(),
        disconnectIbkr: disconnect,
        getIbkrConnection: vi.fn(),
        reimportIbkr: vi.fn(),
      } as unknown as IbkrConnectClient;
      wrap(
        <IbkrConnectFlow
          client={client}
          portfolioId="p1"
          initial={IBKR_CONNECTED}
          onChanged={vi.fn()}
        />,
      );
      return { disconnect };
    },
  },
];

describe.each(cases)("$name: Disconnect on the card asks first", ({ broker, mount }) => {
  const starter = () => screen.getByRole("button", { name: "Disconnect" });

  it("clicking Disconnect opens the confirm without disconnecting; the starter stays neutral", async () => {
    const { disconnect } = mount();
    expect(starter().className).not.toMatch(/destructive/);
    fireEvent.click(starter());
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(`Disconnect ${broker}?`)).toBeTruthy();
    expect(within(dialog).getByText(messages.BrokerConnection.disconnectBody)).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Disconnect" })).toHaveClass(
      "bg-destructive-fill",
    );
    expect(disconnect).not.toHaveBeenCalled();
  });

  it("confirming disconnects", async () => {
    const { disconnect } = mount();
    fireEvent.click(starter());
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(disconnect).toHaveBeenCalledTimes(1));
  });

  it("cancelling leaves the connection alone and returns focus to the button", async () => {
    const { disconnect } = mount();
    const button = starter();
    button.focus();
    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog");
    // Focus really moved into the dialog, so its return to the button below is not vacuous.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    fireEvent.click(within(dialog).getByRole("button", { name: messages.Common.cancel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(disconnect).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(starter()));
  });
});

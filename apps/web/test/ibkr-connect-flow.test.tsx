import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError, type IbkrConnection } from "@portfolio/api-client";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import messages from "../messages/en.json";
import { IbkrConnectFlow, type IbkrConnectClient } from "../src/components/ibkr-connect-flow";

const copy = messages.InteractiveBrokers;

function renderFlow(status: IbkrConnection["status"] = "error") {
  const initial: IbkrConnection = {
    status,
    portfolioId: "p1",
    flexAccountId: null,
    lastSyncAt: null,
    lastError: "Flex service unavailable",
    lastReconciliation: null,
    syncing: false,
    autoBookSynced: false,
  };
  const client = {
    connectIbkr: vi.fn<IbkrConnectClient["connectIbkr"]>(),
    syncIbkr: vi.fn<IbkrConnectClient["syncIbkr"]>(),
    disconnectIbkr: vi.fn(),
    getIbkrConnection: vi.fn(),
    reimportIbkr: vi.fn(),
  } satisfies IbkrConnectClient;
  const onChanged = vi.fn();

  const flow = (connection: IbkrConnection) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <IbkrConnectFlow
        client={client}
        portfolioId="p1"
        initial={connection}
        onChanged={onChanged}
      />
    </NextIntlClientProvider>
  );
  render(flow(initial));
  return { client, onChanged };
}

describe("IbkrConnectFlow", () => {
  it("shows the error, retry button and reconnect form", () => {
    renderFlow();
    expect(screen.getByText(copy.errorHint)).toBeInTheDocument();
    expect(screen.getByText("Flex service unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: copy.retry })).toBeEnabled();
    expect(screen.getByLabelText(copy.flexToken)).toBeInTheDocument();
    expect(screen.getByLabelText(copy.queryId)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: copy.connect })).toBeInTheDocument();
  });

  it("shows the mapped error when retrying is rejected", async () => {
    const { client, onChanged } = renderFlow();
    client.syncIbkr.mockRejectedValue(new ApiError(409, '{"error":"not_connected"}'));
    fireEvent.click(screen.getByRole("button", { name: copy.retry }));
    expect(await screen.findByText(copy.errors.not_connected)).toBeInTheDocument();
    expect(client.syncIbkr).toHaveBeenCalledTimes(1);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("announces a successful retry and refreshes the connection", async () => {
    const success = vi.spyOn(toast, "success");
    try {
      const { client, onChanged } = renderFlow();
      client.syncIbkr.mockResolvedValue({ queued: true });
      fireEvent.click(screen.getByRole("button", { name: copy.retry }));
      await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
      expect(success).toHaveBeenCalledWith(copy.syncQueued);
    } finally {
      success.mockRestore();
    }
  });

  it("shows the specific error for an invalid Flex token", async () => {
    const { client } = renderFlow();
    client.connectIbkr.mockRejectedValue(new ApiError(422, '{"error":"token_invalid"}'));
    fireEvent.change(screen.getByLabelText(copy.flexToken), { target: { value: "invalid-token" } });
    fireEvent.change(screen.getByLabelText(copy.queryId), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: copy.connect }));
    expect(await screen.findByText(copy.errors.token_invalid)).toBeInTheDocument();
    expect(screen.queryByText(copy.error)).not.toBeInTheDocument();
  });

  it("keeps the expired hint and reconnect form without the error actions", () => {
    renderFlow("expired");
    expect(screen.getByText(copy.expiredHint)).toBeInTheDocument();
    expect(screen.getByLabelText(copy.flexToken)).toBeInTheDocument();
    expect(screen.getByLabelText(copy.queryId)).toBeInTheDocument();
    expect(screen.queryByText(copy.errorHint)).not.toBeInTheDocument();
    expect(screen.queryByText("Flex service unavailable")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: copy.retry })).not.toBeInTheDocument();
  });
});

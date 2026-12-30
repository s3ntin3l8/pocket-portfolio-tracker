import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { IbkrConnection, TrConnection } from "@portfolio/api-client";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

const api = {
  updateTrConnection: vi.fn(),
  updateIbkrConnection: vi.fn(),
  getTrConnection: vi.fn(),
  getIbkrConnection: vi.fn(),
};
vi.mock("@/lib/api", () => ({ useApiClient: () => api }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const toast = { saved: vi.fn(), failed: vi.fn(), done: vi.fn() };
vi.mock("@/components/ui/save-toast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/components/ui/save-toast")>()),
  useSaveToast: () => toast,
}));

import { DepotConnection } from "../src/components/accounts/depot-sections";

const TR_CONNECTED: TrConnection = {
  status: "connected",
  portfolioId: "p-tr",
  lastSyncAt: "2026-10-01T10:00:00Z",
  lastError: null,
  lastReconciliation: null,
  syncing: false,
  autoBookSynced: false,
};

const IBKR_CONNECTED: IbkrConnection = {
  status: "connected",
  portfolioId: "p-ibkr",
  flexAccountId: "U123",
  lastSyncAt: "2026-10-01T10:00:00Z",
  lastError: null,
  lastReconciliation: null,
  syncing: false,
  autoBookSynced: false,
};

type DepotPortfolio = {
  id: string;
  brokerage: string;
  portfolioType: "standard" | "child";
  cashCounted: boolean;
};
const trPortfolio: DepotPortfolio = {
  id: "p-tr",
  brokerage: "Trade Republic",
  portfolioType: "standard",
  cashCounted: false,
};
const ibkrPortfolio: DepotPortfolio = {
  id: "p-ibkr",
  brokerage: "Interactive Brokers",
  portfolioType: "standard",
  cashCounted: false,
};

let savedTr = false;
let savedIbkr = false;

beforeEach(() => {
  vi.clearAllMocks();
  savedTr = false;
  savedIbkr = false;
  api.updateTrConnection.mockImplementation(
    async ({ autoBookSynced }: { autoBookSynced: boolean }) => {
      savedTr = autoBookSynced;
      return { ...TR_CONNECTED, autoBookSynced };
    },
  );
  api.updateIbkrConnection.mockImplementation(
    async ({ autoBookSynced }: { autoBookSynced: boolean }) => {
      savedIbkr = autoBookSynced;
      return { ...IBKR_CONNECTED, autoBookSynced };
    },
  );
  api.getTrConnection.mockImplementation(async () => ({
    ...TR_CONNECTED,
    autoBookSynced: savedTr,
  }));
  api.getIbkrConnection.mockImplementation(async () => ({
    ...IBKR_CONNECTED,
    autoBookSynced: savedIbkr,
  }));
});

type Locale = "en" | "id";
function wrap(ui: React.ReactElement, locale: Locale = "en") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "id" ? idMessages : messages}
      timeZone="UTC"
    >
      {ui}
    </NextIntlClientProvider>,
  );
}

function renderTr(
  initialTr: TrConnection,
  options: { locale?: Locale; portfolio?: DepotPortfolio } = {},
) {
  return wrap(
    <DepotConnection
      portfolio={options.portfolio ?? trPortfolio}
      initialTr={initialTr}
      initialIbkr={null}
    />,
    options.locale,
  );
}

function renderIbkr(
  initialIbkr: IbkrConnection,
  options: { locale?: Locale; portfolio?: DepotPortfolio } = {},
) {
  return wrap(
    <DepotConnection
      portfolio={options.portfolio ?? ibkrPortfolio}
      initialTr={null}
      initialIbkr={initialIbkr}
    />,
    options.locale,
  );
}

describe("auto-book synced transactions setting", () => {
  it("renders in the Trade Republic connected section and saves with Undo", async () => {
    const m = messages.BrokerConnection;
    renderTr(TR_CONNECTED);
    const sw = screen.getByRole("switch", { name: m.autoBookSynced });
    expect(sw).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(m.autoBookSyncedHint)).toBeInTheDocument();

    fireEvent.click(sw);
    await waitFor(() => expect(api.updateTrConnection).toHaveBeenCalledTimes(1));
    expect(api.updateTrConnection).toHaveBeenCalledWith({ autoBookSynced: true });
    expect(sw).toHaveAttribute("aria-checked", "true");
    expect(toast.saved).toHaveBeenCalledTimes(1);

    const undo = toast.saved.mock.calls[0]![0] as () => void;
    await act(async () => {
      undo();
    });
    await waitFor(() =>
      expect(api.updateTrConnection).toHaveBeenLastCalledWith({ autoBookSynced: false }),
    );
    expect(api.updateTrConnection).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "false"));
  });

  it("renders in the Interactive Brokers connected section and saves with Undo", async () => {
    const m = messages.BrokerConnection;
    renderIbkr(IBKR_CONNECTED);
    const sw = screen.getByRole("switch", { name: m.autoBookSynced });
    expect(sw).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(m.autoBookSyncedHint)).toBeInTheDocument();

    fireEvent.click(sw);
    await waitFor(() => expect(api.updateIbkrConnection).toHaveBeenCalledTimes(1));
    expect(api.updateIbkrConnection).toHaveBeenCalledWith({ autoBookSynced: true });
    expect(sw).toHaveAttribute("aria-checked", "true");
    expect(toast.saved).toHaveBeenCalledTimes(1);

    const undo = toast.saved.mock.calls[0]![0] as () => void;
    await act(async () => {
      undo();
    });
    await waitFor(() =>
      expect(api.updateIbkrConnection).toHaveBeenLastCalledWith({ autoBookSynced: false }),
    );
    expect(api.updateIbkrConnection).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "false"));
  });

  it("reflects autoBookSynced when it is already on", () => {
    const m = messages.BrokerConnection;
    savedTr = true;
    savedIbkr = true;
    const tr = renderTr({ ...TR_CONNECTED, autoBookSynced: true });
    expect(screen.getByRole("switch", { name: m.autoBookSynced })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    tr.unmount();

    renderIbkr({ ...IBKR_CONNECTED, autoBookSynced: true });
    expect(screen.getByRole("switch", { name: m.autoBookSynced })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("reverts the switch and shows the failure toast when the save is refused", async () => {
    const m = messages.BrokerConnection;
    api.updateTrConnection.mockRejectedValueOnce(new Error("403"));
    renderTr(TR_CONNECTED);
    const sw = screen.getByRole("switch", { name: m.autoBookSynced });

    fireEvent.click(sw);
    await waitFor(() => expect(toast.failed).toHaveBeenCalledTimes(1));
    expect(toast.saved).not.toHaveBeenCalled();
    expect(sw).toHaveAttribute("aria-checked", "false");
  });

  it("is hidden when the connection is disconnected", () => {
    const m = messages.BrokerConnection;
    const tr = renderTr({ ...TR_CONNECTED, status: "disconnected", portfolioId: null });
    expect(screen.queryByRole("switch", { name: m.autoBookSynced })).toBeNull();
    expect(screen.queryByText(m.autoBookSynced)).toBeNull();
    tr.unmount();

    renderIbkr({ ...IBKR_CONNECTED, status: "disconnected", portfolioId: null });
    expect(screen.queryByRole("switch", { name: m.autoBookSynced })).toBeNull();
    expect(screen.queryByText(m.autoBookSynced)).toBeNull();
  });

  it("is hidden for the Trade Republic child-depot note", () => {
    const m = messages.BrokerConnection;
    renderTr(TR_CONNECTED, {
      portfolio: { ...trPortfolio, portfolioType: "child" },
    });
    expect(screen.getByText(messages.PortfolioForm.trChildUnsupported)).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: m.autoBookSynced })).toBeNull();
  });

  it("shows on an expired connection, but not while the credentials form is open", () => {
    const m = messages.BrokerConnection;
    renderTr({ ...TR_CONNECTED, status: "expired" });
    expect(screen.getByRole("switch", { name: m.autoBookSynced })).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: messages.TradeRepublic.useOtherCredentials }),
    );
    expect(screen.queryByRole("switch", { name: m.autoBookSynced })).toBeNull();
  });

  it("shows on an expired Interactive Brokers connection but not on an error one", () => {
    const m = messages.BrokerConnection;
    const expired = renderIbkr({
      ...IBKR_CONNECTED,
      status: "expired",
      lastError: "session expired",
    });
    expect(screen.getByRole("switch", { name: m.autoBookSynced })).toBeInTheDocument();
    expect(screen.getByText(m.autoBookSyncedHint)).toBeInTheDocument();
    expired.unmount();

    renderIbkr({ ...IBKR_CONNECTED, status: "error", lastError: "auth failed" });
    expect(screen.queryByRole("switch", { name: m.autoBookSynced })).toBeNull();
    expect(screen.queryByText(m.autoBookSynced)).toBeNull();
  });

  it("renders the Indonesian strings under messages/id.json", () => {
    const m = idMessages.BrokerConnection;
    renderIbkr(IBKR_CONNECTED, { locale: "id" });
    expect(screen.getByRole("switch", { name: m.autoBookSynced })).toBeInTheDocument();
    expect(screen.getByText(m.autoBookSyncedHint)).toBeInTheDocument();
  });
});

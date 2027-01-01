import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { AdminProvider, AdminProvidersResponse } from "@portfolio/api-client";
import { makeToast, NOW, renderIntl, WithFmt } from "./admin-test-utils";

const toast = vi.hoisted(() => ({ current: null as null | ReturnType<typeof makeToast> }));
vi.mock("@/components/ui/save-toast", async (orig) => ({
  ...(await orig<typeof import("../src/components/ui/save-toast")>()),
  useSaveToast: () => toast.current,
}));

import {
  MarketSection,
  marketCounts,
  providerState,
  type AdminMarketClient,
} from "../src/components/admin/market-section";

function provider(
  over: Partial<AdminProvider> & Pick<AdminProvider, "id" | "label">,
): AdminProvider {
  return {
    configured: true,
    enabled: true,
    priority: 1,
    usage: null,
    pausedUntil: null,
    hasKey: false,
    keyHint: null,
    hasUrl: false,
    keySource: null,
    ...over,
  };
}

const PROVIDERS: AdminProvider[] = [
  provider({
    id: "twelvedata",
    label: "Twelve Data",
    hasKey: true,
    keyHint: "••••a1b2",
    keySource: "db",
    usage: { source: "provider", window: "day", used: 412, limit: 800 },
  }),
  provider({ id: "goldapi", label: "GoldAPI", configured: false, keySource: null }),
  provider({ id: "yahoo", label: "Yahoo Finance" }),
  provider({
    id: "eodhd",
    label: "EODHD",
    keySource: "env",
    pausedUntil: "2026-12-07T00:00:00Z",
    usage: { source: "provider", window: "day", used: 20, limit: 20 },
  }),
  provider({ id: "coingecko", label: "CoinGecko", enabled: false }),
];

const response = (providers = PROVIDERS, encryptionEnabled = true): AdminProvidersResponse => ({
  providers,
  encryptionEnabled,
});

function makeClient(over: Partial<AdminMarketClient> = {}): AdminMarketClient {
  return {
    updateAdminProviders: vi.fn(
      async (rows: { id: string; enabled: boolean; priority: number }[]) =>
        response(
          rows.map((r) => ({
            ...PROVIDERS.find((p) => p.id === r.id)!,
            enabled: r.enabled,
            priority: r.priority,
          })),
        ),
    ),
    setAdminProviderCredential: vi.fn(async () => response()),
    clearAdminProviderCredential: vi.fn(async () => response()),
    ...over,
  } as AdminMarketClient;
}

function renderSection(client = makeClient(), initial = response(), initialReorder = false) {
  renderIntl(
    <WithFmt>
      {(fmt) => (
        <MarketSection
          client={client}
          initial={initial}
          now={NOW}
          fmt={fmt}
          initialReorder={initialReorder}
        />
      )}
    </WithFmt>,
  );
  return client;
}

const order = () =>
  within(screen.getByRole("list", { name: "Fallback order" }))
    .getAllByRole("listitem")
    .map((li) => li.querySelector(".font-semibold")?.textContent);

beforeEach(() => {
  toast.current = makeToast();
});

describe("market data helpers", () => {
  it("names each provider's state and counts the credentials", () => {
    expect(PROVIDERS.map((p) => providerState(p, NOW))).toEqual([
      "active",
      "noKey",
      "active",
      "paused",
      "off",
    ]);
    // A pause that already ended reads as active again.
    expect(providerState(PROVIDERS[3]!, new Date("2026-12-08T00:00:00Z"))).toBe("active");
    expect(marketCounts(PROVIDERS, NOW)).toEqual({
      total: 5,
      active: 2,
      paused: 1,
      noKey: 1,
      off: 1,
      db: 1,
      env: 1,
      missing: 1,
      notNeeded: 2,
    });
  });
});

describe("MarketSection", () => {
  it("lists the order with key, quota and state, and explains it on the side", () => {
    renderSection();
    expect(order()).toEqual(["Twelve Data", "GoldAPI", "Yahoo Finance", "EODHD", "CoinGecko"]);
    expect(
      screen.getByText(/5 providers · 2 active · 1 paused · 1 without key · 1 off$/),
    ).toBeInTheDocument();
    expect(screen.getByText("Key ••••a1b2")).toBeInTheDocument();
    expect(screen.getByText("412 / 800 today")).toBeInTheDocument();
    expect(screen.getByText("Paused until tomorrow 00:00 UTC")).toBeInTheDocument();
    expect(screen.getByText("No key, skipped")).toBeInTheDocument();
    expect(screen.getByText("Off, skipped")).toBeInTheDocument();
    expect(screen.getAllByText("No key needed")).toHaveLength(2);
    expect(screen.getByText("How the order works")).toBeInTheDocument();
    expect(screen.getByText("Credentials encrypted at rest")).toBeInTheDocument();
  });

  it("saves a switch at once with the toast, and Undo puts it back", async () => {
    const client = renderSection();
    fireEvent.click(screen.getByRole("switch", { name: "Enabled: Yahoo Finance" }));
    await waitFor(() => expect(client.updateAdminProviders).toHaveBeenCalledTimes(1));
    expect(vi.mocked(client.updateAdminProviders).mock.calls[0]![0]).toContainEqual({
      id: "yahoo",
      enabled: false,
      priority: 3,
    });
    await waitFor(() => expect(toast.current!.saved).toHaveBeenCalled());
    const undo = toast.current!.saved.mock.calls[0]![0] as () => void;
    await act(async () => undo());
    await waitFor(() => expect(client.updateAdminProviders).toHaveBeenCalledTimes(2));
    expect(vi.mocked(client.updateAdminProviders).mock.calls[1]![0]).toContainEqual({
      id: "yahoo",
      enabled: true,
      priority: 3,
    });
  });

  it("rolls a failed save back and offers Retry", async () => {
    const client = renderSection(
      makeClient({ updateAdminProviders: vi.fn(async () => Promise.reject(new Error("boom"))) }),
    );
    const sw = screen.getByRole("switch", { name: "Enabled: Yahoo Finance" });
    fireEvent.click(sw);
    await waitFor(() => expect(toast.current!.failed).toHaveBeenCalled());
    expect(sw).toHaveAttribute("aria-checked", "true");
    expect(client.updateAdminProviders).toHaveBeenCalledTimes(1);
  });

  it("phones reorder with Move up / Move down, every move saved", async () => {
    const client = renderSection(makeClient(), response(), true);
    expect(screen.getByRole("button", { name: "Done" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Move up: Twelve Data" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Move down: Twelve Data" }));
    await waitFor(() => expect(client.updateAdminProviders).toHaveBeenCalled());
    expect(vi.mocked(client.updateAdminProviders).mock.calls[0]![0].slice(0, 2)).toEqual([
      { id: "goldapi", enabled: true, priority: 1 },
      { id: "twelvedata", enabled: true, priority: 2 },
    ]);
    await waitFor(() => expect(order().slice(0, 2)).toEqual(["GoldAPI", "Twelve Data"]));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("button", { name: /Move up/ })).toBeNull();
  });

  it("edits a key in its row: Save shows Key saved, Clear key asks first", async () => {
    const client = renderSection();
    fireEvent.click(screen.getByRole("button", { name: "Edit API key: Twelve Data" }));
    fireEvent.change(screen.getByPlaceholderText("Paste API key…"), {
      target: { value: "new-key" },
    }); // pragma: allowlist secret
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(client.setAdminProviderCredential).toHaveBeenCalledWith("twelvedata", {
        apiKey: "new-key", // pragma: allowlist secret
      }),
    );
    await waitFor(() => expect(toast.current!.done).toHaveBeenCalledWith("Key saved"));

    fireEvent.click(screen.getByRole("button", { name: "Edit API key: Twelve Data" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear key" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Twelve Data · ••••a1b2")).toBeInTheDocument();
    expect(client.clearAdminProviderCredential).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear key" }));
    await waitFor(() =>
      expect(client.clearAdminProviderCredential).toHaveBeenCalledWith("twelvedata"),
    );
    await waitFor(() => expect(toast.current!.done).toHaveBeenCalledWith("Key cleared"));
  });

  it("a key saved in a row updates the row and the counts", async () => {
    const withKey = PROVIDERS.map((p) =>
      p.id === "goldapi"
        ? { ...p, configured: true, hasKey: true, keyHint: "••••zz99", keySource: "db" as const }
        : p,
    );
    const client = renderSection(
      makeClient({ setAdminProviderCredential: vi.fn(async () => response(withKey)) }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Set API key" }));
    fireEvent.change(screen.getByPlaceholderText("Paste API key…"), { target: { value: "k" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(client.setAdminProviderCredential).toHaveBeenCalled());
    expect(await screen.findByText("Key ••••zz99")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Enabled: GoldAPI" })).toBeInTheDocument();
    expect(screen.queryByText("No key, skipped")).toBeNull();
  });

  it("offers Set API key for a provider without one, and no key controls without encryption", () => {
    renderSection();
    expect(screen.getByRole("button", { name: "Set API key" })).toBeInTheDocument();
  });

  it("without encryption: no key editors, and the side box says why", () => {
    renderSection(makeClient(), response(PROVIDERS, false));
    expect(screen.queryByRole("button", { name: /Edit API key/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Set API key" })).toBeNull();
    expect(screen.getAllByText("Key management off").length).toBeGreaterThan(0);
  });

  it("keeps the key editor in a collapsible, instant under reduced motion", () => {
    renderSection();
    const edit = () => screen.getByRole("button", { name: "Edit API key: Twelve Data" });
    expect(edit()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByPlaceholderText("Paste API key…")).toBeNull();

    fireEvent.click(edit());
    expect(edit()).toHaveAttribute("aria-expanded", "true");
    const input = screen.getByPlaceholderText("Paste API key…");
    const root = input.closest(".collapsible")!;
    expect(root).toHaveAttribute("data-open", "true");
    expect(root).not.toHaveAttribute("hidden");

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(edit());
      expect(edit()).toHaveAttribute("aria-expanded", "false");
      expect(root).toHaveAttribute("hidden");
      expect(root).toHaveAttribute("data-open", "false");
      expect(screen.queryByPlaceholderText("Paste API key…")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });
});

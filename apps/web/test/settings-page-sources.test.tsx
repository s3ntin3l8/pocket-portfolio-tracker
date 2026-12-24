import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type * as React from "react";
import { createTranslator } from "next-intl";
import type { IbkrConnection, TrConnection } from "@portfolio/api-client";
import type { ServerStatus } from "../src/components/settings-page/status";
import en from "../messages/en.json";
import id from "../messages/id.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

// A key-echoing translator: the server component's structure is what is under test.
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "en"),
  getTranslations: vi.fn(async (namespace?: string) => {
    const t = (key: string, values?: Record<string, unknown>) =>
      `${namespace ?? ""}.${key}${values ? `:${JSON.stringify(values)}` : ""}`;
    return Object.assign(t, { has: () => true });
  }),
}));

// Only the whole-page test reads the loaders: each answers "nothing there".
const stored = { checkedAt: "2026-06-30T12:00:00.000Z" };
vi.mock("@/lib/server-api", () => ({
  loadMe: async () => null,
  loadPreferences: async () => null,
  loadApiTokens: async () => [],
  loadTrConnection: async () => null,
  loadIbkrConnection: async () => null,
  loadPortfoliosList: async () => ({ portfolios: [] }),
  loadAccountHolders: async () => [],
  loadLastIntegrityReport: async () => stored,
  loadHouseholdTotal: async () => null,
}));

const { ConnectedSources, serverStatusLine, SettingsPage } =
  await import("../src/components/settings-page/settings-page");

const tr = (status: TrConnection["status"], portfolioId: string | null = "p1"): TrConnection => ({
  status,
  portfolioId,
  lastSyncAt: null,
  lastError: null,
  lastReconciliation: null,
  syncing: false,
  autoBookSynced: false,
});
const ibkr = (status: IbkrConnection["status"]): IbkrConnection => ({
  status,
  portfolioId: "p2",
  flexAccountId: null,
  lastSyncAt: null,
  lastError: null,
  lastReconciliation: null,
  syncing: false,
  autoBookSynced: false,
});

async function renderSources(t: TrConnection | null, i: IbkrConnection | null) {
  render((await ConnectedSources({ tr: t, ibkr: i })) as React.ReactElement);
}

describe("ConnectedSources", () => {
  it("says no broker is connected when there is none", async () => {
    await renderSources(null, tr("disconnected") as never);
    expect(screen.getByText("SettingsPage.sourcesNone")).toBeInTheDocument();
  });

  it("lists each connected broker with its status, linking to its depot's connection", async () => {
    await renderSources(tr("expired"), ibkr("connected"));
    const trLink = screen.getByRole("link", { name: /Settings.dataSourceTr/ });
    expect(trLink).toHaveAttribute("href", "/accounts/depot/p1#connection");
    expect(trLink).toHaveTextContent("TradeRepublic.status.expired");
    expect(trLink).toHaveTextContent("Settings.dataSourceOff");
    const ibkrLink = screen.getByRole("link", { name: /Settings.dataSourceIbkr/ });
    expect(ibkrLink).toHaveAttribute("href", "/accounts/depot/p2#connection");
    expect(ibkrLink).toHaveTextContent("Settings.dataSourceOn");
  });

  it("shows a connection bound to no depot without a link", async () => {
    await renderSources(tr("connected", null), null);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Settings.dataSourceTr")).toBeInTheDocument();
  });
});

describe("serverStatusLine", () => {
  const line = (locale: "en" | "id", status: ServerStatus) =>
    serverStatusLine(
      status,
      createTranslator({
        locale,
        messages: locale === "en" ? en : id,
        namespace: "SettingsPage",
      }) as never,
    );
  const busy = { failed: 1, late: 1, attention: 4, schedulerOff: false };
  const clear = { failed: 0, late: 0, attention: 0, schedulerOff: false };

  it("names what needs attention, in the Admin page's order", () => {
    expect(line("en", busy)).toBe("1 job failed · 1 job late · 4 need attention");
    expect(line("id", busy)).toBe("1 tugas gagal · 1 tugas terlambat · 4 perlu perhatian");
    expect(line("en", { ...clear, late: 2, schedulerOff: true })).toBe(
      "Scheduler not running · 2 jobs late",
    );
  });

  it("says all jobs are on time when nothing needs attention", () => {
    expect(line("en", clear)).toBe("All jobs on time");
    expect(line("id", clear)).toBe("Semua tugas tepat waktu");
  });
});

describe("SettingsPage", () => {
  it("seeds the data-check store with the stored result", async () => {
    const page = await SettingsPage({ active: null });
    expect(page.props.report).toBe(stored);
  });
});

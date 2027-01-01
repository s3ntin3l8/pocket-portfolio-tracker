import { beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import en from "../messages/en.json";
import { formatNetWorth } from "../src/lib/utils";

const loadHouseholdTotal = vi.fn();

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const messages = (await import("../messages/en.json")).default;
  return {
    getLocale: async () => "en",
    getTranslations: async (namespace: "Settings") =>
      createTranslator({ locale: "en", messages, namespace }),
  };
});
const depot = (id: string) => ({ id, name: id, accountHolderId: "h1" });
vi.mock("@/lib/server-api", () => ({
  loadMe: async () => null,
  loadPreferences: async () => null,
  loadApiTokens: async () => ({ status: "ok", data: [] }),
  loadTrConnection: async () => ({ status: "ok", data: null }),
  loadIbkrConnection: async () => ({ status: "ok", data: null }),
  loadPortfoliosList: async () => ({ portfolios: [depot("p1"), depot("p2")] }),
  loadAccountHolders: async () => [{ id: "h1", name: "Sample" }],
  loadAdminJobs: async () => null,
  loadAdminUnmappedEventTypes: async () => [],
  loadLastIntegrityReport: async () => null,
  loadHouseholdTotal: (prefs: unknown) => loadHouseholdTotal(prefs),
}));

const { SettingsPage } = await import("../src/components/settings-page/settings-page");

type Props = Record<string, unknown>;

/** Every element in an unrendered tree, so the page's wiring can be read off its props. */
function elements(node: unknown): React.ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement<Props>(node)) return [];
  return [node, ...Object.values(node.props).flatMap(elements)];
}

async function page(active: "preferences" | null) {
  // The page wraps its view in the data-check store's seed.
  const seed = (await SettingsPage({ active })) as React.ReactElement<{
    children: React.ReactElement<{
      menu: React.ReactElement<{ accounts: { counts: string } }>;
      sections: { node: React.ReactNode }[];
    }>;
  }>;
  return seed.props.children.props;
}

const counts = "2 depots";
const total = (over: Props = {}) => ({
  netWorth: "123456.7",
  displayCurrency: "EUR",
  fxMissingCurrencies: [],
  ...over,
});
const tileStatus = async () => (await page(null)).menu.props.accounts.counts;

beforeEach(() => {
  loadHouseholdTotal.mockReset();
  loadHouseholdTotal.mockResolvedValue(total());
});

describe("the phone Accounts tile", () => {
  it("ends with the API's household total in the display currency", async () => {
    const status = await tileStatus();
    expect(status).toContain(counts);
    expect(status.endsWith(formatNetWorth("123456.7", "EUR", "en"))).toBe(true);
  });

  it("names the currencies the total leaves out", async () => {
    loadHouseholdTotal.mockResolvedValue(total({ fxMissingCurrencies: ["SEK"] }));
    const status = await tileStatus();
    expect(status).toContain(formatNetWorth("123456.7", "EUR", "en"));
    expect(status).toContain("excl. SEK");
  });

  it("shows counts only when the net worth is unavailable", async () => {
    loadHouseholdTotal.mockResolvedValue(null);
    expect((await tileStatus()).endsWith(counts)).toBe(true);
  });

  it("asks for no net worth on a sub-page", async () => {
    await page("preferences");
    expect(loadHouseholdTotal).not.toHaveBeenCalled();
  });
});

describe("the keyboard shortcuts row", () => {
  it("passes its hint as a long hint", async () => {
    const { sections } = await page("preferences");
    const row = elements(sections.map((s) => s.node)).find(
      (e) => e.props.label === en.Settings.shortcutsLabel,
    );
    expect(row?.props.longHint).toBe(en.Settings.shortcutsHint);
    expect(row?.props.hint).toBeUndefined();
  });
});

import { ReconciliationBannerGroup } from "../src/components/reconciliation-banner-group";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

const api = vi.hoisted(() => ({
  dismissPortfolioAnomalies: vi.fn(),
  undismissPortfolioAnomalies: vi.fn(),
  refresh: vi.fn(),
  failed: vi.fn(),
  done: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ useApiClient: () => api }));
vi.mock("@/components/ui/save-toast", () => ({
  useSaveToast: () => ({ failed: api.failed, done: api.done }),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh: api.refresh }),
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

import { ApiError } from "@portfolio/api-client";
import messages from "../messages/en.json";
import { ReconciliationBanner } from "../src/components/transactions/activity-banners";
import {
  anomalyLabel,
  reconciliationItem,
  reconciliationItems,
  type AnomalyTranslator,
} from "../src/lib/utils";

const render = (node: React.ReactNode) =>
  rtlRender(node, {
    wrapper: ({ children }) => (
      <NextIntlClientProvider locale="en" messages={messages}>
        {children}
      </NextIntlClientProvider>
    ),
  });

beforeEach(() => {
  api.dismissPortfolioAnomalies.mockReset().mockResolvedValue(undefined);
  api.undismissPortfolioAnomalies.mockReset().mockResolvedValue(undefined);
  api.refresh.mockReset();
  api.failed.mockReset();
  api.done.mockReset();
});

// Minimal ICU-ish translator over the real EN messages: enough for `{name}` interpolation.
const ta: AnomalyTranslator = (key, values) => {
  const path = key.split(".");
  let node: unknown = messages.Anomalies;
  for (const p of path) node = (node as Record<string, unknown>)[p];
  return String(node).replace(/\{(\w+)\}/g, (_, k) => values?.[k] ?? `{${k}}`);
};

describe("reconciliation anomaly labels", () => {
  it("formats cash amounts as money in their currency, not raw decimal strings", () => {
    const label = anomalyLabel(
      {
        code: "reconciliation_gap",
        meta: { currency: "EUR", reported: "271.35", derived: "277.6105676789849252" },
      },
      ta,
      "en",
    );
    expect(label).toBe(
      "Cash is €6.26 off the broker's balance (EUR: reported €271.35, derived €277.61)",
    );
  });

  it("formats position quantities (trimmed, ≤6 dp) and names the instrument when resolved", () => {
    const label = anomalyLabel(
      {
        code: "position_gap",
        meta: {
          isin: "US56035L1044",
          symbol: "MAIN",
          reported: "29.012179",
          derived: "28.876429",
        },
      },
      ta,
      "en",
    );
    expect(label).toBe(
      "Position reconciliation gap vs. broker (MAIN · US56035L1044: reported 29.012179, derived 28.876429)",
    );
  });

  it("falls back to the bare ISIN when the instrument isn't known", () => {
    const label = anomalyLabel(
      { code: "position_gap", meta: { isin: "XX0000000001", reported: "1.500000", derived: "1" } },
      ta,
      "en",
    );
    expect(label).toContain("(XX0000000001: reported 1.5, derived 1)");
  });
});

describe("cash gap with a malformed currency", () => {
  it("falls back to the raw values instead of throwing", () => {
    const label = anomalyLabel(
      { code: "reconciliation_gap", meta: { currency: "", reported: "1.5", derived: "2" } },
      ta,
      "en",
    );
    expect(label).toContain("reported 1.5, derived 2");
  });
});

describe("position gap without any identifier", () => {
  it("never renders empty parentheses", () => {
    const label = anomalyLabel(
      { code: "position_gap", meta: { reported: "2", derived: "1" } },
      ta,
      "en",
    );
    expect(label).toContain("(—: reported 2, derived 1)");
  });
});

describe("reconciliationItem", () => {
  it("titles a position gap as a position, links to the instrument, keys per portfolio", () => {
    const item = reconciliationItem(
      {
        code: "position_gap",
        meta: {
          isin: "US1",
          instrumentId: "inst-1",
          portfolioId: "p1",
          reported: "2",
          derived: "1",
        },
      },
      ta,
      "en",
    );
    expect(item.title).toBe("Position doesn't reconcile");
    expect(item.action).toEqual({ href: "/instruments/inst-1", label: "View holding" });
    expect(item.key).toBe("position_gap:US1:p1");
  });

  it("titles a cash gap as cash and links to its portfolio's settings (connection lives there)", () => {
    const item = reconciliationItem(
      { code: "reconciliation_gap", meta: { currency: "EUR", reported: "1", derived: "2" } },
      ta,
      "en",
      "p9",
    );
    expect(item.title).toBe("Cash doesn't reconcile");
    expect(item.action).toEqual({
      href: "/accounts/depot/p9#connection",
      label: "Open connection",
    });
  });

  it("offers no link when the target isn't known", () => {
    const item = reconciliationItem(
      { code: "position_gap", meta: { isin: "US1", reported: "2", derived: "1" } },
      ta,
      "en",
    );
    expect(item.action).toBeUndefined();
  });
});

describe("reconciliationItems", () => {
  const cash = (
    code: "reconciliation_gap" | "reconciliation_drift",
    currency: string,
    extra: Record<string, unknown> = {},
  ) => ({
    code,
    meta: {
      portfolioId: "p1",
      currency,
      reported: "102",
      derived: "100",
      diff: "-2",
      ...(code === "reconciliation_drift" ? { driftSincePrev: "1" } : {}),
      ...extra,
    },
  });

  it("folds a gap and its drift for the same depot, broker and currency into one row", () => {
    const items = reconciliationItems(
      [cash("reconciliation_gap", "EUR"), cash("reconciliation_drift", "EUR")],
      ta,
      "en",
    );
    expect(items).toHaveLength(1);
    expect(items[0]!.title).toBe("Cash doesn't reconcile");
    expect(items[0]!.detail).toBe(
      "Cash is €2.00 off the broker's balance, €1.00 of it new since the last sync (EUR: reported €102.00, derived €100.00)",
    );
    expect(items[0]!.action?.href).toBe("/accounts/depot/p1#connection");
  });

  it("keeps a gap without a drift and a drift without a gap on their own wording", () => {
    const [gap] = reconciliationItems([cash("reconciliation_gap", "EUR")], ta, "en");
    expect(gap!.detail).toContain("Cash is €2.00 off the broker's balance (EUR:");
    const [drift] = reconciliationItems([cash("reconciliation_drift", "EUR")], ta, "en");
    expect(drift!.detail).toContain(
      "The cash gap to the broker changed by €1.00 since the last sync",
    );
    expect(drift!.detail).toContain("€2.00 off");
  });

  it("keeps different currencies as separate rows", () => {
    const items = reconciliationItems(
      [cash("reconciliation_gap", "EUR"), cash("reconciliation_drift", "USD")],
      ta,
      "en",
    );
    expect(items).toHaveLength(2);
    expect(items[0]!.detail).toContain("Cash is €2.00 off");
    expect(items[1]!.detail).toContain("The cash gap to the broker changed by $1.00");
  });

  it("gives each broker of one depot its own row", () => {
    const items = reconciliationItems(
      [
        cash("reconciliation_gap", "EUR", { broker: "tr" }),
        cash("reconciliation_drift", "EUR", { broker: "tr" }),
        cash("reconciliation_gap", "EUR", { broker: "ibkr" }),
        cash("reconciliation_drift", "EUR", { broker: "ibkr" }),
      ],
      ta,
      "en",
    );
    expect(items).toHaveLength(2);
    expect(new Set(items.map((i) => i.key)).size).toBe(2);
  });

  it("does not merge across depots", () => {
    const items = reconciliationItems(
      [
        cash("reconciliation_gap", "EUR"),
        cash("reconciliation_drift", "EUR", { portfolioId: "p2" }),
      ],
      ta,
      "en",
    );
    expect(items).toHaveLength(2);
  });
});

describe("ReconciliationBanner action", () => {
  it("renders the link only when an action is given", () => {
    const { rerender } = render(<ReconciliationBanner title="T" detail="D" tag="Portfolio" />);
    expect(screen.queryByRole("link")).toBeNull();
    rerender(
      <ReconciliationBanner
        title="T"
        detail="D"
        tag="Portfolio"
        action={{ href: "/instruments/i1", label: "View holding" }}
      />,
    );
    expect(screen.getByRole("link", { name: "View holding" })).toHaveAttribute(
      "href",
      "/instruments/i1",
    );
  });
});

describe("ReconciliationBanner action link", () => {
  it("is underlined at rest and a 44px target, in every row", () => {
    render(
      <ReconciliationBanner
        title="T"
        detail="D"
        tag="Portfolio"
        action={{ href: "/instruments/i1", label: "View holding" }}
        rows={[{ key: "r", detail: "E", action: { href: "/accounts", label: "Open connection" } }]}
      />,
    );
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveClass("underline", "min-h-hit", "inline-flex", "items-center");
    }
  });
});

describe("ReconciliationBanner dismiss", () => {
  it("is a 44px icon button named by the caller's label, only when it can dismiss", () => {
    const onDismiss = vi.fn();
    const { rerender } = render(<ReconciliationBanner title="T" detail="D" tag="Portfolio" />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(
      <ReconciliationBanner
        title="T"
        detail="D"
        tag="Portfolio"
        dismissLabel="Hide for now"
        onDismiss={onDismiss}
      />,
    );
    const button = screen.getByRole("button", { name: "Hide for now" });
    expect(button).toHaveClass("size-hit");
    fireEvent.click(button);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  const gap = (key: string, portfolioId: string, dismissed = false) => ({
    key,
    code: "position_gap",
    title: "Position doesn't reconcile",
    detail: `detail ${key}`,
    tag: "Portfolio",
    dismissLabel: "Hide",
    refs: [{ portfolioId, code: "position_gap" as const, fingerprint: `fp-${key}` }],
    dismissed,
  });
  const group = (...items: ReturnType<typeof gap>[]) => (
    <ReconciliationBannerGroup groupTitle="Group" items={items} />
  );

  it("stores the dismissal of every bundled gap on its own portfolio", async () => {
    render(group(gap("a", "p1"), gap("b", "p2")));
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByText("detail a")).toBeNull();
    expect(screen.getByRole("button", { name: "2 dismissed · Show again" })).toBeInTheDocument();
    await waitFor(() => expect(api.refresh).toHaveBeenCalled());
    expect(api.dismissPortfolioAnomalies.mock.calls).toEqual([
      ["p1", [{ code: "position_gap", fingerprint: "fp-a" }]],
      ["p2", [{ code: "position_gap", fingerprint: "fp-b" }]],
    ]);
    expect(api.failed).not.toHaveBeenCalled();
  });

  it("rolls back and reports a failed dismissal, with a retry", async () => {
    api.dismissPortfolioAnomalies.mockRejectedValueOnce(new Error("offline"));
    render(group(gap("a", "p1")));
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(await screen.findByText("detail a")).toBeInTheDocument();
    expect(api.failed).toHaveBeenCalledOnce();
    api.failed.mock.calls[0]![0]();
    await waitFor(() => expect(screen.queryByText("detail a")).toBeNull());
    expect(api.dismissPortfolioAnomalies).toHaveBeenCalledTimes(2);
  });

  it("says the gap changed, without a retry, when the figure moved", async () => {
    api.dismissPortfolioAnomalies.mockRejectedValueOnce(new ApiError(409, "anomaly_changed"));
    render(<ReconciliationBannerGroup items={[gap("a", "p1")]} groupTitle="Gaps" />);
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));

    await waitFor(() =>
      expect(api.done).toHaveBeenCalledWith("The gap changed, so it is shown again"),
    );
    expect(api.failed).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Hide" })).toBeInTheDocument();
  });

  it("shows a stored dismissal as a count, and restores it", async () => {
    render(group(gap("a", "p1", true)));
    expect(screen.queryByText("detail a")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "1 dismissed · Show again" }));
    expect(screen.getByText("detail a")).toBeInTheDocument();
    await waitFor(() => expect(api.refresh).toHaveBeenCalled());
    expect(api.undismissPortfolioAnomalies).toHaveBeenCalledWith("p1", [
      { code: "position_gap", fingerprint: "fp-a" },
    ]);
  });

  it("follows the server again once it has confirmed the choice", async () => {
    const { rerender } = render(group(gap("a", "p1")));
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(api.refresh).toHaveBeenCalled());
    rerender(group(gap("a", "p1", true)));
    // Restored on another device.
    rerender(group(gap("a", "p1")));
    expect(screen.getByText("detail a")).toBeInTheDocument();
  });
});

describe("reconciliationItem key", () => {
  it("tells a TR and an IBKR gap in the same currency apart", () => {
    const base = { code: "reconciliation_gap", meta: { currency: "EUR", portfolioId: "p1" } };
    const tr = reconciliationItem({ ...base, meta: { ...base.meta, broker: "tr" } }, ta, "en");
    const ibkr = reconciliationItem({ ...base, meta: { ...base.meta, broker: "ibkr" } }, ta, "en");
    expect(tr.key).not.toBe(ibkr.key);
  });
});

describe("ReconciliationBannerGroup", () => {
  const item = (key: string, code: string, title: string) => ({
    key,
    code,
    title,
    detail: `detail ${key}`,
    tag: "Portfolio",
    dismissLabel: "Hide",
    refs: [],
    dismissed: false,
  });

  it("keeps a lone gap's own title and bundles several reconciliation gaps under the group title", () => {
    const { rerender } = render(
      <ReconciliationBannerGroup
        groupTitle="Group"
        items={[item("a", "reconciliation_gap", "Cash doesn't reconcile")]}
      />,
    );
    expect(screen.getByText("Cash doesn't reconcile")).toBeInTheDocument();
    rerender(
      <ReconciliationBannerGroup
        groupTitle="Group"
        items={[
          item("a", "reconciliation_gap", "Cash doesn't reconcile"),
          item("b", "position_gap", "Position doesn't reconcile"),
        ]}
      />,
    );
    expect(screen.getByText("Group")).toBeInTheDocument();
    expect(screen.getByText("detail a")).toBeInTheDocument();
    expect(screen.getByText("detail b")).toBeInTheDocument();
  });

  it("titles a merged cash row bundled with a position gap by the group title", () => {
    render(
      <ReconciliationBannerGroup
        groupTitle="Group"
        items={[
          item("a", "reconciliation_gap_drift", "Cash doesn't reconcile"),
          item("b", "position_gap", "Position doesn't reconcile"),
        ]}
      />,
    );
    expect(screen.getByText("Group")).toBeInTheDocument();
  });

  it("uses no reconciliation title when a non-reconciliation anomaly is bundled", () => {
    render(
      <ReconciliationBannerGroup
        groupTitle="Group"
        items={[item("a", "negative_cash", "Negative cash"), item("b", "oversell", "Oversell")]}
      />,
    );
    expect(screen.queryByText("Group")).toBeNull();
    expect(screen.getByText("Negative cash")).toBeInTheDocument();
  });
});

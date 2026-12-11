import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { AppShell } from "../src/components/app-shell";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));

vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/components/portfolio-switcher", () => ({ PortfolioSwitcher: () => null }));
const addMenuProps = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock("@/components/add-transaction-menu", () => ({
  AddTransactionMenu: (props: Record<string, unknown>) => {
    addMenuProps.current = props;
    return null;
  },
}));
vi.mock("@/components/global-search", () => ({ GlobalSearch: () => null }));
vi.mock("@/components/install-prompt", () => ({ InstallPrompt: () => null }));
vi.mock("@/components/bottom-nav", () => ({ BottomNav: () => null }));
vi.mock("@/components/sign-out-button", () => ({ signOutAndClearCaches: vi.fn() }));
// The assistant provider fetches status through the api client; this test is about layout only.
vi.mock("@/components/assistant/assistant-provider", () => ({
  AssistantProvider: ({ children }: { children: React.ReactNode }) => children,
  AssistantSlot: () => null,
}));
vi.mock("@/components/assistant/assistant-button", () => ({ AssistantButton: () => null }));
vi.mock("@/components/nav-progress", () => ({
  NavProgressProvider: ({ children }: { children: React.ReactNode }) => children,
  LinkPendingSignal: () => null,
}));
vi.mock("@/components/full-screen-overlay", () => ({
  FullScreenOverlayProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/route-transition", () => ({
  RouteTransition: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/pull-to-refresh", () => ({
  PullToRefresh: ({ children }: { children: React.ReactNode }) => children,
}));

describe("AppShell frame", () => {
  it("mounts the one URL-owning add menu, told whether a depot exists", () => {
    const { rerender } = render(
      <AppShell isAdmin portfolios={[]}>
        <div />
      </AppShell>,
    );
    expect(addMenuProps.current).toMatchObject({
      autoOpenFromParams: true,
      isAdmin: true,
      hasPortfolios: false,
    });
    rerender(
      <AppShell portfolios={[{ id: "p1", name: "Main" } as never]}>
        <div />
      </AppShell>,
    );
    expect(addMenuProps.current).toMatchObject({ hasPortfolios: true });
  });

  it("has no sidebar and no page title in the top bar", () => {
    const { container } = render(
      <AppShell>
        <div />
      </AppShell>,
    );
    expect(container.querySelector("aside")).toBeNull();
    // The wordmark links home; the top bar never renders a page heading (pages own their <h1>).
    expect(screen.getByRole("link", { name: "Pocket" })).toHaveAttribute("href", "/holdings");
    expect(container.querySelector("header h1, header h2")).toBeNull();
  });

  it("caps the content column at 1720px, centred", () => {
    const { container } = render(
      <AppShell>
        <div />
      </AppShell>,
    );
    const main = container.querySelector("main#main")!;
    expect(main.className).toContain("max-w-[1720px]");
    expect(main.className).toContain("mx-auto");
  });

  it("keeps the top row under the status bar and its own surface opaque", () => {
    const { container } = render(
      <AppShell>
        <div />
      </AppShell>,
    );
    const header = container.querySelector("header")!;
    expect(header.className).toContain("pt-[env(safe-area-inset-top)]");
    expect(header.className).toContain("sticky");
    expect(header.className).toContain("bg-background");
    expect(header.className).not.toMatch(/backdrop-blur|\/80/);
  });

  it("renders a skip link targeting the main landmark and labels the top-bar nav", () => {
    const { container } = render(
      <AppShell>
        <div />
      </AppShell>,
    );
    const skip = screen.getByRole("link", { name: "skipToContent" });
    expect(skip).toHaveAttribute("href", "#main");
    // The skip link comes before every other focusable element.
    expect(container.querySelector("a, button")).toBe(skip);
    expect(container.querySelector("main#main")).not.toBeNull();
    expect(screen.getByRole("navigation", { name: "primaryNav" })).toBeInTheDocument();
  });

  it("lists the destinations in reading order, the current one marked", () => {
    render(
      <AppShell>
        <div />
      </AppShell>,
    );
    const nav = screen.getByRole("navigation", { name: "primaryNav" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual([
      "holdings",
      "activity",
      "reports",
      "insights",
      "settings",
    ]);
    expect(links[0]).toHaveAttribute("aria-current", "page");
    expect(links.slice(1).every((l) => !l.hasAttribute("aria-current"))).toBe(true);
  });

  it("adds Admin to the destinations for an admin only", () => {
    const { rerender } = render(
      <AppShell>
        <div />
      </AppShell>,
    );
    const nav = () => screen.getByRole("navigation", { name: "primaryNav" });
    expect(within(nav()).queryByRole("link", { name: "admin" })).toBeNull();
    rerender(
      <AppShell isAdmin>
        <div />
      </AppShell>,
    );
    expect(within(nav()).getByRole("link", { name: "admin" })).toHaveAttribute("href", "/admin");
  });

  it("gives the Activity badge accessible text", () => {
    render(
      <AppShell anomalyCount={4}>
        <div />
      </AppShell>,
    );
    expect(screen.getByText(/needsReview/)).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
  });
});

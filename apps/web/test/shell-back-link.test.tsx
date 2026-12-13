import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { AppShell } from "../src/components/app-shell";
import { BackLink } from "../src/components/back-button";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/components/portfolio-switcher", () => ({ PortfolioSwitcher: () => null }));
vi.mock("@/components/add-transaction-menu", () => ({ AddTransactionMenu: () => null }));
vi.mock("@/components/global-search", () => ({ GlobalSearch: () => null }));
vi.mock("@/components/install-prompt", () => ({ InstallPrompt: () => null }));
vi.mock("@/components/bottom-nav", () => ({ BottomNav: () => null }));
vi.mock("@/components/frame-nav", () => ({ TopNav: () => null }));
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

class MockObserver {
  static live = new Set<MockObserver>();
  targets: Element[] = [];
  constructor(
    public callback: IntersectionObserverCallback,
    public options?: IntersectionObserverInit,
  ) {}
  observe(el: Element) {
    this.targets.push(el);
    MockObserver.live.add(this);
  }
  disconnect() {
    MockObserver.live.delete(this);
  }
}

/** Report to every live observer. `height: 0` is a control the layout does not draw. */
function intersect(isIntersecting: boolean, height = 44) {
  act(() => {
    for (const o of MockObserver.live) {
      o.callback(
        [{ isIntersecting, boundingClientRect: { height } } as IntersectionObserverEntry],
        o as unknown as IntersectionObserver,
      );
    }
  });
}

beforeEach(() => {
  MockObserver.live.clear();
  vi.stubGlobal("IntersectionObserver", MockObserver);
});
afterEach(() => vi.unstubAllGlobals());

const barLink = () => document.querySelector<HTMLAnchorElement>("header [data-shell-back]");
const pageLink = () => document.querySelector<HTMLAnchorElement>("main a")!;
const wordmark = () => screen.getByText("Pocket");

function shell(children: React.ReactNode) {
  return <AppShell>{children}</AppShell>;
}

describe("the top bar's back control", () => {
  it("is absent while the page's control is in view", () => {
    render(shell(<BackLink href="/reports" />));
    intersect(true);
    expect(barLink()).toBeNull();
    expect(pageLink()).not.toHaveAttribute("inert");
    expect(wordmark()).not.toHaveClass("invisible");
  });

  it("observes the page's control inside the shell's scroller", () => {
    render(shell(<BackLink href="/reports" />));
    const [observer] = MockObserver.live;
    expect(observer!.targets).toEqual([pageLink()]);
    expect(observer!.options?.root).toBe(document.querySelector('[data-shell="scroll"]'));
  });

  it("stands in with the same href, name and look once it has scrolled away", () => {
    render(shell(<BackLink href="/reports" label="Back to reports" />));
    intersect(false);
    const bar = barLink()!;
    expect(bar).toHaveAttribute("href", "/reports");
    expect(bar).toHaveAccessibleName("Back to reports");
    expect(bar.className).toContain("size-hit");
    expect(bar.className).not.toMatch(/animate-|transition-transform/);
    // Only one of the two is reachable; the wordmark keeps its box under the control.
    expect(pageLink()).toHaveAttribute("inert");
    expect(wordmark()).toHaveClass("invisible");

    intersect(true);
    expect(barLink()).toBeNull();
    expect(pageLink()).not.toHaveAttribute("inert");
  });

  it("stays away for a control the layout does not draw", () => {
    render(shell(<BackLink href="/settings" className="md:hidden" />));
    intersect(false, 0);
    expect(barLink()).toBeNull();
  });

  it("never shows on a page without a back link", () => {
    render(shell(<p>Holdings</p>));
    expect(MockObserver.live.size).toBe(0);
    expect(barLink()).toBeNull();
  });

  it("forgets the target when the page is left", () => {
    const { rerender } = render(shell(<BackLink key="a" href="/reports" />));
    intersect(false);
    expect(barLink()).not.toBeNull();
    rerender(shell(<p>Next page</p>));
    expect(barLink()).toBeNull();
    expect(MockObserver.live.size).toBe(0);
  });

  it("hands focus over and back with the two controls", () => {
    render(shell(<BackLink href="/reports" />));
    intersect(true);
    pageLink().focus();
    intersect(false);
    expect(barLink()).toHaveFocus();
    intersect(true);
    expect(pageLink()).toHaveFocus();
  });
});

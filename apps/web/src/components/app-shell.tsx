"use client";

import { Suspense, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import type { Portfolio, AccountHolder } from "@portfolio/api-client";
import { usePathname } from "@/i18n/navigation";
import { ScopeLink } from "@/components/scope-link";
import { LastVisitedTracker } from "@/components/last-visited-tracker";
import { ScopeSync } from "@/components/scope-sync";
import { ThemeToggle } from "@/components/theme-toggle";
import { PortfolioSwitcher } from "@/components/portfolio-switcher";
import { AddTransactionMenu } from "@/components/add-transaction-menu";
import { GlobalSearch } from "@/components/global-search";
import { AssistantButton } from "@/components/assistant/assistant-button";
import { AssistantProvider, AssistantSlot } from "@/components/assistant/assistant-provider";
import { PageCommandsProvider } from "@/components/page-commands";
import { InstallPrompt } from "@/components/install-prompt";
import { BottomNav } from "@/components/bottom-nav";
import { TopNav } from "@/components/frame-nav";
import { ShellAddProvider } from "@/components/shell-add";
import { NavProgressProvider } from "@/components/nav-progress";
import { FullScreenOverlayProvider } from "@/components/full-screen-overlay";
import { RouteTransition } from "@/components/route-transition";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { cn } from "@/lib/utils";
import { BackTargetProvider, useShellBackTarget } from "@/components/back-target";
import { ShellBackLink } from "@/components/shell-back-link";

/**
 * The bar's leading slot: the wordmark, or, once a page's own back control has scrolled away,
 * the back control over it. The wordmark keeps its box (only invisible), so nothing moves.
 */
function BarLead() {
  const back = useShellBackTarget();
  return (
    <div className="relative flex shrink-0 items-center">
      {back && <ShellBackLink target={back} />}
      <ScopeLink
        href="/holdings"
        className={cn(
          "flex min-h-hit shrink-0 items-center rounded-pill text-lg font-medium uppercase tracking-[0.14em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring tab:text-heading tab:tracking-[0.22em]",
          back && "invisible",
        )}
      >
        Pocket
      </ScopeLink>
    </div>
  );
}

export function AppShell({
  children,
  portfolios = [],
  holders = [],
  selectedId = null,
  selectedHolderId = null,
  serverScope = null,
  isAdmin = false,
  anomalyCount = 0,
}: {
  children: React.ReactNode;
  portfolios?: (Pick<Portfolio, "id" | "name" | "brokerage" | "accountHolder"> & {
    accountHolderId?: string | null;
    country?: string | null;
  })[];
  holders?: Pick<AccountHolder, "id" | "name">[];
  selectedId?: string | null;
  selectedHolderId?: string | null;
  /** The scope (cookie encoding) the layout was rendered for; drives `ScopeSync`. The
   *  layout always passes it; it is optional only so shell-only tests can omit it. */
  serverScope?: string | null;
  isAdmin?: boolean;
  anomalyCount?: number;
}) {
  const tA = useTranslations("A11y");
  const pathname = usePathname();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  // Scroll-edge hairline: the bar's bottom border only exists once content has scrolled
  // under it. A data attribute, not state, so scrolling never re-renders the shell.
  useEffect(() => {
    const scroller = scrollContainerRef.current;
    const header = headerRef.current;
    if (!scroller || !header) return;
    const update = () => {
      // Only touch the DOM when the value flips: a write re-invalidates the [data-scrolled]
      // rule, and almost every scroll event leaves it unchanged.
      const next = String(scroller.scrollTop > 0);
      if (header.dataset.scrolled !== next) header.dataset.scrolled = next;
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    return () => scroller.removeEventListener("scroll", update);
  }, []);

  // The scope picker is meaningless on settings and admin (they manage across portfolios),
  // so hide it there. Accounts keeps it: it is one of its entry points.
  const hideSelector = ["/settings", "/admin"].some(
    (p) => pathname === p || pathname.startsWith(p + "/"),
  );

  // Suspense required: PortfolioSwitcher reads useSearchParams (for the transient
  // drill-in override on /holdings) and this shell renders on every route.
  const switcher = hideSelector ? null : (
    <Suspense fallback={null}>
      <PortfolioSwitcher
        portfolios={portfolios}
        holders={holders}
        selectedId={selectedId}
        selectedHolderId={selectedHolderId}
      />
    </Suspense>
  );

  return (
    <FullScreenOverlayProvider>
      <NavProgressProvider>
        <BackTargetProvider scrollerRef={scrollContainerRef} headerRef={headerRef}>
          {/* Outside the assistant, so its host (rendered beside the page, not inside it) can open
            the "+" overlay's flows: the draft card's "Edit by hand". */}
          <ShellAddProvider>
            <AssistantProvider serverScope={serverScope}>
              <PageCommandsProvider>
                <LastVisitedTracker />
                {serverScope !== null && (
                  <Suspense fallback={null}>
                    <ScopeSync serverScope={serverScope} />
                  </Suspense>
                )}
                {/* Skip link: first focusable element; jumps past the top bar to <main>. */}
                <a
                  href="#main"
                  className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-card focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-foreground focus:shadow-card focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {tA("skipToContent")}
                </a>
                {/* `h-app-viewport` (globals.css), not `h-dvh`: `100dvh` can underreport in the
                  iOS standalone PWA, and this is the element that bounds the app's visible
                  content via `overflow-hidden`, so it is the one that needs the fix (#472). */}
                <div data-shell="viewport" className="flex h-app-viewport overflow-hidden">
                  {/* overscroll-contain: stop rubber-band/scroll-chaining to the page behind it,
                    which matters most in the installed PWA (no browser chrome to absorb it). */}
                  <div
                    ref={scrollContainerRef}
                    data-shell="scroll"
                    className="flex min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain"
                  >
                    {/* The top bar (DESIGN.md Navigation): one row that never wraps. From `tab:`
                      (760px): wordmark, destinations (overflow into "More" until `desk:`),
                      scope picker, search, assistant, add, theme. Below `tab:` the compact row
                      keeps wordmark, scope picker, search, assistant and theme; destinations
                      and add move to the bottom bar.

                      Opaque ground and sticky, so nothing scrolls under the status bar: its
                      top padding is the safe-area inset, and its 62px row matches
                      `--topbar-h`, which sticky table heads and the selection bar sit under.
                      No backdrop blur (a flat frame), so no `material-chrome` and no
                      `useRepaintOnResume` (#451 is a backdrop-filter bug). The layers that
                      do blur and use the hook are `SelectionBarShell` and the income
                      timeline's year headers.

                      w-full + will-change-transform: iOS Safari otherwise paints a sticky
                      element's background only part way across the scroll container (#472).
                      shrink-0: Safari can shrink a flex item below its min-height in a
                      scrolling flex column, dropping the safe-area padding (#472). */}
                    <header
                      ref={headerRef}
                      data-shell="chrome"
                      className="sticky top-0 z-30 w-full shrink-0 border-b border-transparent bg-background pt-[env(safe-area-inset-top)] transition-colors will-change-transform data-[scrolled=true]:border-border"
                    >
                      <div className="@container mx-auto flex h-[62px] w-full max-w-[1720px] items-center gap-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] tab:gap-3">
                        <BarLead />
                        <TopNav
                          isAdmin={isAdmin}
                          anomalyCount={anomalyCount}
                          className="hidden tab:flex"
                        />
                        {/* The one flexible item: the scope label truncates before anything
                          else gives way, so the row never wraps. */}
                        <div className="flex min-w-0 flex-1 justify-end">{switcher}</div>
                        <div className="flex shrink-0 items-center gap-1">
                          <GlobalSearch holderId={selectedHolderId} isAdmin={isAdmin} />
                          <AssistantButton />
                          {/* Global add-entry affordance: reachable from every screen, owns the
                            share-target / shortcut auto-open. Suspense is required because
                            AddTransactionMenu reads useSearchParams and this shell renders on
                            every route (avoids a CSR-bailout de-opt). */}
                          <Suspense fallback={null}>
                            <AddTransactionMenu
                              autoOpenFromParams
                              isAdmin={isAdmin}
                              hasPortfolios={portfolios.length > 0}
                            />
                          </Suspense>
                          <ThemeToggle />
                        </div>
                      </div>
                    </header>
                    {/* Content: a centred column capped at 1720px (DESIGN.md Layout). `@container`
                      lets page grids key density tiers off the real content width. Side
                      padding respects the landscape safe-area insets; the phone bottom padding
                      clears the fixed bottom bar (4rem plus its safe-area inset). */}
                    <PullToRefresh scrollContainerRef={scrollContainerRef}>
                      <main
                        id="main"
                        tabIndex={-1}
                        className="@container focus:outline-none mx-auto w-full max-w-[1720px] flex-1 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-4 pb-[calc(var(--nav-safe-bottom)+5.5rem)] sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] sm:pt-6 tab:pb-[max(1.5rem,env(safe-area-inset-bottom))]"
                      >
                        <InstallPrompt />
                        <RouteTransition scrollContainerRef={scrollContainerRef}>
                          {children}
                        </RouteTransition>
                      </main>
                    </PullToRefresh>
                  </div>

                  {/* The assistant's desktop dock mounts here, beside the page column. */}
                  <AssistantSlot />

                  <BottomNav anomalyCount={anomalyCount} />
                </div>
              </PageCommandsProvider>
            </AssistantProvider>
          </ShellAddProvider>
        </BackTargetProvider>
      </NavProgressProvider>
    </FullScreenOverlayProvider>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { Plus, Settings } from "lucide-react";
import { usePathname } from "@/i18n/navigation";
import { ScopeLink } from "@/components/scope-link";
import { cn } from "@/lib/utils";
import { MAIN_NAV, navActiveKey, type NavItem } from "@/components/nav-items";
import { LinkPendingSignal } from "@/components/nav-progress";
import { useAnyFullScreenOverlayOpen } from "@/components/full-screen-overlay";
import { useOpenShellAdd } from "@/components/shell-add";
import { preloadAddMenuBodies } from "@/components/add-transaction-menu/lazy-bodies";
import { AnomalyBadge } from "@/components/frame-nav";

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

// A cell sizes to its label (`flex-auto`), so a long Indonesian label takes the room a short
// one leaves; nothing truncates at 360px. Labels are `text-xs` (12px on a 16px line).
const CELL = cn(
  "flex min-h-14 min-w-0 flex-auto touch-manipulation flex-col items-center justify-center gap-0.5 rounded-strip px-0.5 text-xs whitespace-nowrap transition-[color,transform,opacity] duration-150 active:scale-95 active:opacity-70 motion-reduce:active:scale-100",
  FOCUS,
);

function Tab({ item, active, badge }: { item: NavItem; active: boolean; badge: number | null }) {
  const t = useTranslations("Nav");
  // A gear on the phone tab; the nav model's own icon stays for the desktop menus.
  const Icon = item.key === "settings" ? Settings : item.icon;
  return (
    <li className="flex min-w-0 flex-auto">
      <ScopeLink
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          CELL,
          "w-full",
          active ? "font-semibold text-foreground" : "font-medium text-muted-foreground",
        )}
      >
        <LinkPendingSignal id={`bottom-${item.key}`} />
        <span className="relative flex">
          <Icon className="size-6" strokeWidth={active ? 2 : 1.6} aria-hidden />
          {badge != null && (
            <AnomalyBadge count={badge} className="absolute -right-2 -top-1 ring-2 ring-card" />
          )}
        </span>
        {t(item.key)}
      </ScopeLink>
    </li>
  );
}

/**
 * Phone navigation (below `tab:`, 760px): a fixed bottom bar of icon-plus-label destinations
 * with the add button in the centre (DESIGN.md Navigation). The five destinations are all
 * tabs; Admin, sign-out and the version live on the Settings page, so Settings stays current
 * on the Admin pages too. Safe-area aware on every edge; hidden while a full-screen task
 * overlay is open, since you're mid-task and tabbing away isn't a case worth preserving nav
 * access for.
 */
export function BottomNav({ anomalyCount = 0 }: { anomalyCount?: number }) {
  const tA = useTranslations("A11y");
  const tm = useTranslations("Manage");
  const pageKey = navActiveKey(usePathname());
  const activeKey = pageKey === "admin" ? "settings" : pageKey;
  const overlayOpen = useAnyFullScreenOverlayOpen();
  const openAdd = useOpenShellAdd();
  const tab = (item: NavItem) => (
    <Tab
      key={item.key}
      item={item}
      active={item.key === activeKey}
      badge={item.key === "activity" && anomalyCount > 0 ? anomalyCount : null}
    />
  );
  // Two destinations left of the add button, three right of it.
  const half = 2;

  return (
    <nav
      aria-label={tA("primaryNav")}
      data-shell="chrome"
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))] tab:hidden",
        overlayOpen && "hidden",
      )}
    >
      <ul className="flex items-stretch">
        {MAIN_NAV.slice(0, half).map(tab)}
        <li className="flex flex-none">
          <button
            type="button"
            aria-label={tm("addTransaction")}
            aria-haspopup="menu"
            onClick={(e) => openAdd(e.currentTarget)}
            onTouchStart={preloadAddMenuBodies}
            className={cn(CELL, "w-14 flex-none text-foreground")}
          >
            <span className="flex size-11 items-center justify-center rounded-pill bg-primary text-primary-foreground">
              <Plus className="size-5" strokeWidth={2} aria-hidden />
            </span>
          </button>
        </li>
        {MAIN_NAV.slice(half).map(tab)}
      </ul>
    </nav>
  );
}

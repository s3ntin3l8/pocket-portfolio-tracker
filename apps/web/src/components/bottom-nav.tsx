"use client";

import { useTranslations } from "next-intl";
import { Ellipsis, Plus } from "lucide-react";
import { usePathname } from "@/i18n/navigation";
import { ScopeLink } from "@/components/scope-link";
import { cn } from "@/lib/utils";
import { PHONE_TABS, frameNavItems, navActiveKey, type NavItem } from "@/components/nav-items";
import { LinkPendingSignal } from "@/components/nav-progress";
import { useAnyFullScreenOverlayOpen } from "@/components/full-screen-overlay";
import { useOpenShellAdd } from "@/components/shell-add";
import { preloadAddMenuBodies } from "@/components/add-transaction-menu/lazy-bodies";
import { AccountMenuRows, AnomalyBadge, MenuDestination } from "@/components/frame-nav";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

// A cell sizes to its label (`flex-auto`), so a long Indonesian label takes the room a short
// one leaves; nothing truncates at 360px. Labels are `text-xs` (12px on a 16px line).
const CELL = cn(
  "flex min-h-14 min-w-0 flex-auto touch-manipulation flex-col items-center justify-center gap-0.5 rounded-strip px-0.5 text-xs whitespace-nowrap transition-[color,transform,opacity] duration-150 active:scale-95 active:opacity-70 motion-reduce:active:scale-100",
  FOCUS,
);

function Tab({
  item,
  active,
  badge,
  anomalyError,
}: {
  item: NavItem;
  active: boolean;
  badge: number | null;
  anomalyError: boolean;
}) {
  const t = useTranslations("Nav");
  const Icon = item.icon;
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
            <AnomalyBadge
              count={badge}
              error={anomalyError}
              className="absolute -right-2 -top-1 ring-2 ring-card"
            />
          )}
        </span>
        {t(item.key)}
      </ScopeLink>
    </li>
  );
}

/**
 * Phone navigation (below `tab:`, 760px): a fixed bottom bar of icon-plus-label destinations
 * with the add button in the centre (DESIGN.md Navigation). The first four destinations are
 * tabs; Settings (and Admin for an admin) sit under "More" with sign-out and the version.
 * Safe-area aware on every edge; hidden while a full-screen task overlay is open, since
 * you're mid-task and tabbing away isn't a case worth preserving nav access for.
 */
export function BottomNav({
  anomalyCount = 0,
  anomalyError = false,
  isAdmin = false,
}: {
  anomalyCount?: number;
  anomalyError?: boolean;
  isAdmin?: boolean;
}) {
  const t = useTranslations("Nav");
  const tA = useTranslations("A11y");
  const tm = useTranslations("Manage");
  const activeKey = navActiveKey(usePathname());
  const overlayOpen = useAnyFullScreenOverlayOpen();
  const openAdd = useOpenShellAdd();
  const items = frameNavItems(isAdmin);
  const tabs = items.slice(0, PHONE_TABS);
  const more = items.slice(PHONE_TABS);
  const moreActive = more.some((i) => i.key === activeKey);
  const tab = (item: NavItem) => (
    <Tab
      key={item.key}
      item={item}
      active={item.key === activeKey}
      badge={item.key === "activity" && anomalyCount > 0 ? anomalyCount : null}
      anomalyError={anomalyError}
    />
  );
  const half = Math.ceil(tabs.length / 2);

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
        {tabs.slice(0, half).map(tab)}
        <li className="flex flex-none">
          <button
            type="button"
            aria-label={tm("addTransaction")}
            onClick={openAdd}
            onTouchStart={preloadAddMenuBodies}
            className={cn(CELL, "w-14 flex-none text-foreground")}
          >
            <span className="flex size-11 items-center justify-center rounded-pill bg-primary text-primary-foreground">
              <Plus className="size-5" strokeWidth={2} aria-hidden />
            </span>
          </button>
        </li>
        {tabs.slice(half).map(tab)}
        {more.length > 0 && (
          <li className="flex min-w-0 flex-auto">
            <DropdownMenu>
              <DropdownMenuTrigger
                // Settings and Admin live only under More on phones: on their pages More is the
                // current entry in the bar.
                aria-current={moreActive ? "page" : undefined}
                className={cn(
                  CELL,
                  "w-full",
                  moreActive
                    ? "font-semibold text-foreground"
                    : "font-medium text-muted-foreground",
                )}
              >
                <Ellipsis className="size-6" strokeWidth={moreActive ? 2 : 1.6} aria-hidden />
                {t("more")}
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="end" className="min-w-[13rem]">
                {more.map((item) => (
                  <MenuDestination key={item.key} item={item} active={item.key === activeKey} />
                ))}
                <DropdownMenuSeparator />
                <AccountMenuRows />
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        )}
      </ul>
    </nav>
  );
}

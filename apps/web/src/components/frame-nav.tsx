"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Ellipsis, LogOut } from "lucide-react";
import { usePathname } from "@/i18n/navigation";
import { ScopeLink } from "@/components/scope-link";
import { LinkPendingSignal } from "@/components/nav-progress";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOutAndClearCaches } from "@/components/sign-out-button";
import { APP_VERSION, releaseUrl } from "@/lib/version";
import { barTier, frameNavItems, navActiveKey, type NavItem } from "@/components/nav-items";
import { cn } from "@/lib/utils";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** Menu rows keep the 44px control height (DESIGN.md: every control, desktop too). */
export const MENU_ROW = "min-h-hit px-3";

/** The Activity "needs review" count: red for an error-severity anomaly, otherwise gold. */
export function AnomalyBadge({
  count,
  error,
  className,
}: {
  count: number;
  error: boolean;
  className?: string;
}) {
  const tA = useTranslations("A11y");
  return (
    <span
      className={cn(
        "flex h-4 min-w-4 items-center justify-center rounded-pill px-1 text-micro font-bold",
        error
          ? "bg-destructive-fill text-destructive-foreground"
          : "bg-gold-fg text-warning-foreground",
        className,
      )}
    >
      <span aria-hidden>{count > 99 ? "99+" : count}</span>
      <span className="sr-only">{tA("needsReview", { count })}</span>
    </span>
  );
}

/** A destination as a menu row: a scope-keeping link, marked current on its own pages. */
export function MenuDestination({
  item,
  active,
  className,
}: {
  item: NavItem;
  active: boolean;
  className?: string;
}) {
  const t = useTranslations("Nav");
  const Icon = item.icon;
  return (
    <DropdownMenuItem asChild className={cn(MENU_ROW, active && "font-semibold", className)}>
      <ScopeLink href={item.href} aria-current={active ? "page" : undefined}>
        <Icon className="size-4 shrink-0" strokeWidth={active ? 2 : 1.8} aria-hidden />
        <span className="truncate">{t(item.key)}</span>
      </ScopeLink>
    </DropdownMenuItem>
  );
}

/**
 * The account rows every "More" menu ends with: sign out (clearing the per-user caches,
 * same as the Settings card) and the running version, linked to its release notes.
 */
export function AccountMenuRows() {
  const t = useTranslations("Nav");
  return (
    <>
      <DropdownMenuItem className={MENU_ROW} onSelect={() => void signOutAndClearCaches()}>
        <LogOut className="size-4 shrink-0" aria-hidden />
        {t("signOut")}
      </DropdownMenuItem>
      {APP_VERSION === "dev" ? (
        <DropdownMenuLabel className="px-3 text-micro">v{APP_VERSION}</DropdownMenuLabel>
      ) : (
        <DropdownMenuItem asChild className={cn(MENU_ROW, "text-muted-foreground")}>
          <a
            href={releaseUrl(APP_VERSION)}
            target="_blank"
            rel="noreferrer"
            aria-label={t("version", { version: APP_VERSION })}
          >
            v{APP_VERSION} ↗
          </a>
        </DropdownMenuItem>
      )}
    </>
  );
}

/**
 * The top bar's destinations (from `tab:`): one row that never wraps. Each destination past
 * the second leaves the bar below the width where it stops fitting (`barTier`, a container
 * query on the bar). "More" lists exactly the destinations the bar is hiding, read from the
 * rendered bar when it opens: its menu is portaled out of the bar, so the bar's container
 * queries cannot reach it. "More" also carries sign-out and the version, so it is present at
 * every width. Rendered inside
 * the `nav` landmark, in reading order, with `aria-current="page"` on the current one.
 */
export function TopNav({
  isAdmin = false,
  anomalyCount = 0,
  anomalyError = false,
  className,
}: {
  isAdmin?: boolean;
  anomalyCount?: number;
  anomalyError?: boolean;
  className?: string;
}) {
  const t = useTranslations("Nav");
  const tA = useTranslations("A11y");
  const activeKey = navActiveKey(usePathname());
  const items = frameNavItems(isAdmin);
  const activeIndex = items.findIndex((i) => i.key === activeKey);
  const listRef = useRef<HTMLUListElement>(null);
  // The destinations the bar is hiding right now. Read from the rendered bar, on mount and
  // whenever a tier flips (a hidden item changes the list's width), and again when More opens.
  const [overflow, setOverflow] = useState<readonly string[]>([]);
  const readOverflow = () => {
    const next = hiddenDestinations(listRef.current);
    setOverflow((prev) => (prev.join() === next.join() ? prev : next));
  };
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const read = () => {
      const next = hiddenDestinations(list);
      setOverflow((prev) => (prev.join() === next.join() ? prev : next));
    };
    // The bar's container queries settle before effects run; this is a read, not a render loop.
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(list);
    return () => observer.disconnect();
  }, [items.length]);
  const onMoreOpenChange = (open: boolean) => {
    if (open) readOverflow();
  };
  // The current destination folded into More: More is the current page's entry in the bar.
  const currentFolded = overflow.includes(activeKey);

  return (
    <nav aria-label={tA("primaryNav")} className={cn("min-w-0 shrink-0 items-center", className)}>
      <ul ref={listRef} className="flex items-center gap-0.5">
        {items.map((item, index) => {
          const active = index === activeIndex;
          const badge = item.key === "activity" && anomalyCount > 0 ? anomalyCount : null;
          return (
            <li key={item.key} data-nav-key={item.key} className={cn("flex", barTier(index).link)}>
              <ScopeLink
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-hit items-center gap-1.5 whitespace-nowrap rounded-pill px-2.5 text-body-sm uppercase tracking-label transition-colors @min-[90.75rem]:px-3.5",
                  FOCUS,
                  active
                    ? "bg-accent font-semibold text-foreground"
                    : "font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                <LinkPendingSignal id={`top-${item.key}`} />
                {t(item.key)}
                {badge != null && <AnomalyBadge count={badge} error={anomalyError} />}
              </ScopeLink>
            </li>
          );
        })}
        <li className="flex">
          <DropdownMenu onOpenChange={onMoreOpenChange}>
            <DropdownMenuTrigger
              aria-label={t("more")}
              aria-current={currentFolded ? "page" : undefined}
              className={cn(
                "flex size-hit items-center justify-center rounded-pill text-muted-foreground transition-colors hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground",
                FOCUS,
                activeIndex >= 0 && barTier(activeIndex).trigger,
              )}
            >
              <Ellipsis className="size-5" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[13rem]">
              {items
                .filter((item) => overflow.includes(item.key))
                .map((item) => (
                  <MenuDestination key={item.key} item={item} active={item.key === activeKey} />
                ))}
              {overflow.length > 0 && <DropdownMenuSeparator />}
              <AccountMenuRows />
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
      </ul>
    </nav>
  );
}

/** Keys of the destinations the bar is currently not showing (hidden by its width tier). */
export function hiddenDestinations(list: HTMLElement | null): string[] {
  if (!list) return [];
  return [...list.querySelectorAll<HTMLElement>("li[data-nav-key]")]
    .filter((li) => getComputedStyle(li).display === "none")
    .map((li) => li.dataset.navKey!);
}

import {
  Layers,
  List,
  FileText,
  LineChart,
  User,
  ShieldCheck,
  Coins,
  Receipt,
  ArrowLeftRight,
  PiggyBank,
  Briefcase,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

/**
 * The Pocket 5-tab information architecture. These five destinations are the whole app:
 * leaf screens (income, tax, savings, trades, instruments, portfolios, admin) live under
 * one of them and highlight that tab (see {@link navActiveKey}).
 *
 *  - Holdings  (/holdings)      — net worth, allocation, positions (merges the old dashboard)
 *  - Activity  (/transactions)  — the transaction ledger + imports
 *  - Reports   (/reports)       — Income · Realized P&L · Savings · Tax hub
 *  - Insights  (/insights)      — XIRR, rebalancing, concentration
 *  - Settings  (/settings)      — account, portfolios, holders, admin
 */
export type NavItem = { href: string; icon: LucideIcon; key: string };

export const MAIN_NAV: readonly NavItem[] = [
  { href: "/holdings", icon: Layers, key: "holdings" },
  { href: "/transactions", icon: List, key: "activity" },
  { href: "/reports", icon: FileText, key: "reports" },
  { href: "/insights", icon: LineChart, key: "insights" },
  { href: "/settings", icon: User, key: "settings" },
] as const;

export const ADMIN_NAV: NavItem = {
  href: "/admin",
  icon: ShieldCheck,
  key: "admin",
};

/**
 * Every page the command bar can jump to: the five tabs plus the leaf screens that live
 * under them. `labelKey` is a `Nav.*` message key; `chord` is the second key of the
 * `g <key>` go-to shortcut (see `lib/shortcuts.ts`).
 */
export type CommandPage = {
  href: string;
  icon: LucideIcon;
  labelKey: string;
  chord?: string;
  adminOnly?: boolean;
};

export const COMMAND_PAGES: readonly CommandPage[] = [
  { href: "/holdings", icon: Layers, labelKey: "holdings", chord: "h" },
  { href: "/transactions", icon: List, labelKey: "activity", chord: "a" },
  { href: "/reports", icon: FileText, labelKey: "reports", chord: "r" },
  { href: "/insights", icon: LineChart, labelKey: "insights", chord: "i" },
  { href: "/income", icon: Coins, labelKey: "income" },
  { href: "/tax", icon: Receipt, labelKey: "tax" },
  // The palette label is the page's own name — one concept, one name (the /trades page
  // is titled "Realized P&L", so `Nav.trades` carries that name too).
  { href: "/trades", icon: ArrowLeftRight, labelKey: "trades" },
  { href: "/savings", icon: PiggyBank, labelKey: "savings" },
  { href: "/accounts", icon: Briefcase, labelKey: "accounts" },
  { href: "/settings", icon: User, labelKey: "settings", chord: "s" },
  { href: "/admin", icon: ShieldCheck, labelKey: "admin", adminOnly: true },
];

/**
 * Resolve which of the five tabs owns a given pathname (locale prefix already stripped by
 * next-intl's usePathname). Leaf routes map back onto their parent tab so the nav stays
 * highlighted while you drill in — mirrors the design's `navParent` map.
 */
export function navActiveKey(pathname: string): string {
  const p = pathname;
  const under = (base: string) => p === base || p.startsWith(base + "/");

  if (under("/holdings") || under("/dashboard") || under("/instruments")) return "holdings";
  if (under("/transactions")) return "activity";
  if (
    under("/reports") ||
    under("/income") ||
    under("/tax") ||
    under("/savings") ||
    under("/trades")
  )
    return "reports";
  if (under("/insights")) return "insights";
  if (under("/admin")) return "admin";
  if (under("/settings") || under("/portfolios")) return "settings";
  // Accounts is no top-nav destination: nothing is marked there.
  if (under("/accounts")) return "accounts";
  return "holdings";
}

/** The destinations the frame shows: the five tabs, plus Admin for an admin. */
export function frameNavItems(isAdmin: boolean): readonly NavItem[] {
  return isAdmin ? [...MAIN_NAV, ADMIN_NAV] : MAIN_NAV;
}

/*
 * Top bar overflow (DESIGN.md Layout). The bar never wraps: from `tab:` the first two
 * destinations are always in the bar, and each later one moves into the "More" menu below
 * the width where it stops fitting. The widths are container queries on the bar's own row
 * (`@container` in `AppShell`), not viewport breakpoints, because the docked assistant takes
 * width from the page column: a 1440px window with the dock open has a ~1000px bar. The row's
 * content box is the viewport minus 3rem of padding, so without the dock these tiers fall at
 * viewport widths of 860, 980, 1100 and 1200px; from 1200px every destination is in the bar.
 * They are CSS, not a runtime measurement, so the server render is final (no reflow on
 * hydration, no flicker in the visual check); sized for the longest labels (Indonesian,
 * admin, the 99+ Activity badge, the assistant on) and checked by `e2e/frame.spec.ts`. The
 * class strings are written out in full so Tailwind sees them.
 */
const BAR_TIERS: readonly { link: string; trigger: string }[] = [
  { link: "", trigger: "" },
  { link: "", trigger: "" },
  {
    link: "@max-[50.75rem]:hidden",
    trigger: "@max-[50.75rem]:bg-accent @max-[50.75rem]:text-foreground",
  },
  {
    link: "@max-[58.25rem]:hidden",
    trigger: "@max-[58.25rem]:bg-accent @max-[58.25rem]:text-foreground",
  },
  {
    link: "@max-[65.75rem]:hidden",
    trigger: "@max-[65.75rem]:bg-accent @max-[65.75rem]:text-foreground",
  },
  {
    link: "@max-[72rem]:hidden",
    trigger: "@max-[72rem]:bg-accent @max-[72rem]:text-foreground",
  },
];

/**
 * Container-query classes for the destination at `index` in the top bar: `link` hides it from
 * the bar where it no longer fits, and `trigger` marks "More" as current there when this
 * destination is the current page. ("More" lists the hidden ones by reading the bar.)
 */
export function barTier(index: number): { link: string; trigger: string } {
  return BAR_TIERS[Math.min(index, BAR_TIERS.length - 1)];
}

/** How many destinations the phone bottom bar shows; the rest are under its "More". */
export const PHONE_TABS = 4;

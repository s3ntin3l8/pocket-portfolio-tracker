"use client";

import type { LucideIcon } from "lucide-react";
import { Upload, PenLine, Repeat, Briefcase, UserPlus } from "lucide-react";
import { cn } from "@/lib/utils";

/** The rail's destinations — a subset of `add-transaction-menu.tsx`'s own `Step` (it
 *  excludes "choose", the mobile-only chooser screen the rail has no equivalent of). */
export type DesktopStep = "import" | "manual" | "events" | "portfolio" | "holder";

interface NavItem {
  key: DesktopStep;
  label: string;
  icon: LucideIcon;
}

/**
 * The modal's 212px left destination rail, `max-md:hidden` — replaces the mobile
 * chooser screen and back button at `md:`+ (see `add-transaction-menu.tsx`). Order:
 * Import, Add transaction, a separator, then Instrument event, Create portfolio,
 * Account holder — matching the "Add Transaction v2" design 1:1.
 */
export function NavRail({
  active,
  onSelect,
  labels,
  className,
}: {
  /** The mobile-only "choose" step has no rail equivalent — pass it through as-is (no
   *  item matches, so nothing highlights) rather than forcing callers to remap it; the
   *  rail is `max-md:hidden` whenever "choose" is even reachable, so it's never visible
   *  in that state anyway. */
  active: DesktopStep | "choose";
  onSelect: (step: DesktopStep) => void;
  labels: {
    heading: string;
    import: string;
    manual: string;
    events: string;
    portfolio: string;
    holder: string;
  };
  /** #669: lets the merged single-tree overlay hide this at `max-md:` instead of the
   *  rail only ever mounting inside a desktop-only tree, as it does today. */
  className?: string;
}) {
  const top: NavItem[] = [
    { key: "import", label: labels.import, icon: Upload },
    { key: "manual", label: labels.manual, icon: PenLine },
  ];
  const bottom: NavItem[] = [
    { key: "events", label: labels.events, icon: Repeat },
    { key: "portfolio", label: labels.portfolio, icon: Briefcase },
    { key: "holder", label: labels.holder, icon: UserPlus },
  ];

  return (
    <aside
      className={cn(
        "flex w-[212px] shrink-0 flex-col gap-1 overflow-y-auto bg-card p-3",
        className,
      )}
    >
      <div className="px-3 pb-3 pt-2.5 text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
        {labels.heading}
      </div>
      {top.map((item) => (
        <NavButton key={item.key} item={item} active={active === item.key} onSelect={onSelect} />
      ))}
      <hr className="mx-3 my-2 border-line" />
      {bottom.map((item) => (
        <NavButton key={item.key} item={item} active={active === item.key} onSelect={onSelect} />
      ))}
    </aside>
  );
}

function NavButton({
  item,
  active,
  onSelect,
}: {
  item: NavItem;
  active: boolean;
  onSelect: (step: DesktopStep) => void;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={() => onSelect(item.key)}
      aria-current={active ? "step" : undefined}
      className={cn(
        "flex min-h-hit w-full cursor-pointer items-center gap-3 rounded-strip px-3 text-left text-body-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        active
          ? "bg-card-2 font-semibold text-foreground"
          : "font-medium text-muted-foreground hover:bg-card-2/60 hover:text-foreground",
      )}
    >
      <Icon aria-hidden className="size-[18px] shrink-0" strokeWidth={1.8} />
      {item.label}
    </button>
  );
}

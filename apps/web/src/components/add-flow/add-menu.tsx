"use client";

import type { KeyboardEvent, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export type AddMenuItem = {
  id: string;
  icon: LucideIcon;
  label: string;
  hint?: string;
  /** A letter that chooses this row while the menu is open (shown as a key cap from `tab:`). */
  shortcut?: string;
  /** The smaller, muted rows under the hairline (Instrument event, New depot or person). */
  quiet?: boolean;
  /** A trailing icon (the "goes elsewhere" mark on a link row). */
  trailing?: LucideIcon;
  /** A link row (navigates; `onSelect` may `preventDefault()` to stay on the page);
   *  otherwise a button row that calls `onSelect`. */
  href?: string;
  onSelect?: (event: React.MouseEvent) => void;
};

const ROW =
  "flex w-full min-w-0 items-center gap-3 rounded-strip px-3 text-left text-foreground outline-none transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

function items(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

/**
 * The "+" menu's rows (STRUCTURE-add §A): a `role="menu"` list, arrow keys and Home/End move,
 * a row's letter (I, A, D in every language) chooses it, Space or Enter activates. Escape is
 * the host's (Popover or Dialog), which also returns focus to "+". Shared by the anchored
 * desktop menu and the phone sheet, so both behave the same.
 */
export function AddMenuList({
  label,
  items: rows,
  intro,
  className,
}: {
  label: string;
  items: AddMenuItem[];
  /** A line above the rows that is not a choice (the no-depot state). */
  intro?: ReactNode;
  className?: string;
}) {
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const menu = e.currentTarget;
    const list = items(menu);
    const at = list.indexOf(document.activeElement as HTMLElement);
    const move = (i: number) => {
      e.preventDefault();
      list[(i + list.length) % list.length]?.focus();
    };
    if (e.key === "ArrowDown") return move(at + 1);
    if (e.key === "ArrowUp") return move(at < 0 ? list.length - 1 : at - 1);
    if (e.key === "Home") return move(0);
    if (e.key === "End") return move(list.length - 1);
    if (e.key === " " && at >= 0) {
      e.preventDefault();
      list[at]!.click();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
    const hit = menu.querySelector<HTMLElement>(
      `[role="menuitem"][data-shortcut="${e.key.toLowerCase()}"]`,
    );
    if (hit) {
      e.preventDefault();
      hit.click();
    }
  }

  const main = rows.filter((r) => !r.quiet);
  const quiet = rows.filter((r) => r.quiet);

  const row = (r: AddMenuItem, first: boolean) => {
    const Icon = r.icon;
    const Trailing = r.trailing;
    const body = (
      <>
        <Icon className="size-[1.15rem] shrink-0" strokeWidth={1.6} aria-hidden />
        <span className="grid min-w-0 flex-1">
          <span className={cn("truncate text-body", r.quiet ? "font-normal" : "font-medium")}>
            {r.label}
          </span>
          {r.hint && <span className="truncate text-body-sm text-muted-foreground">{r.hint}</span>}
        </span>
        {r.shortcut && (
          <kbd
            aria-hidden
            className="hidden min-w-6 rounded-tile bg-muted px-1.5 text-center font-sans text-body-sm text-muted-foreground tab:inline-block"
          >
            {r.shortcut}
          </kbd>
        )}
        {Trailing && (
          <Trailing
            className="size-4 shrink-0 text-muted-foreground"
            strokeWidth={1.6}
            aria-hidden
          />
        )}
      </>
    );
    const cls = cn(ROW, r.quiet ? "min-h-hit py-1" : "min-h-[3.75rem] py-1.5 tab:min-h-[3.4rem]");
    const common = {
      role: "menuitem",
      tabIndex: first ? 0 : -1,
      "data-shortcut": r.shortcut?.toLowerCase(),
      className: cls,
    } as const;
    return r.href ? (
      <Link key={r.id} href={r.href} onClick={r.onSelect} {...common}>
        {body}
      </Link>
    ) : (
      <button key={r.id} type="button" onClick={r.onSelect} {...common}>
        {body}
      </button>
    );
  };

  return (
    <div
      role="menu"
      aria-label={label}
      aria-orientation="vertical"
      onKeyDown={onKeyDown}
      className={cn("grid", className)}
    >
      {intro}
      {main.map((r, i) => row(r, i === 0))}
      {main.length > 0 && quiet.length > 0 && (
        <div role="separator" className="mx-2.5 my-1 border-t border-border" />
      )}
      {quiet.map((r, i) => row(r, main.length === 0 && i === 0))}
    </div>
  );
}

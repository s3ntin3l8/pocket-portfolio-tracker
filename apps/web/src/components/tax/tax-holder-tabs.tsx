"use client";

import { createContext, useContext, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { SEGMENTED, SEGMENT_ITEM } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

/**
 * One account holder's sections at a time (the agreed sketch): a switch in the page header
 * picks the holder, the panes below show that holder's boxes. On Tax it is local state; with
 * `param` (the tax-return figures, `?holder=`) the URL holds the holder's id, never a name, so
 * a link from Tax opens that person's figures. Every pane stays mounted and is only hidden, so a
 * half-typed loss carry-forward or an expanded disposal survives a switch. With one holder there
 * is no switch.
 */

interface HolderOption {
  id: string;
  name: string;
}

const Ctx = createContext<{ active: string | null; setActive: (id: string) => void }>({
  active: null,
  setActive: () => {},
});

export function TaxHolderTabs({
  holders,
  param,
  children,
}: {
  holders: readonly HolderOption[];
  /** Keep the choice in this search param (an id) instead of local state. */
  param?: string;
  children: React.ReactNode;
}) {
  const searchParams = useSearchParams();
  const [local, setLocal] = useState<string | null>(holders[0]?.id ?? null);
  const chosen = param ? (searchParams?.get(param) ?? null) : local;
  // A scope change re-renders the page with another holder list but keeps this state (a
  // search-param navigation): a choice that is no longer in the list falls back to the first.
  const active = holders.some((h) => h.id === chosen) ? chosen : (holders[0]?.id ?? null);
  const setActive = (id: string) => {
    if (!param) return setLocal(id);
    // View state: a shallow write with no history entry. `null` state, not Next's own, so
    // `useSearchParams` follows the write (#1447).
    const url = new URL(window.location.href);
    url.searchParams.set(param, id);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };
  return <Ctx.Provider value={{ active, setActive }}>{children}</Ctx.Provider>;
}

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const OUTLINE = "shadow-[inset_0_0_0_1px_var(--line-strong)]";

/**
 * The holder switch: a segmented switch from 760px, a native picker below it (DESIGN.md
 * "Switches and pickers"). One tree; CSS picks the form.
 */
export function TaxHolderSwitch({
  holders,
  label,
  className,
}: {
  holders: readonly HolderOption[];
  label: string;
  className?: string;
}) {
  const { active, setActive } = useContext(Ctx);
  if (holders.length < 2) return null;
  return (
    <>
      <div
        role="group"
        aria-label={label}
        className={cn(SEGMENTED, "hidden max-w-full tab:inline-flex", className)}
      >
        {holders.map((h) => (
          <button
            key={h.id}
            type="button"
            aria-pressed={active === h.id}
            data-state={active === h.id ? "on" : "off"}
            onClick={() => setActive(h.id)}
            className={cn(SEGMENT_ITEM, "min-w-0 truncate")}
          >
            {h.name}
          </button>
        ))}
      </div>
      <span className={cn("relative flex min-w-0 flex-1 tab:hidden", className)}>
        <select
          aria-label={label}
          value={active ?? ""}
          onChange={(e) => setActive(e.target.value)}
          className={cn(
            "h-hit w-full min-w-0 cursor-pointer appearance-none truncate rounded-pill bg-card pl-4 pr-9 text-body-sm font-medium text-foreground",
            OUTLINE,
            FOCUS,
          )}
        >
          {holders.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
      </span>
    </>
  );
}

/**
 * One holder's boxes: `className` lays them out (the bento grid). Hidden, but still mounted,
 * while another holder is selected.
 */
export function TaxHolderPane({
  holderId,
  className,
  children,
}: {
  holderId: string;
  className?: string;
  children: React.ReactNode;
}) {
  const { active } = useContext(Ctx);
  const shown = active === null || active === holderId;
  return (
    <div data-holder-pane={holderId} hidden={!shown} className={className}>
      {children}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/**
 * The nearest container axe's region rule accepts as a landmark or exempt surface. Portaling the
 * menu inside it keeps the open menu inside a landmark while its fixed positioning stays anchored
 * to the viewport.
 */
const LANDMARK_SELECTOR = "main, [role='main'], dialog, [role='dialog'], [role='alertdialog']";

/**
 * A page-level picker (DESIGN.md "Switches and pickers"): a 44px pill showing the selected label
 * and a chevron, opening the app's own menu (`DropdownMenu`) with one radio item per option. It
 * stands in for the segmented switches below 760px, where a native select would open the
 * phone's system menu, which the page can neither style nor time.
 *
 * Native selects stay native inside forms (`add-transaction-form/*`, `admin/ai-section.tsx`,
 * `import-review/map-dialog.tsx`, `ui/select.tsx`): their option lists are long and they carry
 * form semantics, so the system picker is the better control there. Page-level native selects
 * also remain outside this primitive: the Insights composition view picker, the Reports
 * Documents ledger Year/Depot filters and the Accounts dialogs.
 *
 * The trigger is a button named by `label` plus the current value ("Year: 2025"); Radix gives
 * arrow keys, Home/End, type-ahead, Enter and Escape, and returns focus to the trigger on close.
 * The menu is at least as wide as the trigger, at most the viewport minus 16px, and scrolls
 * inside itself beyond 60% of the viewport height. `className` lays out the trigger.
 *
 * The menu is non-modal: a modal Radix menu marks the rest of the page `aria-hidden` while it
 * is open, which hides the page's main landmark and heading from assistive technology. Instead
 * the menu is portaled inside the nearest landmark so it stays page content within `main`.
 */
export function Picker<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  /** The accessible name. The visible text is the selected option. */
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string }[];
  className?: string;
}) {
  const selected = options.find((o) => o.value === value);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | undefined>(undefined);
  const cancelClickGuardRef = useRef<(() => void) | null>(null);

  /**
   * With `modal={false}` Radix no longer swallows the first pointer event outside the menu, so a
   * tap meant to dismiss it would also click the row or button underneath. Swallow the click
   * that follows the dismiss pointerdown; the next pointerdown, pointercancel or a short timeout
   * clears the guard if that press never produces a click.
   */
  const swallowNextClick = useCallback(() => {
    cancelClickGuardRef.current?.();
    const onClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    const onPointerDown = () => cancel();
    const onPointerCancel = () => cancel();
    const timer = window.setTimeout(cancel, 1000);
    function cancel() {
      window.clearTimeout(timer);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointercancel", onPointerCancel, true);
      cancelClickGuardRef.current = null;
    }
    cancelClickGuardRef.current = cancel;
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointercancel", onPointerCancel, true);
  }, []);

  useEffect(() => {
    return () => cancelClickGuardRef.current?.();
  }, []);

  function handleOpenChange(next: boolean) {
    openRef.current = next;
    if (next) {
      cancelClickGuardRef.current?.();
      setPortalContainer(triggerRef.current?.closest<HTMLElement>(LANDMARK_SELECTOR) ?? undefined);
    }
    setOpen(next);
  }

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger
        ref={triggerRef}
        aria-label={`${label}: ${selected?.label ?? value}`}
        className={cn(
          "flex h-hit min-w-0 w-full cursor-pointer items-center justify-between gap-2 rounded-pill bg-card pl-4 pr-3.5 text-left text-body-sm font-medium text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          className,
        )}
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        container={portalContainer}
        align="start"
        className="min-w-(--radix-dropdown-menu-trigger-width) max-w-[calc(100vw-16px)] max-h-[60vh] overflow-y-auto"
        onPointerDownOutside={(event) => {
          if (event.target instanceof Node && triggerRef.current?.contains(event.target)) return;
          swallowNextClick();
        }}
        onCloseAutoFocus={(event) => {
          // The closed menu restores focus to the trigger in a setTimeout. If the menu was
          // reopened before that fires, the focus jump would count as an outside focus and
          // dismiss the new menu, so skip it; when still closed Radix handles the return.
          if (openRef.current) event.preventDefault();
        }}
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(v) => {
            // A native select never fires change for the option already chosen; Radix does.
            if (v !== value) onChange(v as T);
          }}
        >
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value}>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

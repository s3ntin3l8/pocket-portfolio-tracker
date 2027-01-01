"use client";

import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { Collapsible } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import {
  CORE_TYPES,
  FALLBACK_VISIBLE,
  FIT_DROP_ORDER,
  TYPE_GROUPS,
  type TxType,
  type TypeGroupKey,
} from "./constants";

const PILL =
  "inline-flex min-h-hit min-w-hit shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-pill px-3.5 text-body-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-tab:px-3";
const PILL_ON = "bg-pill text-pill-foreground";
const PILL_OFF = "shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-accent";
/** The gap between pills, in px (`gap-1.5`). */
const GAP = 6;

/**
 * Which core pills show, given each pill's measured width, the "More" pill's width and the
 * row's width: hide in `FIT_DROP_ORDER` while the row overflows, never the selected type.
 * Exported for the unit test; the component feeds it measured layout.
 */
export function fitCoreTypes(
  widths: Record<string, number>,
  moreWidth: number,
  available: number,
  selected: string,
): Set<string> {
  const shown = new Set<string>(CORE_TYPES);
  const width = () =>
    [...shown].reduce((sum, ty) => sum + (widths[ty] ?? 0), 0) + moreWidth + GAP * shown.size;
  for (const ty of FIT_DROP_ORDER) {
    if (width() <= available + 0.5) break;
    if (ty !== selected) shown.delete(ty);
  }
  return shown;
}

/**
 * The type control (STRUCTURE-add §B1): one row at every width, the most frequent types that
 * fit and "More". More opens a grouped tray inside the form (not a popover, which the
 * scrolling body would clip) with everything the row does not show; a type chosen there
 * replaces the word "More" and is the selected pill.
 *
 * Fitting needs layout: the first render (and jsdom) shows Buy, Sell, Savings plan; a hidden
 * copy of the full row is measured before paint and on every resize, so the visible row does
 * not jump and the selected type is never hidden.
 */
export function TypeRow({
  type,
  onSelect,
  loanRepaymentAvailable,
  onRecordEvent,
}: {
  type: string;
  onSelect: (type: TxType) => void;
  /** "Loan repayment" is in the tray only when the depot has an open loan. */
  loanRepaymentAvailable: boolean;
  /** The tray's "Record an instrument event" (the overlay's Event flow). Absent: no link. */
  onRecordEvent?: () => void;
}) {
  const t = useTranslations("ByHand");
  const ttx = useTranslations("TxType");
  // The tray tells a cash bonus apart from bonus shares (an instrument event).
  const tt = (ty: string) => (ty === "bonus_cash" ? t("bonusCash") : ttx(ty));
  const trayId = useId();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<Set<string>>(() => {
    const first = new Set<string>(CORE_TYPES.slice(0, FALLBACK_VISIBLE));
    if ((CORE_TYPES as readonly string[]).includes(type)) first.add(type);
    return first;
  });

  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);

  // A type that is not a core pill sits in the last pill instead of the word "More".
  const inTray = !shown.has(type);
  const moreLabel = inTray ? tt(type) : t("more");

  const fit = useCallback(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure || row.clientWidth === 0) return;
    const widths: Record<string, number> = {};
    for (const el of measure.querySelectorAll<HTMLElement>("[data-ty]"))
      widths[el.dataset.ty!] = el.getBoundingClientRect().width;
    const more = measure.querySelector<HTMLElement>("[data-more]");
    const next = fitCoreTypes(
      widths,
      more?.getBoundingClientRect().width ?? 0,
      row.clientWidth,
      type,
    );
    setShown((prev) =>
      prev.size === next.size && [...next].every((ty) => prev.has(ty)) ? prev : next,
    );
  }, [type]);

  useLayoutEffect(() => {
    fit();
    const row = rowRef.current;
    if (!row || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => fit());
    observer.observe(row);
    let live = true;
    void document.fonts?.ready.then(() => live && fit());
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [fit, moreLabel]);

  const groups = TYPE_GROUPS.map((g) => ({
    key: g.key,
    types: g.types.filter(
      (ty) => !shown.has(ty) && (ty !== "loan_repayment" || loanRepaymentAvailable),
    ),
  })).filter((g) => g.types.length > 0);

  const groupLabel: Record<TypeGroupKey, string> = {
    trades: t("group.trades"),
    income: t("group.income"),
    cash: t("group.cash"),
    transfers: t("group.transfers"),
    loans: t("group.loans"),
    other: t("group.other"),
  };

  function choose(ty: TxType) {
    onSelect(ty);
    setOpen(false);
  }

  return (
    // minmax(0, 1fr): the row may be narrower than its pills (it is measured, then fitted).
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
      <div className="relative min-w-0">
        <div
          ref={rowRef}
          role="group"
          aria-label={t("typeLabel")}
          className="flex min-w-0 flex-nowrap gap-1.5 overflow-hidden"
        >
          {CORE_TYPES.filter((ty) => shown.has(ty)).map((ty) => (
            <button
              key={ty}
              type="button"
              aria-pressed={ty === type}
              onClick={() => choose(ty)}
              className={cn(PILL, ty === type ? PILL_ON : PILL_OFF)}
            >
              {tt(ty)}
            </button>
          ))}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={trayId}
            aria-pressed={inTray ? true : undefined}
            onClick={() => setOpen((o) => !o)}
            className={cn(
              PILL,
              inTray ? PILL_ON : PILL_OFF,
              open && !inTray && "shadow-[inset_0_0_0_1.5px_var(--foreground)]",
            )}
          >
            {moreLabel}
            <ChevronDown
              aria-hidden
              className={cn("size-4 transition-transform", open && "rotate-180")}
            />
          </button>
        </div>
        {/* The full row, laid out but invisible, for measuring. */}
        <div
          ref={measureRef}
          aria-hidden
          inert
          className="pointer-events-none invisible absolute left-0 top-0 flex gap-1.5"
        >
          {CORE_TYPES.map((ty) => (
            <span key={ty} data-ty={ty} className={PILL}>
              {tt(ty)}
            </span>
          ))}
          <span data-more className={PILL}>
            {moreLabel}
            <ChevronDown className="size-4" />
          </span>
        </div>
      </div>

      <Collapsible open={open} id={trayId}>
        <div className="pt-2">
          <div className="grid gap-3 rounded-strip bg-muted px-3 pb-2 pt-3 shadow-[inset_0_0_0_1px_var(--line)]">
            {groups.map((g) => (
              <div key={g.key} role="group" aria-label={groupLabel[g.key]}>
                <span className="text-xs font-semibold uppercase tracking-label text-muted-foreground">
                  {groupLabel[g.key]}
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {g.types.map((ty) => (
                    <button
                      key={ty}
                      type="button"
                      aria-pressed={ty === type}
                      onClick={() => choose(ty)}
                      className={cn(PILL, ty === type ? PILL_ON : PILL_OFF)}
                    >
                      {tt(ty)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {onRecordEvent && (
              <button
                type="button"
                onClick={onRecordEvent}
                className="grid min-h-hit border-t border-line pb-1 pt-2 text-left text-body-sm"
              >
                <span>{t("eventLinkQuestion")}</span>
                <span className="text-xs leading-5 text-muted-foreground">{t("eventLink")}</span>
              </button>
            )}
          </div>
        </div>
      </Collapsible>
    </div>
  );
}

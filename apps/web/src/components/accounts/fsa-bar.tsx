"use client";

import { TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { shareOpacity } from "@/components/holdings/bento-box";
import type { FsaAllocation } from "@/lib/accounts/model";
import { cn, formatMoneyWhole } from "@/lib/utils";

/** The allowance line: "€1,100 of €1,000 cap allocated · €100 over the cap" (or "· €0 left"). */
export function useFsaLine() {
  const t = useTranslations("Accounts");
  const locale = useLocale();
  return (a: FsaAllocation) => {
    const eur = (v: string) => formatMoneyWhole(Number(v), "EUR", locale);
    return a.overAllocated
      ? t("fsaLineOver", { allocated: eur(a.allocated), cap: eur(a.cap), over: eur(a.over) })
      : t("fsaLine", { allocated: eur(a.allocated), cap: eur(a.cap), left: eur(a.left) });
  };
}

/**
 * The cap bar: one ink segment per depot's allocation (falling opacity, in depot order) on a
 * track as long as the cap. Over the cap, the track grows to the allocation, a tick marks where
 * the cap ends and the part beyond it is hatched. Decorative: `FsaLine` beside it says it.
 */
export function FsaBar({
  allocation,
  className,
}: {
  allocation: FsaAllocation;
  className?: string;
}) {
  const cap = Number(allocation.cap);
  const allocated = Number(allocation.allocated);
  const scale = Math.max(cap, allocated, 1);
  const segments = allocation.depots.filter((d) => Number(d.allocated) > 0);
  return (
    <div
      aria-hidden
      data-testid="fsa-bar"
      className={cn("relative flex h-2 gap-0.5 overflow-hidden rounded-pill bg-muted", className)}
    >
      {segments.map((d, i) => (
        <i
          key={d.portfolioId}
          className="block min-w-0.5 bg-foreground"
          style={{ width: `${(Number(d.allocated) / scale) * 100}%`, opacity: shareOpacity(i) }}
        />
      ))}
      {allocation.overAllocated && (
        <>
          <i
            aria-hidden
            className="absolute inset-y-0 right-0 block bg-[repeating-linear-gradient(135deg,var(--background)_0_2px,transparent_2px_5px)]"
            style={{ left: `${(cap / scale) * 100}%` }}
          />
          <i
            aria-hidden
            className="absolute inset-y-0 block w-0.5 bg-foreground"
            style={{ left: `calc(${(cap / scale) * 100}% - 1px)` }}
          />
        </>
      )}
    </div>
  );
}

/** The line under (or beside) the bar, with the alert icon when over the cap. */
export function FsaLine({
  allocation,
  className,
}: {
  allocation: FsaAllocation;
  className?: string;
}) {
  const line = useFsaLine()(allocation);
  return (
    <p
      className={cn(
        "flex min-w-0 items-start gap-1.5 text-body-sm",
        allocation.overAllocated ? "font-medium text-foreground" : "text-muted-foreground",
        className,
      )}
    >
      {allocation.overAllocated && (
        <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      )}
      <span className="min-w-0">{line}</span>
    </p>
  );
}

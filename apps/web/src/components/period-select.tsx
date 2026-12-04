"use client";

import { ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { usePathname, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/**
 * The URL for switching a period param: `next === defaultValue` drops the param (the
 * default period is an absent param, keeping the default URL clean). Shared with the
 * command bar's per-page year commands so both write identical URLs.
 */
export function buildPeriodHref(
  pathname: string,
  currentQuery: string,
  param: string,
  next: string,
  defaultValue: string,
): string {
  const params = new URLSearchParams(currentQuery);
  if (next === defaultValue) params.delete(param);
  else params.set(param, next);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/**
 * Period (year) selector backed by a URL search param (`?year=` by default) — the URL is
 * the state, so a period is shareable, survives reload and PWA restore. The server page
 * reads the param, so a change is a `router.replace` (no history entry, no scroll jump)
 * that re-renders the page for the new period. `defaultValue` (e.g. the current year) is
 * represented by an absent param, keeping the default URL clean.
 */
export function PeriodSelect({
  value,
  options,
  defaultValue,
  label,
  param = "year",
  className,
}: {
  /** The period the server rendered. */
  value: string;
  options: readonly string[];
  defaultValue: string;
  label: string;
  param?: string;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function onChange(next: string) {
    router.replace(
      buildPeriodHref(pathname, searchParams?.toString() ?? "", param, next, defaultValue),
      { scroll: false },
    );
  }

  // A picker (DESIGN.md "Switches and pickers"): a native select styled as a 44px pill, so
  // phones open their own picker. The label is for assistive tech; the year speaks for itself.
  return (
    <label className={cn("relative inline-flex min-w-0", className)}>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-hit w-full min-w-0 cursor-pointer appearance-none rounded-pill bg-card pl-4 pr-9 text-body-sm font-semibold text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </label>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

interface ChipOption {
  value: string;
  label: string;
}

interface Props {
  /**
   * Which global user-preference field this chip group writes. Kept generic so the
   * same component backs the Settings → Investing "Tax code"/"Cost basis" chips. These
   * are GLOBAL preferences (written via `putPreferences`), so they live only in
   * Settings — never as a page-level filter; `router.refresh()` makes every
   * server-rendered consumer (e.g. the Tax page) pick up the new value.
   */
  prefKey: "taxRegime" | "costBasisMode";
  current: string;
  options: ChipOption[];
  /** "compact" = a segmented switch as wide as its options; "wide" = the Settings screens'
   *  full-width switch, the options sharing the row equally. */
  variant?: "compact" | "wide";
  /** Extra classes for the wrapping pill. */
  className?: string;
  /** Accessible name for the radiogroup. */
  "aria-label"?: string;
}

/** A small segmented control that persists its selection as a global user preference
 *  and refreshes the current route so every consumer picks up the new value. */
export function PreferenceChips({
  prefKey,
  current,
  options,
  variant = "compact",
  className,
  "aria-label": ariaLabel,
}: Props) {
  const router = useRouter();
  const api = useApiClient();
  const [pending, setPending] = useState<string | null>(null);

  async function select(value: string) {
    if (value === current || pending) return;
    setPending(value);
    try {
      if (prefKey === "taxRegime") {
        await api.putPreferences({ taxRegime: value as "DE" | "ID" });
      } else {
        await api.putPreferences({ costBasisMode: value as "purchase_price" | "total_paid" });
      }
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  const wide = variant === "wide";
  return (
    <ToggleGroup
      value={current}
      onValueChange={select}
      disabled={pending !== null}
      aria-label={ariaLabel}
      className={cn(wide && "w-full", className)}
    >
      {options.map((o) => (
        <ToggleGroupItem key={o.value} value={o.value} className={cn(wide && "flex-1 px-2")}>
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

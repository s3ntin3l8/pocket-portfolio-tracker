"use client";

import { Check, ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { Portfolio } from "@portfolio/api-client";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { DepotCode } from "@/components/depot-code";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { countryName } from "@/lib/country-name";
import { cn } from "@/lib/utils";

export type PickablePortfolio = Pick<Portfolio, "id" | "name" | "brokerage" | "accountHolder"> & {
  /** The depot's country. When given, a coded label prints it (DESIGN.md "The Blocks Only
   *  Rule": the code never carries owner or country alone). */
  country?: string | null;
};

/** `name · brokerage · accountHolder`, skipping the blanks. Mirrors PortfolioSwitcher. */
export function portfolioLabel(p: Pick<Portfolio, "name" | "brokerage" | "accountHolder">): string {
  const parts = [p.name];
  if (p.brokerage) parts.push(p.brokerage);
  if (p.accountHolder) parts.push(p.accountHolder);
  return parts.join(" · ");
}

/** The depot-code label: `portfolioLabel`, but a depot named after its broker ("Trade
 *  Republic") is not named twice. */
export function codedPortfolioLabel(
  p: Pick<Portfolio, "name" | "brokerage" | "accountHolder">,
): string {
  return portfolioLabel({ ...p, brokerage: p.brokerage === p.name ? null : p.brokerage });
}

/** `codedPortfolioLabel` plus the country when the portfolio carries one (a missing country
 *  reads `noCountry`), so the depot code is never the only sign of it. */
export function codedPickerLabel(p: PickablePortfolio, locale: string, noCountry: string): string {
  const base = codedPortfolioLabel(p);
  if (p.country === undefined) return base;
  return `${base} · ${p.country ? countryName(p.country, locale) : noCountry}`;
}

/**
 * Controlled portfolio selector with the same rich look as the app-shell
 * {@link PortfolioSwitcher} — a Radix dropdown showing each portfolio's `BrokerageIcon`
 * and `name · brokerage · accountHolder` label, so a plain "Main" vs "Main" is told apart
 * by its logo/broker. Unlike the switcher it's a plain `value`/`onChange` control (no
 * "All" option, no cookie/refresh) for use inside forms such as the import flow.
 */
export function PortfolioPicker({
  portfolios,
  value,
  onChange,
  ariaLabel,
  triggerClassName,
  depotCodes,
  missingSelectionLabel,
  placeholder,
}: {
  portfolios: PickablePortfolio[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  triggerClassName?: string;
  /** Depot codes by portfolio id (the redesign): shown instead of the brokerage logo, and the
   *  trigger then names the depot in full (`codedPortfolioLabel`). */
  depotCodes?: Map<string, DepotCodeValue>;
  /** Show this label when a selected id is still missing from the list. */
  missingSelectionLabel?: string;
  /** Show this label when `value` is empty instead of falling back to the first portfolio. */
  placeholder?: string;
}) {
  const locale = useLocale();
  const tDepot = useTranslations("DepotCode");
  const coded = (p: PickablePortfolio) => codedPickerLabel(p, locale, tDepot("noCountry"));
  const listedSelection = portfolios.find((p) => p.id === value);
  const missingLabel = value && !listedSelection ? missingSelectionLabel : undefined;
  const selected =
    listedSelection ?? (missingLabel === undefined && !placeholder ? portfolios[0] : undefined);
  const selectionLabel = selected
    ? depotCodes
      ? coded(selected)
      : selected.name
    : (missingLabel ?? placeholder);
  const mark = (p: PickablePortfolio, className: string) => {
    const code = depotCodes?.get(p.id);
    return code ? (
      <DepotCode code={code} size="sm" className="shrink-0" />
    ) : (
      <BrokerageIcon brokerage={p.brokerage} className={className} />
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        // Include the full coded label, placeholder-mode selection, or missing selection message in the accessible name.
        aria-label={
          ariaLabel && selectionLabel && (depotCodes || missingLabel || placeholder)
            ? `${ariaLabel}: ${selectionLabel}`
            : ariaLabel
        }
        className={cn(
          "inline-flex h-9 max-w-full items-center gap-1.5 rounded-sm bg-card py-1.5 pl-1.5 pr-3 text-xs font-semibold text-foreground shadow-card transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          triggerClassName,
        )}
      >
        {selected && mark(selected, "size-5 rounded-md")}
        <span className={cn("truncate", depotCodes && "flex-1 text-left")}>{selectionLabel}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-[16rem]">
        {portfolios.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => onChange(p.id)}>
            {mark(p, "size-5")}
            <span className="truncate">{depotCodes ? coded(p) : portfolioLabel(p)}</span>
            <Check
              className={cn(
                "ml-auto size-4 shrink-0",
                p.id === selected?.id ? "visible" : "invisible",
              )}
            />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

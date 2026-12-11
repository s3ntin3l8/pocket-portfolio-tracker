"use client";

import { useId } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { DepotCode } from "@/components/depot-code";
import type { PickablePortfolio } from "@/components/portfolio-picker";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { cn } from "@/lib/utils";
import { CONTEXT_LINE, PICKER_ROW } from "./add-field";

/** A depot as the form lists it: the add dialog attaches its depot code. */
export type DepotOption = PickablePortfolio & { depotCode?: DepotCodeValue };

/** The depot's mark: its code, or the broker's logo where the code is not known. */
export function DepotMark({ depot, small = false }: { depot: DepotOption; small?: boolean }) {
  return depot.depotCode ? (
    <DepotCode code={depot.depotCode} size={small ? "sm" : "default"} className="shrink-0" />
  ) : (
    <BrokerageIcon
      brokerage={depot.brokerage}
      className={cn("shrink-0 rounded-tile", small ? "size-4" : "size-6")}
    />
  );
}

/**
 * The depot as a full-width field row (STRUCTURE-add §B3): code, name and holder, a chevron;
 * it opens the depots to choose from. Its accessible name is the label followed by exactly the
 * text it shows (WCAG 2.5.3), composed with `aria-labelledby`.
 */
export function DepotField({
  portfolios,
  value,
  onChange,
  note,
}: {
  portfolios: DepotOption[];
  value: string;
  onChange: (id: string) => void;
  /** The quiet line under the row ("From the scope you are looking at"). */
  note?: string | null;
}) {
  const t = useTranslations("ByHand");
  const labelId = useId();
  const valueId = useId();
  const selected = portfolios.find((p) => p.id === value) ?? portfolios[0];
  if (!selected) return null;

  const content = (
    <>
      <DepotMark depot={selected} />
      <span id={valueId} className="grid min-w-0 flex-1">
        <span className="truncate text-body font-medium">{selected.name}</span>
        {/* A space for the accessible name ("Depot Main Sample Investor"); the grid ignores it. */}{" "}
        {selected.accountHolder && (
          <span className="truncate text-xs leading-5 text-muted-foreground">
            {selected.accountHolder}
          </span>
        )}
      </span>
    </>
  );

  return (
    <div className="grid gap-1.5">
      <span id={labelId} className="text-body-sm text-muted-foreground">
        {t("depot")}
      </span>
      {portfolios.length > 1 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            id="tx-depot"
            aria-labelledby={`${labelId} ${valueId}`}
            className={cn(
              PICKER_ROW,
              "cursor-pointer transition-shadow hover:shadow-[inset_0_0_0_1px_var(--line-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            )}
          >
            {content}
            <span aria-hidden className="flex size-hit shrink-0 items-center justify-center">
              <ChevronDown className="size-4 text-muted-foreground" />
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-[var(--radix-dropdown-menu-trigger-width)] max-w-[calc(100vw-1.5rem)]"
          >
            {portfolios.map((p) => (
              <DropdownMenuItem key={p.id} onSelect={() => onChange(p.id)} className="min-h-hit">
                <DepotMark depot={p} />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate">{p.name}</span>
                  {p.accountHolder && (
                    <span className="truncate text-xs leading-5 text-muted-foreground">
                      {p.accountHolder}
                    </span>
                  )}
                </span>
                <Check
                  aria-hidden
                  className={cn(
                    "ml-auto size-4 shrink-0",
                    p.id === selected.id ? "visible" : "invisible",
                  )}
                />
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <div role="group" aria-labelledby={`${labelId} ${valueId}`} className={PICKER_ROW}>
          {content}
        </div>
      )}
      {note && <p className={CONTEXT_LINE}>{note}</p>}
    </div>
  );
}

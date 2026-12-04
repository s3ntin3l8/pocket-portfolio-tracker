import { DepotCode } from "@/components/depot-code";
import type { TaxDepotRef } from "@/lib/tax-depot-refs";

/** A source cell's text: for cash income with a known paying depot, that depot's name before
 *  the label ("Savings · Cash interest · EUR"). The table sorts by this same text. */
export function taxSourceText(label: string, depot: TaxDepotRef | undefined): string {
  return depot ? `${depot.name} · ${label}` : label;
}

/**
 * A tax table's source cell content. Cash income from a known depot gets that depot's code
 * before its label, and the depot's name on a muted line below: the name is printed, so the
 * code never carries the meaning alone, and a long name can't truncate the label away.
 */
export function TaxSource({ label, depot }: { label: string; depot: TaxDepotRef | undefined }) {
  if (!depot) return <>{label}</>;
  return (
    <span className="grid min-w-0">
      <span className="flex min-w-0 items-center gap-2">
        <DepotCode code={depot.code} className="shrink-0" />
        <span className="min-w-0 truncate">{label}</span>
      </span>
      <span className="truncate text-body-sm font-normal text-muted-foreground">{depot.name}</span>
    </span>
  );
}

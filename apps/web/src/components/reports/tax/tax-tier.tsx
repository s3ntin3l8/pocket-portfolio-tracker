import { cn } from "@/lib/utils";

/**
 * A tier heading of the Tax report (STRUCTURE-reports round 6, "Tax: three tiers"): the tier's
 * name and one line on what it holds, on the page ground between the boxes ("What you can still
 * do this year", "Evidence"). A real heading, so the tiers are in the page outline.
 */
export function TaxTierHeading({
  title,
  description,
  className,
}: {
  title: string;
  description?: string;
  className?: string;
}) {
  return (
    <div
      data-slot="tax-tier"
      className={cn("flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 px-1 pt-3", className)}
    >
      <h2 className="text-body font-semibold">{title}</h2>
      {description && <p className="text-body-sm text-muted-foreground">{description}</p>}
    </div>
  );
}

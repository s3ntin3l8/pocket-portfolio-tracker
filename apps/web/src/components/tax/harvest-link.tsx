"use client";

import { useSearchParams } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { buttonVariants } from "@/components/ui/button";
import { useScopedHref } from "@/components/scope-link";
import { cn } from "@/lib/utils";

/** The Harvest button: opens the prefilled Sell for this position's own depot, keeping the
 *  current scope and tax year. */
export function HarvestLink({
  instrumentId,
  portfolioId,
  children,
}: {
  instrumentId: string;
  portfolioId: string;
  children: React.ReactNode;
}) {
  const searchParams = useSearchParams();
  const scoped = useScopedHref();
  const params = new URLSearchParams({
    harvestInstrument: instrumentId,
    harvestDepot: portfolioId,
  });
  const year = searchParams.get("year");
  if (year) params.set("year", year);
  return (
    <Link
      href={scoped(`/tax?${params.toString()}`)}
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "max-tab:col-span-3")}
    >
      {children}
    </Link>
  );
}

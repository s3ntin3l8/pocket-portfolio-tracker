"use client";

import { useLocale, useTranslations } from "next-intl";
import {
  depotCodeLegend,
  type DepotCode as DepotCodeValue,
  type DepotCodePortfolio,
  type DepotCodeToken,
} from "@/lib/holdings-map/depot-code";
import { countryName } from "@/lib/country-name";
import { cn } from "@/lib/utils";

/** Fill class per block token. Literal strings, so Tailwind sees every class. */
const BLOCK_CLASS: Record<DepotCodeToken, string> = {
  ink: "bg-foreground",
  "code-yellow": "bg-code-yellow",
  "code-blue": "bg-code-blue",
  "code-red": "bg-code-red",
  "code-green": "bg-code-green",
  "code-orange": "bg-code-orange",
  "code-grey": "bg-code-grey",
};

/** An unlit legend block: an outline only, so the lit one reads as the subject. */
const UNLIT = "shadow-[inset_0_0_0_1px_var(--line-strong)]";

/** Block and gap sizes in whole pixels: 3 × 7 + 2 × 2 = 25 wide by default, 3 × 4 + 2 = 14 small. */
const SIZE = {
  default: { row: "h-[9px] w-[25px] gap-[2px]" },
  sm: { row: "h-2 w-[14px] gap-px" },
} as const;

function Blocks({
  blocks,
  size = "default",
  className,
}: {
  blocks: readonly (DepotCodeToken | null)[];
  size?: keyof typeof SIZE;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex shrink-0", SIZE[size].row, className)} aria-hidden>
      {blocks.map((token, i) => (
        <span
          key={i}
          data-token={token ?? "unlit"}
          className={cn("h-full flex-1 rounded-cell", token ? BLOCK_CLASS[token] : UNLIT)}
        />
      ))}
    </span>
  );
}

/**
 * A depot's three-block code (owner, country, depot), placed before the depot's name. Purely
 * decorative (`aria-hidden`): the name beside it, and owner and country wherever a depot is
 * listed, carry the meaning (DESIGN.md "The Blocks Only Rule").
 */
export function DepotCode({
  code,
  size = "default",
  className,
}: {
  code: DepotCodeValue;
  size?: "default" | "sm";
  className?: string;
}) {
  return (
    <Blocks blocks={[code.owner, code.country, code.depot]} size={size} className={className} />
  );
}

/** A portfolio as the legend needs it: the code fields plus the holder's name. */
export interface DepotCodeLegendPortfolio extends DepotCodePortfolio {
  accountHolder: string | null;
}

/**
 * The legend under the map: each owner and each country with its block lit in a three-block
 * code (the other two blocks unlit), and its name printed beside it.
 *
 * `portfolios` must be the user's FULL list, the same one the codes are computed over, so each
 * block matches the code printed on the depot. `shown` (portfolio ids) narrows the entries to the
 * owners and countries of the depots in view, each keeping the block it has in the full list.
 */
export function DepotCodeLegend({
  portfolios,
  shown,
  className,
}: {
  portfolios: readonly DepotCodeLegendPortfolio[];
  shown?: readonly string[];
  className?: string;
}) {
  const t = useTranslations("DepotCode");
  const locale = useLocale();
  const legend = depotCodeLegend(portfolios);
  const inView = shown ? portfolios.filter((p) => shown.includes(p.id)) : portfolios;
  const owners = legend.owners.filter((o) => inView.some((p) => p.accountHolderId === o.key));
  const countries = legend.countries.filter((c) => inView.some((p) => p.country === c.key));
  const holderName = (id: string | null) =>
    id === null
      ? t("noOwner")
      : (portfolios.find((p) => p.accountHolderId === id)?.accountHolder ?? t("noOwner"));

  return (
    <ul
      aria-label={t("legend")}
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-muted-foreground",
        className,
      )}
    >
      {owners.map((o) => (
        <li key={`o:${o.key ?? ""}`} className="flex items-center gap-1.5 whitespace-nowrap">
          <Blocks blocks={[o.token, null, null]} />
          <span>{holderName(o.key)}</span>
        </li>
      ))}
      {countries.map((c) => (
        <li key={`c:${c.key ?? ""}`} className="flex items-center gap-1.5 whitespace-nowrap">
          <Blocks blocks={[null, c.token, null]} />
          <span>{c.key === null ? t("noCountry") : countryName(c.key, locale)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * "Owner · Country" for a depot, printed beside its code wherever a depot is listed (DESIGN.md
 * "The Blocks Only Rule": the code never carries its meaning alone). Missing values read "No
 * owner" / "No country" rather than leaving the line short; with `omitMissingCountry` (the
 * Holdings hero on phones) a missing country is left out instead.
 */
export function DepotOwnerLine({
  depot,
  omitMissingCountry = false,
}: {
  depot: { accountHolder: string | null; country: string | null };
  omitMissingCountry?: boolean;
}) {
  const tDepot = useTranslations("DepotCode");
  const locale = useLocale();
  if (omitMissingCountry && !depot.country) return <>{depot.accountHolder ?? tDepot("noOwner")}</>;
  return (
    <>
      {depot.accountHolder ?? tDepot("noOwner")} ·{" "}
      {depot.country ? countryName(depot.country, locale) : tDepot("noCountry")}
    </>
  );
}

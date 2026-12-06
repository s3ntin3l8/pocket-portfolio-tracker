import { useLocale, useTranslations } from "next-intl";
import { ScopeLink } from "@/components/scope-link";
import { BentoBox } from "@/components/holdings/bento-box";
import { DepotCode } from "@/components/depot-code";
import { NestedPositionRows } from "@/components/holdings/ranked-positions";
import { countryName, type DepotGroup } from "@/lib/holdings-bento";
import { formatMoney, formatPercentPoints } from "@/lib/utils";

/** In-page anchor of a depot's header row in the positions list. */
export const depotAnchor = (portfolioId: string | null) => `depot-${portfolioId ?? "scope"}`;

/** "Owner · Country", the line printed wherever a depot is listed (DESIGN.md "Depot code"). */
export function DepotOwnerLine({
  depot,
}: {
  depot: Pick<DepotGroup, "accountHolder" | "country">;
}) {
  const tDepot = useTranslations("DepotCode");
  const locale = useLocale();
  return (
    <>
      {depot.accountHolder ?? tDepot("noOwner")} ·{" "}
      {depot.country ? countryName(depot.country, locale) : tDepot("noCountry")}
    </>
  );
}

/**
 * The ranked right panel on the household and person scopes: depots by value, largest first, each with its
 * rank, depot code, name, owner and country, a one-line note (positions, or a broker sync that
 * needs renewing), value, share, and a bar relative to the largest depot. A row jumps to that
 * depot's group in the positions list. In a box narrower than 26rem (the desktop rail beside
 * the map below a 1920px window) the value and share go under the name, so names stay readable.
 * With `nested` (one person with three depots or fewer) each depot's positions follow its row.
 */
export function RankedDepotsBox({
  depots,
  currency,
  needsRenewPortfolioId,
  nested = false,
  className,
}: {
  depots: readonly DepotGroup[];
  currency: string;
  /** Each depot's positions listed under it (one person with three depots or fewer). */
  nested?: boolean;
  /** The depot whose broker login expired: its note says so. */
  needsRenewPortfolioId?: string | null;
  className?: string;
}) {
  const t = useTranslations("HoldingsBento");
  const locale = useLocale();
  const largest = Math.max(0, ...depots.map((d) => Number(d.value)));

  return (
    <BentoBox
      title={t("depotsByValue")}
      aside={
        <span className="whitespace-nowrap text-body-sm text-muted-foreground">
          {t("depotCount", { count: depots.length })}
        </span>
      }
      className={className}
    >
      {nested && <p className="-mt-2 text-body-sm text-muted-foreground">{t("gainBasisNote")}</p>}
      <ol className="@container grid flex-1 auto-rows-max">
        {depots.map((d, i) => {
          const width = largest > 0 ? Math.max(0, (Number(d.value) / largest) * 100) : 0;
          const renew = d.portfolioId !== null && d.portfolioId === needsRenewPortfolioId;
          return (
            <li key={d.portfolioId ?? i} className="border-t border-line first:border-t-0">
              <a
                href={`#${depotAnchor(d.portfolioId)}`}
                className="grid min-h-hit grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 @min-[26rem]:grid-cols-[1.5rem_minmax(0,1fr)_auto] rounded-tile py-2.5 outline-offset-2 hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="tabular text-heading font-light leading-7 text-muted-foreground">
                  {i + 1}
                </span>
                <span className="grid min-w-0">
                  <span className="flex min-w-0 items-center gap-2">
                    {d.code && <DepotCode code={d.code} />}
                    <span className="truncate font-medium" title={d.name ?? undefined}>
                      {d.name}
                    </span>
                  </span>
                  <span className="truncate text-body-sm text-muted-foreground">
                    <DepotOwnerLine depot={d} />
                  </span>
                  <span className="truncate text-body-sm text-muted-foreground">
                    {renew
                      ? t("loginExpired")
                      : d.positionCount === 0 && d.rows.length > 0
                        ? t("cashOnly")
                        : t("positionCount", { count: d.positionCount })}
                  </span>
                </span>
                <span className="tabular col-start-2 flex items-baseline gap-2 @min-[26rem]:col-start-3 @min-[26rem]:row-start-1 @min-[26rem]:grid @min-[26rem]:text-right">
                  <span className="whitespace-nowrap font-medium">
                    {d.value === null ? "—" : formatMoney(Number(d.value), currency, locale)}
                  </span>
                  <span className="whitespace-nowrap text-body-sm text-muted-foreground">
                    {d.share === null ? "—" : formatPercentPoints(d.share, locale, 1)}
                  </span>
                </span>
                <span
                  aria-hidden
                  className="col-start-2 mt-1 block @min-[26rem]:col-end-4 h-1 overflow-hidden rounded-pill bg-muted"
                >
                  <i
                    className="block h-full rounded-pill bg-muted-foreground"
                    style={{ width: `${width}%` }}
                  />
                </span>
              </a>
              {nested && <NestedPositionRows rows={d.rows} currency={currency} />}
            </li>
          );
        })}
      </ol>
      {/* A quiet way to the people and depots behind this list (Accounts). */}
      <ScopeLink
        href="/accounts"
        aria-label={t("manageDepotsLabel")}
        className="-mb-2 inline-flex min-h-hit items-center self-start rounded-pill text-body-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {t("manageDepots")}
      </ScopeLink>
    </BentoBox>
  );
}

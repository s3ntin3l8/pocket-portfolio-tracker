import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { BentoBox, ShareBar } from "@/components/holdings/bento-box";
import { countryName, type PersonSummary } from "@/lib/holdings-bento";
import { formatMoney, formatPercentPoints } from "@/lib/utils";

/**
 * The People box: one entry per account holder with their total, share, depot count and their
 * own split by country. An entry opens that person's scope (`?scope=h:<id>`, or the depot itself
 * for a holder with a single depot: a holder scope needs two). Only ids go in the URL.
 */
export function PeopleBox({
  people,
  currency,
  className,
}: {
  people: readonly PersonSummary[];
  currency: string;
  className?: string;
}) {
  const t = useTranslations("HoldingsBento");
  const tDepot = useTranslations("DepotCode");
  const locale = useLocale();
  const money = (v: string) => formatMoney(Number(v), currency, locale);

  return (
    <BentoBox title={t("people")} className={className}>
      <ul className="grid">
        {people.map((p) => {
          const scope = p.onlyPortfolioId
            ? `p:${p.onlyPortfolioId}`
            : p.accountHolderId
              ? `h:${p.accountHolderId}`
              : null;
          const body = (
            <>
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate font-medium">{p.name ?? tDepot("noOwner")}</span>
                <span className="tabular whitespace-nowrap font-medium">{money(p.value)}</span>
              </span>
              <span className="flex items-baseline justify-between gap-3 text-body-sm text-muted-foreground">
                <span className="whitespace-nowrap">
                  {t("depotCount", { count: p.depotCount })}
                </span>
                <span className="tabular whitespace-nowrap">
                  {p.share === null ? "—" : formatPercentPoints(p.share, locale, 1)}
                </span>
              </span>
              {p.countries.length > 1 && (
                <>
                  <ShareBar
                    segments={p.countries.map((c) => ({
                      key: c.country ?? "",
                      value: Number(c.value),
                    }))}
                  />
                  <span className="tabular flex flex-wrap justify-between gap-x-3 text-body-sm text-muted-foreground">
                    {p.countries.map((c) => (
                      <span key={c.country ?? ""} className="whitespace-nowrap">
                        {c.country ? countryName(c.country, locale) : tDepot("noCountry")}{" "}
                        {money(c.value)}
                      </span>
                    ))}
                  </span>
                </>
              )}
            </>
          );
          return (
            <li key={p.accountHolderId ?? "none"} className="border-t border-line first:border-t-0">
              {scope ? (
                <Link
                  href={{ pathname: "/holdings", query: { scope } }}
                  className="grid min-h-hit gap-1 rounded-tile py-2.5 outline-offset-2 hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {body}
                </Link>
              ) : (
                <div className="grid min-h-hit gap-1 py-2.5">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </BentoBox>
  );
}

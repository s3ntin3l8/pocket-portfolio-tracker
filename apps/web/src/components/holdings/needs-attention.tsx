import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { ScopeLink } from "@/components/scope-link";
import { loadScopeAnomalies, type Scope } from "@/lib/server-api";
import {
  bannerAnomalies,
  cn,
  reconciliationItem,
  rowAnomalyCounts,
  type AnomalyTranslator,
} from "@/lib/utils";

/**
 * One row of the "Needs attention" box: what is wrong, one line on why it matters, and exactly
 * one action. Neutral: colour belongs to gains and the depot code, not to alerts.
 */
export function AttentionRow({
  title,
  detail,
  action,
  className,
}: {
  title: string;
  detail?: string;
  action?: { href: string; label: string };
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line py-2 first:border-t-0",
        className,
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        {detail && <span className="block text-body-sm text-muted-foreground">{detail}</span>}
      </span>
      {action && (
        <Button asChild variant="outline" size="sm" className="shrink-0">
          <ScopeLink href={action.href}>{action.label}</ScopeLink>
        </Button>
      )}
    </div>
  );
}

/**
 * The streamed part of the "Needs attention" box: the scope's data anomalies as rows (one row
 * for those that attach to a transaction, linking to Activity where they can be located; one per
 * broker reconciliation gap, linking to the holding or the connection), then the empty line when
 * nothing at all needs attention. `otherRows` counts the rows the page already rendered (the at-
 * cost row); `phoneHiddenRows` the ones hidden on phones (the broker-login row, which the phone
 * shows as the alert strip at the top instead).
 *
 * The anomalies are those of the page's scope, through the scope-aware loader, so the rows can
 * never describe a different scope than the positions beside them.
 */
export async function AttentionAnomalyRows({
  scope,
  locale,
  otherRows,
  phoneHiddenRows,
}: {
  scope: Scope;
  locale: string;
  otherRows: number;
  phoneHiddenRows: number;
}) {
  const [anomalies, ta, t] = await Promise.all([
    loadScopeAnomalies(scope),
    getTranslations("Anomalies"),
    getTranslations("HoldingsBento"),
  ]);
  const { errors, warnings } = rowAnomalyCounts(anomalies ?? []);
  const standalone = bannerAnomalies(anomalies ?? []).map((a) =>
    reconciliationItem(
      a,
      ta as AnomalyTranslator,
      locale,
      scope.kind === "portfolio" ? scope.portfolioId : undefined,
    ),
  );
  const rowTitle =
    errors > 0 && warnings > 0
      ? ta("bannerBoth", { errors, warnings })
      : errors > 0
        ? ta("bannerError", { count: errors })
        : ta("bannerWarning", { count: warnings });

  const own = (errors > 0 || warnings > 0 ? 1 : 0) + standalone.length;
  const visibleEverywhere = own + otherRows;

  return (
    <>
      {(errors > 0 || warnings > 0) && (
        <AttentionRow
          title={rowTitle}
          action={{ href: "/transactions", label: ta("viewTransactions") }}
        />
      )}
      {standalone.map((item) => (
        <AttentionRow key={item.key} title={item.title} detail={item.detail} action={item.action} />
      ))}
      {visibleEverywhere === 0 &&
        (phoneHiddenRows > 0 ? (
          // On a phone the hidden row sits at the top of the page as the alert strip.
          <p className="py-2 text-body-sm text-muted-foreground tab:hidden">
            {t("attentionNothingElse")}
          </p>
        ) : (
          <p className="py-2 text-body-sm text-muted-foreground">{t("attentionEmpty")}</p>
        ))}
    </>
  );
}

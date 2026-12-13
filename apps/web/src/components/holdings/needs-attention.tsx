import { getTranslations } from "next-intl/server";
import { AttentionRow } from "@/components/holdings/attention-row";
import { DismissableAttentionRows } from "@/components/holdings/dismissable-attention-rows";
import { loadScopeAnomalies, type Scope } from "@/lib/server-api";
import {
  bannerAnomalies,
  reconciliationItems,
  rowAnomalyCounts,
  type AnomalyTranslator,
} from "@/lib/utils";

/**
 * The streamed part of the "Needs attention" box: the scope's data anomalies as rows (one row
 * for those that attach to a transaction, linking to Activity where they can be located; one per
 * broker reconciliation gap, linking to the holding or the connection, which the user can hide
 * until it changes: `DismissableAttentionRows`), then the empty line when nothing needs attention. `otherRows` counts the rows the page already rendered (the at-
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
  const [anomalies, ta] = await Promise.all([
    loadScopeAnomalies(scope),
    getTranslations("Anomalies"),
  ]);
  const { errors, warnings } = rowAnomalyCounts(anomalies ?? []);
  const standalone = reconciliationItems(
    bannerAnomalies(anomalies ?? []),
    ta as AnomalyTranslator,
    locale,
    scope.kind === "portfolio" ? scope.portfolioId : undefined,
  );
  const rowTitle =
    errors > 0 && warnings > 0
      ? ta("bannerBoth", { errors, warnings })
      : errors > 0
        ? ta("bannerError", { count: errors })
        : ta("bannerWarning", { count: warnings });

  return (
    <>
      {(errors > 0 || warnings > 0) && (
        <AttentionRow
          title={rowTitle}
          action={{ href: "/transactions", label: ta("viewTransactions") }}
        />
      )}
      <DismissableAttentionRows
        items={standalone.map(({ key, title, detail, dismissLabel, action, refs, dismissed }) => ({
          key,
          title,
          detail,
          dismissLabel,
          action,
          refs,
          dismissed,
        }))}
        otherRows={otherRows + (errors > 0 || warnings > 0 ? 1 : 0)}
        phoneHiddenRows={phoneHiddenRows}
      />
    </>
  );
}

export { AttentionRow };

"use client";

import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/tooltip";
import { AttentionRow } from "@/components/holdings/attention-row";
import { DismissedShowAgain } from "@/components/dismissed-show-again";
import { useAnomalyDismissals, type DismissableRow } from "@/lib/use-anomaly-dismissals";

/** One broker reconciliation gap, resolved on the server (`reconciliationItem`). */
export interface DismissableItem extends DismissableRow {
  title: string;
  detail: string;
  /** `Anomalies.dismissUntilChange`: says the row returns when the gap changes. */
  dismissLabel: string;
  action?: { href: string; label: string };
}

/**
 * The Needs attention rows for broker reconciliation gaps (cash and position gaps, drift), each
 * with its one primary action and a small dismiss button at its end, plus the box's closing
 * lines: "N dismissed · Show again" and the empty line.
 *
 * A dismissal is stored server-side against the figure (`useAnomalyDismissals`), so a row stays
 * hidden on every device until its gap changes.
 */
export function DismissableAttentionRows({
  items,
  otherRows,
  phoneHiddenRows,
}: {
  items: readonly DismissableItem[];
  /** Rows shown at every width that cannot be dismissed (the at-cost row, anomaly counts). */
  otherRows: number;
  /** Rows hidden on phones (the broker login row, shown there as the alert strip instead). */
  phoneHiddenRows: number;
}) {
  const t = useTranslations("HoldingsBento");
  const ta = useTranslations("Anomalies");
  const { active, dismissed, dismiss, restore } = useAnomalyDismissals(items);
  const nothingLeft = active.length + otherRows === 0;

  return (
    <>
      {active.map((item) => (
        <AttentionRow
          key={item.key}
          title={item.title}
          detail={item.detail}
          action={item.action}
          dismiss={
            item.refs.length === 0 ? undefined : (
              <InfoTip label={item.dismissLabel}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="-mr-2.5 shrink-0 text-muted-foreground"
                  aria-label={`${item.dismissLabel}: ${item.detail}`}
                  onClick={() => dismiss([item])}
                >
                  <X />
                </Button>
              </InfoTip>
            )
          }
        />
      ))}
      {nothingLeft &&
        (phoneHiddenRows > 0 ? (
          // On a phone the hidden row sits at the top of the page as the alert strip.
          <p className="py-2 text-body-sm text-muted-foreground tab:hidden">
            {t("attentionNothingElse")}
          </p>
        ) : (
          <p className="py-2 text-body-sm text-muted-foreground">{t("attentionEmpty")}</p>
        ))}
      {dismissed.length > 0 && (
        <DismissedShowAgain
          label={ta("dismissedShowAgain", { count: dismissed.length })}
          onClick={() => restore(dismissed)}
        />
      )}
    </>
  );
}

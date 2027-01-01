"use client";

import { useTranslations } from "next-intl";
import { isReconciliationAnomaly } from "@/lib/utils";
import { useAnomalyDismissals, type DismissableRow } from "@/lib/use-anomaly-dismissals";
import { DismissedShowAgain } from "@/components/dismissed-show-again";
import { ReconciliationBanner } from "@/components/transactions/activity-banners";

export interface BannerItem extends DismissableRow {
  title: string;
  detail: string;
  tag: string;
  /** Anomaly code — the group title only applies when every item is a broker reconciliation gap. */
  code: string;
  /** `Anomalies.dismissUntilChange` — pre-resolved server-side, same reason as the other fields. */
  dismissLabel: string;
  action?: { href: string; label: string };
}

export function ReconciliationBannerGroup({
  items,
  groupTitle,
}: {
  items: BannerItem[];
  /** Title when several gaps are bundled (`Anomalies.reconciliationGroupTitle`). */
  groupTitle: string;
}) {
  const ta = useTranslations("Anomalies");
  const { active, dismissed, dismiss, restore } = useAnomalyDismissals(items);
  if (items.length === 0) return null;
  const [first, ...rest] = active;

  // One banner for every gap: cash and position gaps share a cause (a draft not yet
  // confirmed, a missing booking), so they are one thing to look at, not N cards.
  return (
    <div data-testid="activity-reconciliation" className="flex flex-col">
      {first && (
        <ReconciliationBanner
          title={
            rest.length > 0 && active.every((v) => isReconciliationAnomaly(v.code))
              ? groupTitle
              : first.title
          }
          detail={first.detail}
          tag={first.tag}
          dismissLabel={first.dismissLabel}
          action={first.action}
          rows={rest.map((r) => ({ key: r.key, detail: r.detail, action: r.action }))}
          onDismiss={active.some((v) => v.refs.length > 0) ? () => dismiss(active) : undefined}
        />
      )}
      {dismissed.length > 0 && (
        <DismissedShowAgain
          label={ta("dismissedShowAgain", { count: dismissed.length })}
          onClick={() => restore(dismissed)}
        />
      )}
    </div>
  );
}

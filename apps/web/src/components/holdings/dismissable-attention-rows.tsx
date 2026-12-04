"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/tooltip";
import { AttentionRow } from "@/components/holdings/attention-row";
import { cn } from "@/lib/utils";

/** One broker reconciliation gap, resolved on the server (`reconciliationItem`). */
export interface DismissableItem {
  key: string;
  title: string;
  detail: string;
  /** `Anomalies.dismissForNow` ("Hide for now"): says the dismissal does not outlive the visit. */
  dismissLabel: string;
  action?: { href: string; label: string };
}

/**
 * The Needs attention rows for broker reconciliation gaps (cash and position gaps, drift), each
 * with its one primary action and a small dismiss button at its end, plus the box's closing
 * lines: "N dismissed" (restores them) and the empty line.
 *
 * Dismissal is session-scoped, as it was on the old banner (`ReconciliationBannerGroup`): these
 * gaps are portfolio-level and point at no transaction, and the server's dismissal table
 * (`dismissed_anomalies`) is keyed by transaction, so it cannot record them. The set lives in
 * this component's state: it survives a refresh of the page's data, and the gaps return on the
 * next navigation. Hence "Hide for now".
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
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const visible = items.filter((item) => !dismissed.has(item.key));
  const hiddenCount = items.length - visible.length;
  const nothingLeft = visible.length + otherRows === 0;

  return (
    <>
      {visible.map((item) => (
        <AttentionRow
          key={item.key}
          title={item.title}
          detail={item.detail}
          action={item.action}
          dismiss={
            <InfoTip label={item.dismissLabel}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-mr-2.5 shrink-0 text-muted-foreground"
                aria-label={`${item.dismissLabel}: ${item.detail}`}
                onClick={() => setDismissed((prev) => new Set([...prev, item.key]))}
              >
                <X />
              </Button>
            </InfoTip>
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
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setDismissed(new Set())}
          aria-label={t("dismissedRestore", { count: hiddenCount })}
          className={cn(
            "-mx-1 inline-flex min-h-hit items-center self-start rounded-pill px-1 text-body-sm text-muted-foreground",
            "underline-offset-4 hover:text-foreground hover:underline",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          )}
        >
          {t("dismissedCount", { count: hiddenCount })}
        </button>
      )}
    </>
  );
}

"use client";

import { InfoTip } from "@/components/ui/tooltip";
import { useTranslations } from "next-intl";
import { AlertCircle, AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Anomaly } from "@portfolio/api-client";
import { rowAnomalyCounts } from "@/lib/utils";

export function AnomalyBanner({
  anomalies,
  flaggedCount,
  showFlagged,
  onToggleFlagged,
  onDismiss,
}: {
  anomalies: Anomaly[];
  flaggedCount: number;
  showFlagged: boolean;
  onToggleFlagged: () => void;
  onDismiss?: () => void;
}) {
  const ta = useTranslations("Anomalies");
  const { errors: anomalyErrorsCount, warnings: anomalyWarningsCount } =
    rowAnomalyCounts(anomalies);

  if (anomalyErrorsCount === 0 && anomalyWarningsCount === 0) return null;

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-box bg-card py-2 pl-4 pr-2 text-body-sm shadow-[inset_0_0_0_1px_var(--line-strong)]"
    >
      {anomalyErrorsCount > 0 ? (
        <AlertCircle aria-hidden className="size-4 shrink-0 text-destructive" />
      ) : (
        <AlertTriangle aria-hidden className="size-4 shrink-0 text-warning" />
      )}
      <span className="min-w-0 flex-1 font-medium">
        {anomalyErrorsCount > 0 && anomalyWarningsCount > 0
          ? ta("bannerBoth", { errors: anomalyErrorsCount, warnings: anomalyWarningsCount })
          : anomalyErrorsCount > 0
            ? ta("bannerError", { count: anomalyErrorsCount })
            : ta("bannerWarning", { count: anomalyWarningsCount })}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {flaggedCount > 0 && (
          <Button
            type="button"
            size="sm"
            variant={showFlagged ? "default" : "outline"}
            aria-pressed={showFlagged}
            onClick={onToggleFlagged}
          >
            {ta("showFlagged")}
          </Button>
        )}
        {onDismiss && (
          <InfoTip label={ta("dismiss")}>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={onDismiss}
              aria-label={ta("dismiss")}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </Button>
          </InfoTip>
        )}
      </span>
    </div>
  );
}

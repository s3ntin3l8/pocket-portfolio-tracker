import { InfoTip } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { AlertTriangle, X } from "lucide-react";
import { Link } from "@/i18n/navigation";

/**
 * A distinct, always-visible (not gated by the "Show flagged" row-toggle, since these are
 * portfolio-scoped and carry no `transactionId` to flag a row with) banner for cash/position
 * reconciliation-gap anomalies against a connected broker.
 */
export function ReconciliationBanner({
  title,
  detail,
  tag,
  dismissLabel,
  onDismiss,
  action,
  rows,
}: {
  title: string;
  detail: string;
  tag: string;
  /** Further gaps bundled under the same banner (each its own detail line + link). */
  rows?: { key: string; detail: string; action?: { href: string; label: string } }[];
  /** A link to where the gap can be looked at / fixed (the holding, the connection). */
  action?: { href: string; label: string };
  /** Accessible name for the dismiss button — this component takes pre-resolved
   *  strings (no `useTranslations` here, so it stays usable from a server component),
   *  so callers must pass their own `Anomalies.dismissUntilChange` translation. */
  dismissLabel?: string;
  onDismiss?: () => void;
}) {
  return (
    <div className="rounded-box bg-card py-2 pl-4 pr-2 shadow-[inset_0_0_0_1px_var(--line-strong)]">
      <div className="flex min-h-hit items-center gap-3">
        <AlertTriangle aria-hidden className="size-4 shrink-0 text-warning" />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-body-sm font-medium">{title}</p>
          <span className="shrink-0 rounded-pill px-2 text-micro font-semibold uppercase tracking-label text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
            {tag}
          </span>
        </div>
        {onDismiss && (
          <InfoTip label={dismissLabel ?? title}>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={onDismiss}
              aria-label={dismissLabel ?? title}
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </Button>
          </InfoTip>
        )}
      </div>
      {/* Indented under the title: the icon's 16px plus the 12px gap. */}
      <div className="pb-1.5 pl-7 pr-2">
        {[{ key: "main", detail, action }, ...(rows ?? [])].map((r, i) => (
          <div key={r.key} className={i === 0 ? undefined : "mt-2"}>
            <p className="text-body-sm text-muted-foreground">{r.detail}</p>
            {r.action && (
              <Link
                href={r.action.href}
                className="inline-flex min-h-hit items-center text-xs font-semibold text-warn-strong underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {r.action.label}
              </Link>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

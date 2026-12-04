import { InfoTip } from "@/components/ui/tooltip";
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
   *  so callers must pass their own `Anomalies.dismiss` translation. */
  dismissLabel?: string;
  onDismiss?: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-warning/40 bg-card px-4 py-3.5 shadow-hairline">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-warning/15 text-warn-strong">
        <AlertTriangle className="size-4.5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">{title}</p>
        {[{ key: "main", detail, action }, ...(rows ?? [])].map((r, i) => (
          <div key={r.key} className={i === 0 ? undefined : "mt-2"}>
            <p className="text-xs text-muted-foreground">{r.detail}</p>
            {r.action && (
              <Link
                href={r.action.href}
                className="mt-1 inline-block text-xs font-semibold text-warn-strong underline-offset-2 hover:underline"
              >
                {r.action.label}
              </Link>
            )}
          </div>
        ))}
      </div>
      <span className="shrink-0 rounded-md bg-warning/15 px-2 py-1 text-micro font-bold uppercase tracking-wide text-warn-strong">
        {tag}
      </span>
      {onDismiss && (
        <InfoTip label={dismissLabel ?? title}>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={dismissLabel ?? title}
            className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground/50 hover:text-muted-foreground"
          >
            <X className="size-4" />
          </button>
        </InfoTip>
      )}
    </div>
  );
}

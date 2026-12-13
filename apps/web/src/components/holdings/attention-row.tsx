import { Button } from "@/components/ui/button";
import { ScopeLink } from "@/components/scope-link";
import { cn } from "@/lib/utils";

/**
 * One row of the "Needs attention" box: what is wrong, one line on why it matters, one primary
 * action, and a small dismiss button at the end where the item can be put aside. Neutral:
 * colour belongs to gains and the depot code, not to alerts.
 */
export function AttentionRow({
  title,
  detail,
  action,
  dismiss,
  className,
}: {
  title: string;
  detail?: string;
  action?: { href: string; label: string };
  /** A dismiss control at the row's end, where the item can be put aside. */
  dismiss?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        // Phone: the text on the full row width, the controls under it. From `tab:`: one row.
        "border-t border-line py-2 first:border-t-0 tab:flex tab:flex-wrap tab:items-center tab:justify-between tab:gap-x-3 tab:gap-y-2",
        className,
      )}
    >
      <span className="block min-w-0 tab:flex-1">
        <span className="block font-medium">{title}</span>
        {detail && <span className="block text-body-sm text-muted-foreground">{detail}</span>}
      </span>
      {(action || dismiss) && (
        <span className="mt-2 flex shrink-0 items-center justify-end gap-1 tab:mt-0">
          {action && (
            <Button asChild variant="outline" size="sm">
              <ScopeLink href={action.href}>{action.label}</ScopeLink>
            </Button>
          )}
          {dismiss}
        </span>
      )}
    </div>
  );
}

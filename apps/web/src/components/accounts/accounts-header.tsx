import { BackLink } from "@/components/back-button";
import { cn } from "@/lib/utils";

/**
 * The header of the Accounts, depot and holder pages (full width, above the two columns): a back
 * button with an eyebrow naming where it goes (Holdings, Settings or Accounts), an optional
 * leading mark (broker logo, monogram), the page's one <h1>, a line under it, and on the right a
 * figure with its caption and the page's buttons.
 */
export function AccountsHeader({
  backHref,
  backLabel,
  eyebrow,
  lead,
  title,
  subtitle,
  figure,
  figureCaption,
  actions,
}: {
  backHref: string;
  /** Accessible name of the back button, e.g. "Back to Holdings". */
  backLabel: string;
  /** Where the back button goes, shown above the title. */
  eyebrow: string;
  lead?: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  figure?: string | null;
  figureCaption?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="grid min-w-0 gap-3 tab:flex tab:items-center tab:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <BackLink href={backHref} label={backLabel} />
        {lead}
        <div className="min-w-0">
          <p className="truncate text-body-sm text-muted-foreground">{eyebrow}</p>
          <h1 className="truncate text-heading font-medium">{title}</h1>
          {subtitle && <p className="truncate text-body-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {figure != null && (
        <div className="tab:shrink-0 tab:text-right">
          <p className="tabular text-display font-light tab:text-heading">{figure}</p>
          {figureCaption && <p className="text-body-sm text-muted-foreground">{figureCaption}</p>}
        </div>
      )}
      {actions && (
        <div className="grid grid-cols-2 gap-2 tab:flex tab:shrink-0 tab:items-center">
          {actions}
        </div>
      )}
    </header>
  );
}

/** A two-letter monogram in a round outline, for a person. */
export function Monogram({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  const letters =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] ?? "")
      .join("")
      .toUpperCase() || "?";
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-pill text-body-sm font-semibold tracking-label text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]",
        size === "md" ? "size-11" : "size-9",
      )}
    >
      {letters}
    </span>
  );
}

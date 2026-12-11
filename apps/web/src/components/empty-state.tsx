import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A centered placeholder for empty, unavailable, or not-yet-available content. The default is
 * a box (DESIGN.md "Boxes": surface, box corners, no border) that fills a whole page region;
 * `compact` is the quiet inline form for a filtered list or table with no matches (no frame,
 * tight padding, `description` optional). The icon sits in a neutral raised-surface square.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
  headingLevel = 3,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  compact?: boolean;
  /** The title's level: 2 where the state is the page's only content under its h1. */
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "px-6 py-8" : "rounded-box bg-card px-6 py-16 text-card-foreground",
      )}
    >
      <div
        className={cn(
          "rounded-tile bg-muted text-muted-foreground",
          compact ? "mb-2 p-2" : "mb-4 p-3",
        )}
      >
        <Icon className={compact ? "size-5" : "size-6"} />
      </div>
      {/* The compact form sits inside a card or list with no heading of its own, so it is a
          paragraph: an <h3> there would add a stray level to heading navigation. */}
      {compact ? (
        <p className="text-body font-medium">{title}</p>
      ) : (
        <Heading className="text-body font-medium">{title}</Heading>
      )}
      {description && (
        <p className="mt-1 max-w-sm text-body-sm text-muted-foreground">{description}</p>
      )}
      {action && <div className={compact ? "mt-3" : "mt-5"}>{action}</div>}
    </div>
  );
}

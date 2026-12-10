import { ChevronRight, TriangleAlert } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/**
 * The phone menu of Settings, Accounts and Admin (below 760px the jump pills are not drawn):
 * a list of glanceable boxes, each opening a sub-page whose header is `PageHeader` with
 * `backHref` (the back target). `SettingsMenu` is the list, `MenuTile` one box: a title, a value
 * line, an optional status line (with the alert mark when it needs attention) and a chevron.
 */
export function SettingsMenu({
  label,
  className,
  children,
}: {
  /** Accessible name of the list (required: an unnamed second `nav` is ambiguous). */
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <nav aria-label={label} className={cn("grid gap-3", className)}>
      {children}
    </nav>
  );
}

type MenuTileProps = {
  href: string;
  title: string;
  /** The tile's main line, e.g. "EUR · English · Dark". */
  value?: React.ReactNode;
  className?: string;
} & (
  | {
      /** A short status line, e.g. "2 need attention" or "All jobs on time". */
      status?: React.ReactNode;
      alert?: false;
    }
  | {
      /** The alert mark is decorative: the status line says what needs attention, so an
       *  alert always comes with one. */
      status: React.ReactNode;
      /** Mark the status line as needing attention (the alert icon, no colour). */
      alert: true;
    }
);

/** The box a menu entry is drawn in. */
const TILE =
  "min-h-hit rounded-box bg-card p-3.5 text-card-foreground transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring tab:p-[1.125rem]";

/** An action in the phone menu's boxes (not a destination, so no chevron): one centred line. */
export function MenuAction({
  icon,
  onClick,
  children,
}: {
  icon: React.ReactNode;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        TILE,
        "flex w-full cursor-pointer items-center justify-center gap-2 text-body font-medium [&>svg]:size-5 [&>svg]:shrink-0",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

export function MenuTile({ href, title, value, status, alert = false, className }: MenuTileProps) {
  return (
    <Link
      href={href}
      className={cn(TILE, "relative grid content-start gap-1 pr-14 tab:pr-14", className)}
    >
      <h2 className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
        {title}
      </h2>
      {value && <span className="text-body font-medium">{value}</span>}
      {status && (
        <span className="flex items-center gap-1.5 text-body-sm text-muted-foreground">
          {alert && <TriangleAlert className="size-4 shrink-0 text-foreground" aria-hidden />}
          <span className="min-w-0">{status}</span>
        </span>
      )}
      <ChevronRight
        className="absolute right-3.5 top-3.5 size-5 text-muted-foreground tab:right-[1.125rem] tab:top-[1.125rem]"
        aria-hidden
      />
    </Link>
  );
}

import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import { ScopeLink } from "@/components/scope-link";
import { TrendChip, type TrendTone } from "@/components/reports/trend-chip";
import { MiniSplitBar, type MiniSplitBarSegment } from "@/components/reports/mini-split-bar";
import { ResponsiveMoney } from "@/components/ui/responsive-money";

/**
 * One report in the Reports box: a row that is a single link to the report's page. On a phone the
 * row stacks: title with its trend, the headline figure and caption, the split bar, then the
 * metrics. From a 52rem box the same parts sit in four columns (title, figure, bar and metrics,
 * the chevron), so the reports read as one statement instead of a row of identical cards.
 * Server-renderable: the row is a `<Link>`, not an `onOpen` closure.
 */
export function ReportCard({
  icon: Icon,
  title,
  trend,
  value,
  valueCompact,
  caption,
  splitBar,
  metrics,
  href,
  openLabel,
  gain,
}: {
  icon: LucideIcon;
  title: string;
  trend?: { label: string; tone: TrendTone; arrow?: boolean };
  value: string;
  /** Compact form of `value` shown below the `sm` breakpoint so a large figure never needs an ellipsis. */
  valueCompact?: string;
  caption: string;
  splitBar?: MiniSplitBarSegment[];
  metrics: Array<{ label: string; value: string; color?: string }>;
  href: string;
  openLabel: string;
  /** A labelled gain figure (`GainFigure`) shown under the caption — present on cards whose
   *  headline value has a gain against a stated basis (audit G2). Plain text, so it is safe
   *  inside the card's link. */
  gain?: React.ReactNode;
}) {
  return (
    <li className="min-w-0 border-t border-line first:border-t-0">
      <ScopeLink
        href={href}
        className="group grid min-w-0 gap-x-6 gap-y-3 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring @[52rem]:grid-cols-[minmax(0,17rem)_minmax(0,15rem)_minmax(0,1fr)_auto] @[52rem]:items-center"
      >
        {/* Title and trend. `flex-none` keeps the title whole; a long trend label wraps below. */}
        <div className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-2 @[52rem]:grid @[52rem]:grid-cols-[minmax(0,1fr)] @[52rem]:justify-items-start">
          <span className="flex max-w-full flex-none items-center gap-2 break-words text-body font-medium">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground">
              <Icon className="size-4" strokeWidth={1.9} aria-hidden />
            </span>
            <span>{title}</span>
          </span>
          <ChevronRight
            aria-hidden
            className="ml-auto size-5 shrink-0 text-muted-foreground @[52rem]:hidden"
          />
          {/* On a phone the trend gets its own line under the title, so a long label never pushes
              the chevron off the title row. */}
          {trend && (
            <span className="min-w-0 max-w-full basis-full @[52rem]:basis-auto">
              <TrendChip label={trend.label} tone={trend.tone} arrow={trend.arrow} />
            </span>
          )}
        </div>

        <div className="grid min-w-0 gap-0.5">
          <p className="tabular text-display font-light">
            <ResponsiveMoney full={value} compact={valueCompact} />
          </p>
          <p className="truncate text-body-sm text-muted-foreground">{caption}</p>
          {gain && <div className="mt-1">{gain}</div>}
        </div>

        <div className="grid min-w-0 gap-3">
          {splitBar && splitBar.length > 0 && <MiniSplitBar segments={splitBar} />}
          {metrics.length > 0 && (
            <dl className="flex min-w-0 flex-wrap gap-x-6 gap-y-2">
              {metrics.map((m, i) => (
                <div key={i} className="min-w-0">
                  <dt className="text-body-sm text-muted-foreground">{m.label}</dt>
                  <dd
                    className="tabular whitespace-nowrap text-body font-medium"
                    style={m.color ? { color: m.color } : undefined}
                  >
                    {m.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        <span
          title={openLabel}
          className="hidden items-center text-muted-foreground group-hover:text-foreground @[52rem]:flex"
        >
          <ChevronRight className="size-5" aria-hidden />
        </span>
      </ScopeLink>
    </li>
  );
}

/** The Reports box: one surface holding a row per report (no heading: the page title names it). */
export function ReportsBox({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section
      aria-label={label}
      className="@container rounded-box bg-card px-3.5 text-card-foreground tab:px-[1.125rem]"
    >
      <ul className="grid">{children}</ul>
    </section>
  );
}

import * as React from "react";
import { BentoBox } from "@/components/holdings/bento-box";
import { cn } from "@/lib/utils";

/**
 * The layout slots of a report page, in page order (STRUCTURE-reports round 6, "One skeleton"):
 *
 * 1. `ReportStrip`: the headline strip, one lead figure and one to four supporting figures.
 * 2. `ReportLeadBox`: the one chart or table that answers the page's question.
 * 3. `ReportBreakdowns` of `ReportBreakdown`s: smaller boxes in the quiet secondary style.
 * 4. `ReportLedger`: the full-width list, always last.
 *
 * Layout only: no data logic and no colour decisions (the page formats and tones its own values
 * with `lib/reports/report-colour.ts`). Place the lead box and breakdowns in a
 * `SettingsColumns` main column, context and small forms in its side column, and the strip and
 * ledger full width.
 */

export interface ReportFigure {
  /** Stable key for the list. */
  key: string;
  label: string;
  /** The formatted, already-toned figure. */
  value: React.ReactNode;
  /** A muted line under the figure ("all time", "7 of 9 closed"). */
  sub?: React.ReactNode;
  /** On phones (below 760px) take the full row instead of sharing it two across. */
  wide?: boolean;
}

/** One to five supporting figures beside the lead: the strip holds 2 to 6 in all (Tax's lead
 *  box carries five). */
export type SupportingFigures =
  | [ReportFigure]
  | [ReportFigure, ReportFigure]
  | [ReportFigure, ReportFigure, ReportFigure]
  | [ReportFigure, ReportFigure, ReportFigure, ReportFigure]
  | [ReportFigure, ReportFigure, ReportFigure, ReportFigure, ReportFigure];

/** 760–1199px columns per supporting count: three across, two for one, two or four figures
 *  (five: three, then two). */
const STRIP_TAB_COLS: Record<SupportingFigures["length"], string> = {
  1: "tab:grid-cols-2",
  2: "tab:grid-cols-2",
  3: "tab:grid-cols-3",
  4: "tab:grid-cols-2",
  5: "tab:grid-cols-3",
};

/** Desktop columns per supporting count: the lead takes two shares, each figure one. */
const STRIP_COLS: Record<SupportingFigures["length"], string> = {
  1: "desk:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]",
  2: "desk:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))]",
  3: "desk:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]",
  4: "desk:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]",
  5: "desk:grid-cols-[minmax(0,2fr)_repeat(5,minmax(0,1fr))]",
};

/**
 * The headline strip: one box, the lead figure (hero size) and its neighbours in a row.
 * Desktop (1200px up): one row, a hairline before each supporting figure. 760 to 1199px: the
 * lead on its own row, then three figures in one row, or two rows of two (four figures never
 * leave one alone on a row). Phones: the lead full width, the rest two across, each under a
 * hairline.
 */
export function ReportStrip({
  label,
  lead,
  figures,
  stacked = false,
  className,
}: {
  /** Accessible name of the strip ("Realized P&L at a glance"). */
  label: string;
  lead: ReportFigure;
  figures: SupportingFigures;
  /** Keep the 760–1199px layout (the lead on its own row) at every width: for figures too long
   *  to share one row, such as rupiah amounts in Tax's Indonesian lead box. */
  stacked?: boolean;
  className?: string;
}) {
  return (
    <section
      aria-label={label}
      data-slot="report-strip"
      className={cn(
        "grid min-w-0 grid-cols-2 items-start gap-x-4 gap-y-3 rounded-box bg-card p-3.5 text-card-foreground tab:gap-x-6 tab:p-[1.125rem]",
        STRIP_TAB_COLS[figures.length],
        !stacked && STRIP_COLS[figures.length],
        className,
      )}
    >
      <div
        data-slot="report-strip-lead"
        className={cn("col-span-full grid min-w-0 gap-1", !stacked && "desk:col-span-1")}
      >
        <span className="text-body-sm text-muted-foreground">{lead.label}</span>
        <div className="tabular text-hero font-light">{lead.value}</div>
        {lead.sub && <span className="text-body-sm text-muted-foreground">{lead.sub}</span>}
      </div>
      {figures.map((f) => (
        <div
          key={f.key}
          data-slot="report-strip-figure"
          className={cn(
            "grid min-w-0 gap-0.5 border-t border-line pt-2.5",
            f.wide && "max-tab:col-span-full",
            !stacked && "desk:border-l desk:border-t-0 desk:pl-4 desk:pt-0",
          )}
        >
          <span className="text-body-sm text-muted-foreground">{f.label}</span>
          <div className="tabular text-xl font-medium">{f.value}</div>
          {f.sub && <span className="text-body-sm text-muted-foreground">{f.sub}</span>}
        </div>
      ))}
    </section>
  );
}

/** The page's main element: a full box with a title, an optional line under it and an aside
 *  (a legend or a control) on the right. */
export function ReportLeadBox({
  title,
  description,
  aside,
  id,
  className,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  aside?: React.ReactNode;
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <BentoBox title={title} aside={aside} id={id} wrapTitle className={className}>
      {description && <p className="-mt-2 text-body-sm text-muted-foreground">{description}</p>}
      {children}
    </BentoBox>
  );
}

/** The grid the breakdowns sit in: two across from 760px, one per row on phones. */
export function ReportBreakdowns({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-slot="report-breakdowns"
      className={cn("grid min-w-0 items-start gap-3 tab:grid-cols-2", className)}
    >
      {children}
    </div>
  );
}

/** One breakdown: the quiet secondary box (hairline, no fill), as the Settings side boxes. */
export function ReportBreakdown({
  title,
  aside,
  id,
  className,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <BentoBox title={title} aside={aside} id={id} tone="side" wrapTitle className={className}>
      {children}
    </BentoBox>
  );
}

/** The full-width list at the end of the page (payments, trades, documents). Its toolbar
 *  (filters, search) goes in `toolbar`, between the heading and the rows. */
export function ReportLedger({
  title,
  aside,
  toolbar,
  id,
  className,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  toolbar?: React.ReactNode;
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <BentoBox title={title} aside={aside} id={id} wrapTitle className={className}>
      {toolbar && <div className="flex min-w-0 flex-wrap items-center gap-2">{toolbar}</div>}
      {children}
    </BentoBox>
  );
}

import { BentoBox } from "@/components/holdings/bento-box";
import { ChevronDown, ChevronsUpDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SortDir } from "@/lib/table-sort";

/**
 * The Tax page's tables (DESIGN.md "Boxes": rows divided by a 1px line). From 760px a plain
 * table with label-style column headings. Below it every row restacks, so nothing scrolls
 * sideways: the first cell and the row's headline figure share the first line, and the other
 * figures follow as "Label value" pairs on the next. The column headings (and so sorting) are
 * desktop-only on a phone.
 *
 * The table elements carry their roles explicitly: on a phone their `display` is changed, which
 * makes some browsers drop the implicit table semantics.
 */
export function TaxTable({
  caption,
  widths,
  className,
  children,
}: {
  /** The table's accessible name, localized. */
  caption: string;
  /** Column widths from 760px (`undefined` takes the rest), one per column. */
  widths: readonly (string | undefined)[];
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <table
      role="table"
      aria-label={caption}
      className={cn("w-full border-collapse text-body max-tab:block tab:table-fixed", className)}
    >
      <colgroup className="max-tab:hidden">
        {widths.map((w, i) => (
          <col key={i} style={w ? { width: w } : undefined} />
        ))}
      </colgroup>
      {children}
    </table>
  );
}

export function TaxHead({ children }: { children: React.ReactNode }) {
  return (
    <thead role="rowgroup" className="max-tab:hidden">
      <tr role="row">{children}</tr>
    </thead>
  );
}

export function TaxBody({ children }: { children: React.ReactNode }) {
  return (
    <tbody role="rowgroup" className="max-tab:block">
      {children}
    </tbody>
  );
}

export function TaxFoot({ children }: { children: React.ReactNode }) {
  return (
    <tfoot role="rowgroup" className="max-tab:block">
      {children}
    </tfoot>
  );
}

const ROW_KIND = {
  body: "",
  /** A FIFO lot under its expanded disposal: muted, smaller, indented. */
  sub: "text-body-sm text-muted-foreground max-tab:pl-4 tab:[&>td:first-child]:pl-7",
  /** The totals row: a stronger line above, medium weight. */
  total: "border-line-strong font-medium",
} as const;

export function TaxRow({
  kind = "body",
  className,
  children,
  ...props
}: React.ComponentProps<"tr"> & { kind?: keyof typeof ROW_KIND }) {
  return (
    <tr
      role="row"
      className={cn(
        "border-t border-line max-tab:flex max-tab:flex-wrap max-tab:items-baseline max-tab:gap-x-2.5 max-tab:gap-y-0.5 max-tab:px-1 max-tab:py-2.5",
        ROW_KIND[kind],
        className,
      )}
      {...props}
    >
      {children}
    </tr>
  );
}

const CELL = "align-middle tab:h-hit tab:py-1.5 tab:pr-1 tab:pl-4 tab:first:pl-1";

/** The row's first cell (what the row is): left on both layouts, first on a phone. */
export function TaxLeadCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      role="rowheader"
      className={cn(CELL, "min-w-0 max-tab:order-1 max-tab:flex-1", className)}
      {...props}
    />
  );
}

/**
 * The row's headline figure: the last column from 760px, right of the first cell on a phone.
 * A line break follows it on a phone, so the remaining cells start the second line.
 */
export function TaxMainCell({ className, children, ...props }: React.ComponentProps<"td">) {
  return (
    <>
      <td
        role="cell"
        className={cn(
          CELL,
          "tabular text-right max-tab:order-2 max-tab:ml-auto max-tab:whitespace-nowrap",
          className,
        )}
        {...props}
      >
        {children}
      </td>
      <td aria-hidden className="hidden max-tab:order-3 max-tab:block max-tab:basis-full" />
    </>
  );
}

/**
 * Any other cell. On a phone it sits on the second line, muted and small, after its column's
 * label ("Gross €19.92"); an empty one is left out there.
 */
export function TaxCell({
  label,
  numeric = false,
  empty = false,
  className,
  children,
  ...props
}: React.ComponentProps<"td"> & {
  /** The column heading, printed before the value on a phone. */
  label?: string;
  numeric?: boolean;
  /** Nothing to show (e.g. the Type cell of a totals row): hidden on a phone. */
  empty?: boolean;
}) {
  return (
    <td
      role="cell"
      className={cn(
        CELL,
        "max-tab:order-4 max-tab:text-body-sm max-tab:text-muted-foreground",
        numeric && "tabular tab:text-right tab:whitespace-nowrap",
        empty && "max-tab:hidden",
        className,
      )}
      {...props}
    >
      {label && !empty && <span className="tab:hidden">{label} </span>}
      {children}
    </td>
  );
}

const HEAD =
  "h-9 pr-1 pl-4 first:pl-1 align-bottom pb-1.5 text-body-sm font-semibold uppercase tracking-label text-muted-foreground";

/** A column heading, sortable when `sort` is given. */
export function TaxTh({
  colKey,
  sort,
  align = "start",
  children,
}: {
  colKey: string;
  sort?: { sortKey: string | null; sortDir: SortDir; toggle: (key: string) => void };
  align?: "start" | "end";
  children: React.ReactNode;
}) {
  const active = sort?.sortKey === colKey;
  return (
    <th
      role="columnheader"
      scope="col"
      aria-sort={
        sort ? (active ? (sort.sortDir === "asc" ? "ascending" : "descending") : "none") : undefined
      }
      className={cn(HEAD, align === "end" ? "text-right" : "text-left")}
    >
      {sort ? (
        <button
          type="button"
          onClick={() => sort.toggle(colKey)}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1 uppercase tracking-label hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            active && "text-foreground",
          )}
        >
          {children}
          {active ? (
            sort.sortDir === "asc" ? (
              <ChevronUp aria-hidden className="size-3 shrink-0" />
            ) : (
              <ChevronDown aria-hidden className="size-3 shrink-0" />
            )
          ) : (
            <ChevronsUpDown aria-hidden className="size-3 shrink-0 opacity-60" />
          )}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

/** A muted note under a table or a box: a 1px line above (the sketch's `.note`). */
export function TaxNote({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <p className={cn("border-t border-line pt-2.5 text-body-sm text-muted-foreground", className)}>
      {children}
    </p>
  );
}

/** The empty state inside a box ("No disposals in 2026."): a raised panel. */
export function TaxEmpty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-strip bg-muted px-4 py-4 text-center text-body-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** A Tax page box: a bento box whose heading wraps (the Indonesian titles are long). */
export function TaxBox(props: React.ComponentProps<typeof BentoBox>) {
  return <BentoBox wrapTitle {...props} />;
}

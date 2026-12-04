import { cn } from "@/lib/utils";

export interface KvRow {
  key: string;
  label: React.ReactNode;
  value: React.ReactNode;
  /** A muted line under the value (a date range, a basis). */
  sub?: React.ReactNode;
  /** Classes for the value (a tone). */
  valueClassName?: string;
}

/**
 * The figure rows of an Insights box: label left, value right with an optional muted line under
 * it, rows divided by a 1px line (DESIGN.md "Boxes"). A description list, so a screen reader
 * pairs each label with its value.
 */
export function KvRows({ rows, className }: { rows: readonly KvRow[]; className?: string }) {
  if (rows.length === 0) return null;
  return (
    <dl className={cn("grid", className)}>
      {rows.map((r) => (
        <div
          key={r.key}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-t border-line py-2"
        >
          <dt className="min-w-0 text-body-sm text-muted-foreground">{r.label}</dt>
          <dd className="tabular text-right">
            <span className={cn("block whitespace-nowrap text-body font-medium", r.valueClassName)}>
              {r.value}
            </span>
            {r.sub && <span className="block text-body-sm text-muted-foreground">{r.sub}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A small explanatory paragraph at the foot of a box, above a 1px line. */
export function BoxNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-auto border-t border-line pt-3 text-body-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** A figure with its label above it (the risk ratios, the concentration trend). */
export function Figure({
  label,
  value,
  sub,
  className,
  valueClassName,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  className?: string;
  valueClassName?: string;
}) {
  return (
    <div className={cn("grid min-w-0 content-start gap-0.5", className)}>
      <span className="text-body-sm text-muted-foreground">{label}</span>
      <span className={cn("tabular text-body font-medium", valueClassName)}>{value}</span>
      {sub && <span className="text-body-sm text-muted-foreground">{sub}</span>}
    </div>
  );
}

import { cn } from "@/lib/utils";

/** A key-value row divided by a line: label left, value (and a muted note) right. */
export function KvRow({
  label,
  children,
  note,
  className,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  note?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-10 items-baseline justify-between gap-3 border-t border-line py-2",
        className,
      )}
    >
      <dt className="shrink-0 text-body-sm text-muted-foreground">{label}</dt>
      <dd className="tabular min-w-0 text-right font-medium">
        {children}
        {note != null && (
          <span className="block text-body-sm font-normal text-muted-foreground">{note}</span>
        )}
      </dd>
    </div>
  );
}

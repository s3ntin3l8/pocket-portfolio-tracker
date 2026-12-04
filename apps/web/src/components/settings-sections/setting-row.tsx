import { cn } from "@/lib/utils";

/**
 * One setting inside a Settings box: a muted label above its control, rows divided by the box's
 * 1px line (DESIGN.md "Boxes"). `first` drops the top padding of the box's first row, so the row
 * sits right under the box heading.
 */
export function SettingRow({
  label,
  first = false,
  className,
  children,
}: {
  label: React.ReactNode;
  first?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("grid gap-2 pb-3", first ? "pt-0" : "pt-3", className)}>
      <p className="text-body-sm text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

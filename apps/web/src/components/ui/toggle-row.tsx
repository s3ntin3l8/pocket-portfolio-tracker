"use client";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

export function ToggleRow({
  label,
  hint,
  checked,
  onCheckedChange,
  id,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  id?: string;
}) {
  return (
    <div className="flex min-h-hit items-center justify-between gap-4">
      <div className="min-w-0 space-y-0.5">
        <Label htmlFor={id} id={id ? `${id}-label` : undefined}>
          {label}
        </Label>
        {hint && <p className="text-body-sm text-muted-foreground">{hint}</p>}
      </div>
      {/* Named by its label through `htmlFor`; `aria-labelledby` makes that explicit for tools
          that only read ARIA. A 44px box on touch screens; it draws the same 20px track. */}
      <Switch
        id={id}
        className="pointer-coarse:h-hit"
        aria-labelledby={id ? `${id}-label` : undefined}
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}

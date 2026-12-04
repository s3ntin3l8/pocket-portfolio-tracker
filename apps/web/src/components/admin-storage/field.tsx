"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SourceBadge } from "./source-badge";

/** A labeled inset text input with a source badge (design: `bg-background` field inset
 *  into the storage card's `bg-card`). The redesign has one typeface (Jost, no mono face), so
 *  the fields the old design set in monospace (folder path, access key) are `tabular` instead:
 *  tabular figures keep their characters aligned. Plain fields (endpoint, region, bucket) aren't. */
export function Field({
  label,
  value,
  placeholder,
  source,
  type = "text",
  tabular = false,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  source: "db" | "env";
  type?: "text" | "number";
  tabular?: boolean;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1 px-0.5">
        <label htmlFor={id} className="text-body-sm font-medium text-muted-foreground">
          {label}
        </label>
        <SourceBadge source={source} />
      </div>
      <Input
        id={id}
        type={type}
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn(tabular && "tabular")}
      />
    </div>
  );
}

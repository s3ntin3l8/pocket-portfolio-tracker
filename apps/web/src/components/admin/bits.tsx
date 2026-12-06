"use client";

import type * as React from "react";
import { useTranslations } from "next-intl";
import { InfoTip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * A status chip: a neutral outline. A state that needs the admin (failed, late) marks only its
 * icon in the loss colour, never a fill (DESIGN.md: no status colours).
 */
export function StatusChip({
  icon,
  tone = "neutral",
  children,
  className,
}: {
  icon?: React.ReactNode;
  tone?: "neutral" | "alert";
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-pill px-2.5 text-body-sm shadow-[inset_0_0_0_1px_var(--line-strong)] [&_svg]:size-3.5 [&_svg]:shrink-0",
        tone === "alert"
          ? "font-semibold text-foreground [&_svg]:text-destructive"
          : "text-muted-foreground",
        className,
      )}
    >
      {icon}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Where a value comes from: "DB" (set here, overrides the environment) or "env". */
export function SourceTag({ source }: { source: "db" | "env" }) {
  const t = useTranslations("Admin");
  return (
    <InfoTip label={source === "db" ? t("storageFromDbHint") : t("storageFromEnvHint")} focusable>
      <span className="rounded-pill px-1.5 text-micro font-semibold uppercase tracking-label text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
        {source === "db" ? t("storageFromDb") : t("storageFromEnv")}
      </span>
    </InfoTip>
  );
}

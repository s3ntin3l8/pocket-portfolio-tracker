"use client";

import { useTranslations } from "next-intl";
import { InfoTip } from "@/components/ui/tooltip";

export function SourceBadge({ source }: { source: "db" | "env" }) {
  const t = useTranslations("Admin");
  return (
    <InfoTip label={source === "db" ? t("storageFromDbHint") : t("storageFromEnvHint")} focusable>
      <span className="ml-1 rounded-pill px-1.5 text-micro font-semibold uppercase tracking-label text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
        {source === "db" ? t("storageFromDb") : t("storageFromEnv")}
      </span>
    </InfoTip>
  );
}

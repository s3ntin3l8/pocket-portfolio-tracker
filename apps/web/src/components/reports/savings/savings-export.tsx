"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { showSaveToast } from "@/components/ui/save-toast";
import { useApiClient } from "@/lib/api";

export function SavingsExport(scope: { portfolioId?: string; holderId?: string }) {
  const api = useApiClient();
  const t = useTranslations("Savings");
  const [pending, setPending] = useState(false);

  async function download() {
    setPending(true);
    try {
      const blob = await api.exportContributionsCsv(scope);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      try {
        anchor.href = url;
        anchor.download = "contributions.csv";
        document.body.appendChild(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        URL.revokeObjectURL(url);
      }
    } catch {
      showSaveToast({ message: t("exportFailed"), tone: "failure" });
    } finally {
      setPending(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      aria-label={t("exportCsv")}
      className="shrink-0 max-tab:size-hit max-tab:p-0"
      onClick={download}
      disabled={pending}
    >
      <Download aria-hidden />
      <span className="hidden tab:inline">{t("exportCsv")}</span>
    </Button>
  );
}

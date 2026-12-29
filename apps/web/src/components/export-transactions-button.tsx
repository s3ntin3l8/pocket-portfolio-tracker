"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import type { ApiClient } from "@portfolio/api-client";
import { InfoTip } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { showSaveToast } from "@/components/ui/save-toast";
import { useApiClient } from "@/lib/api";

export type TransactionsExportFilters = NonNullable<
  Parameters<ApiClient["exportTransactionsCsv"]>[0]
>;

/**
 * Downloads the server's CSV export (docs/transactions-export.md): every transaction the ledger
 * lists for `filters`, not only the rows loaded on the page.
 */
export function ExportTransactionsButton({
  filters,
  label,
  disabled = false,
  iconOnly = false,
  className,
}: {
  filters: TransactionsExportFilters;
  label: string;
  /** The list is empty for these filters. */
  disabled?: boolean;
  /** Render as a plain icon button; `label` stays the accessible name + native tooltip. */
  iconOnly?: boolean;
  className?: string;
}) {
  const api = useApiClient();
  const t = useTranslations("Transactions");
  const tToast = useTranslations("SaveToast");
  const [loading, setLoading] = useState(false);

  async function handleExport() {
    setLoading(true);
    try {
      const blob = await api.exportTransactionsCsv(filters);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `transactions-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      showSaveToast({
        message: t("exportCsvFailed"),
        tone: "failure",
        action: { label: tToast("retry"), onAction: () => void handleExport() },
      });
    } finally {
      setLoading(false);
    }
  }

  if (iconOnly) {
    return (
      <InfoTip label={label}>
        <Button
          variant="outline"
          size="icon"
          onClick={handleExport}
          disabled={disabled || loading}
          aria-label={label}
          className={className}
        >
          <Download className="size-4" />
        </Button>
      </InfoTip>
    );
  }

  return (
    <Button
      variant="outline"
      onClick={handleExport}
      disabled={disabled || loading}
      className={className}
    >
      <Download className="size-4" />
      {label}
    </Button>
  );
}

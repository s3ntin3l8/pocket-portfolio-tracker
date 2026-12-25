"use client";

import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { showSaveToast } from "@/components/ui/save-toast";
import { goldErrorMessage } from "./gold-errors";
import { refreshFromDetail } from "@/components/reports/frame/report-detail";

/**
 * Per-installment ⋯ menu: skip an unpaid installment, or restore a skipped one. A skip ends with
 * the shared save toast "Installment skipped" and its Undo (which restores it); a restore with
 * "Installment restored".
 */
export function GoldInstallmentMenu({
  portfolioId,
  loanId,
  n,
  skipped,
}: {
  portfolioId: string;
  loanId: string;
  n: number;
  skipped: boolean;
}) {
  const t = useTranslations("GoldReport");
  const tToast = useTranslations("SaveToast");
  const router = useRouter();
  const api = useApiClient();
  const [busy, setBusy] = useState(false);

  async function run(skip: boolean) {
    setBusy(true);
    try {
      if (skip) await api.skipInstallment(portfolioId, loanId, n);
      else await api.unskipInstallment(portfolioId, loanId, n);
      refreshFromDetail(router);
      showSaveToast(
        skip
          ? {
              message: t("skipped"),
              action: { label: tToast("undo"), onAction: () => void run(false) },
            }
          : { message: t("unskipped") },
      );
    } catch (err) {
      showSaveToast({
        message: goldErrorMessage(err, t),
        tone: "failure",
        action: { label: tToast("retry"), onAction: () => void run(skip) },
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          aria-label={t("installmentActions", { n })}
          disabled={busy}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void run(!skipped)}>
          {skipped ? t("unskipAction") : t("skipAction")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

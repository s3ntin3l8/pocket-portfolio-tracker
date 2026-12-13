"use client";

import { useMemo, useState } from "react";
import { RecordCorporateActionForm } from "@/components/record-corporate-action-form";
import { useAddShell } from "@/components/add-flow/slots";
import type { ImportTargetPortfolio } from "@/components/import-flow/types";
import type { DepotCode } from "@/lib/holdings-map/depot-code";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";

/**
 * The "+" overlay's Event body (`?add=event`, STRUCTURE-add §D): the instrument event form on the
 * shell's slots, with the depot for a merger defaulting to the scope's. Recording closes the
 * overlay and refreshes the page behind it, which then shows the adjusted holdings.
 */
export function EventFlow({
  portfolios,
  defaultPortfolioId,
  isAdmin,
}: {
  /** The host's depot list; its rows also carry `depotCode` and `country` at runtime. */
  portfolios: (ImportTargetPortfolio & { depotCode?: DepotCode; country?: string | null })[];
  defaultPortfolioId: string;
  isAdmin: boolean;
}) {
  const api = useApiClient();
  const router = useRouter();
  const shell = useAddShell();
  const [selectedDepot, setPortfolioId] = useState<string | null>(null);
  const portfolioId =
    portfolios.find((p) => p.id === selectedDepot)?.id ??
    portfolios.find((p) => p.id === defaultPortfolioId)?.id ??
    portfolios[0]?.id ??
    "";
  const depotCodes = useMemo(() => {
    const out = new Map<string, DepotCode>();
    for (const p of portfolios) if (p.depotCode) out.set(p.id, p.depotCode);
    return out;
  }, [portfolios]);
  return (
    <RecordCorporateActionForm
      client={api}
      portfolioId={portfolioId}
      portfolios={portfolios}
      depotCodes={depotCodes}
      onPortfolioChange={setPortfolioId}
      stickyFooter
      isAdmin={isAdmin}
      onSuccess={() => {
        shell?.close();
        router.refresh();
      }}
    />
  );
}

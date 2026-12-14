"use client";

import { useMemo } from "react";
import {
  AddTransactionForm,
  type AddTransactionInitial,
  type DepotOption,
} from "@/components/add-transaction-form";
import type { PickablePortfolio } from "@/components/portfolio-picker";
import { depotCodesById, type CodedPortfolio } from "@/components/transactions-table/row-parts";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";

/**
 * Real-client wrapper for the standalone `/transactions/:id/edit` route: updates the
 * transaction, then returns to the list. Unlike `EditTransactionSheet` this is a real
 * page (its own header/back-link, from `edit/page.tsx`), not an overlay — no Dialog wrapper
 * needed, the page itself is already the chrome. The form's receipt sits under it.
 */
export function EditTransaction({
  portfolioId,
  portfolios,
  txId,
  initial,
}: {
  portfolioId: string;
  portfolios?: (PickablePortfolio & CodedPortfolio)[];
  txId: string;
  initial: AddTransactionInitial;
}) {
  const api = useApiClient();
  const router = useRouter();
  const depotOptions = useMemo<DepotOption[] | undefined>(() => {
    if (!portfolios) return undefined;
    const codes = depotCodesById(portfolios);
    return portfolios.map((p) => ({
      id: p.id,
      name: p.name,
      brokerage: p.brokerage,
      accountHolder: p.accountHolder,
      country: p.country,
      depotCode: codes.get(p.id),
    }));
  }, [portfolios]);
  return (
    <AddTransactionForm
      client={api}
      portfolioId={portfolioId}
      portfolios={depotOptions}
      transactionId={txId}
      initial={initial}
      onSuccess={() => {
        router.push("/transactions");
        router.refresh();
      }}
    />
  );
}

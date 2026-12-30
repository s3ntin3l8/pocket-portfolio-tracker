"use client";

import { useMemo } from "react";
import { AddTransactionForm, type AddTransactionInitial } from "@/components/add-transaction-form";
import type { PickablePortfolio } from "@/components/portfolio-picker";
import { useScopedHref } from "@/components/scope-link";
import { depotOptionsFor, type CodedPortfolio } from "@/components/transactions-table/row-parts";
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
  const scoped = useScopedHref();
  const depotOptions = useMemo(
    () => (portfolios ? depotOptionsFor(portfolios) : undefined),
    [portfolios],
  );
  return (
    <AddTransactionForm
      client={api}
      portfolioId={portfolioId}
      portfolios={depotOptions}
      transactionId={txId}
      initial={initial}
      onSuccess={() => {
        router.push(scoped("/transactions"));
        router.refresh();
      }}
    />
  );
}

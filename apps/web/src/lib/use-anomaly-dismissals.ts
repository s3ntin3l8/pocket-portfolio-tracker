"use client";

import { useState } from "react";
import { ApiError, type PortfolioAnomalyRef } from "@portfolio/api-client";
import { useTranslations } from "next-intl";
import { useSaveToast } from "@/components/ui/save-toast";
import { useRouter } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import { refreshWithShallowUrlParams } from "@/lib/url-state";

/** One anomaly behind a row, with the portfolio its dismissal is recorded on. */
export type DismissRef = PortfolioAnomalyRef & { portfolioId: string };

export interface DismissableRow {
  key: string;
  /** Empty when the anomaly can't be dismissed. */
  refs: DismissRef[];
  /** As the server reports it. */
  dismissed: boolean;
}

// The fingerprints are part of the identity, so an optimistic choice never carries over to a
// changed figure.
const rowId = (row: DismissableRow) => JSON.stringify([row.key, row.refs]);

/**
 * Dismiss and restore portfolio-level anomaly rows: applied at once, stored server-side, and
 * rolled back with the save toast's error (and Retry) when the write fails. A dismissal refused
 * because the figure moved gets a plain message instead: retrying the old figure can't succeed.
 */
export function useAnomalyDismissals<T extends DismissableRow>(rows: readonly T[]) {
  const api = useApiClient();
  const router = useRouter();
  const toast = useSaveToast();
  const t = useTranslations("Anomalies");
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map());

  // Once the server agrees, its answer is the truth again: a later change from another device
  // must not be masked by an old optimistic choice.
  const confirmed = rows.filter((row) => overrides.get(rowId(row)) === row.dismissed);
  if (confirmed.length > 0) {
    const next = new Map(overrides);
    for (const row of confirmed) next.delete(rowId(row));
    setOverrides(next);
  }

  const isDismissed = (row: T) => overrides.get(rowId(row)) ?? row.dismissed;

  async function save(targets: readonly T[], dismissed: boolean): Promise<void> {
    setOverrides((prev) => {
      const next = new Map(prev);
      for (const row of targets) next.set(rowId(row), dismissed);
      return next;
    });
    const byPortfolio = new Map<string, PortfolioAnomalyRef[]>();
    for (const { portfolioId, code, fingerprint } of targets.flatMap((row) => row.refs)) {
      byPortfolio.set(portfolioId, [
        ...(byPortfolio.get(portfolioId) ?? []),
        { code, fingerprint },
      ]);
    }
    try {
      await Promise.all(
        [...byPortfolio].map(([portfolioId, items]) =>
          dismissed
            ? api.dismissPortfolioAnomalies(portfolioId, items)
            : api.undismissPortfolioAnomalies(portfolioId, items),
        ),
      );
    } catch (err) {
      setOverrides((prev) => {
        const next = new Map(prev);
        for (const row of targets) next.delete(rowId(row));
        return next;
      });
      if (err instanceof ApiError && err.status === 409) toast.done(t("gapChanged"));
      else toast.failed(() => void save(targets, dismissed));
    }
    // Also after a failure: a refused dismissal usually means the figure has moved.
    refreshWithShallowUrlParams(router);
  }

  return {
    active: rows.filter((row) => !isDismissed(row)),
    dismissed: rows.filter(isDismissed),
    dismiss: (targets: readonly T[]) =>
      void save(
        targets.filter((row) => row.refs.length > 0),
        true,
      ),
    restore: (targets: readonly T[]) => void save(targets, false),
  };
}

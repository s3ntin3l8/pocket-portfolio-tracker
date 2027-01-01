"use client";

import { useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ImportRecord } from "@portfolio/api-client";
import { Link, useRouter } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import { announceImportChanged } from "@/lib/import-events";
import type { ScopeSelection } from "@/lib/portfolio-selection";
import { BentoBox } from "@/components/holdings/bento-box";
import { sourceMeta, type SourceTranslator } from "@/components/import-history/utils";
import type { PickablePortfolio } from "@/components/portfolio-picker";
import {
  DepotName,
  depotCodesById,
  type CodedPortfolio,
} from "@/components/transactions-table/row-parts";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Spinner } from "@/components/ui/spinner";
import { Collapsible } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

const COMPACT_LIMIT = 3;
const SYNC_PARSERS = new Set(["pytr", "ibkr"]);

export type WaitingPortfolio = PickablePortfolio & CodedPortfolio;

/**
 * Unconfirmed non-sync import drafts with at least one draft row visible under `scope`,
 * newest first. Broker-sync drafts (`pytr`, `ibkr`) already surface as draft rows in the
 * ledger, and a parse that read nothing (`count <= 0`) is dropped just like the import
 * flow's waiting list, so this list only holds non-empty drafts not in the ledger yet.
 */
export function filterWaitingImports(
  items: readonly ImportRecord[],
  scope: ScopeSelection,
  portfolios: readonly WaitingPortfolio[],
): ImportRecord[] {
  const holderIds =
    scope.kind === "holder"
      ? new Set(portfolios.filter((p) => p.accountHolderId === scope.holderId).map((p) => p.id))
      : null;

  return items
    .filter((imp) => {
      if (imp.status !== "draft") return false;
      if (imp.count <= 0) return false;
      if (SYNC_PARSERS.has(imp.parser)) return false;
      if (scope.kind === "portfolio") {
        return imp.portfolioId === null || imp.portfolioId === scope.portfolioId;
      }
      if (holderIds) {
        return imp.portfolioId === null || holderIds.has(imp.portfolioId);
      }
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * "Waiting for review" block at the top of Activity: unconfirmed import drafts that are not
 * rows in the ledger yet (AI proposals without a depot or with duplicates, and parsed files
 * left before confirming). Hidden when there are none in the current scope.
 */
export function WaitingImportsSection({
  items,
  scope = { kind: "all" },
  portfolios = [],
}: {
  items: ImportRecord[];
  scope?: ScopeSelection;
  portfolios?: WaitingPortfolio[];
}) {
  const t = useTranslations("Transactions.waitingReview");
  const ts = useTranslations("Transactions") as unknown as SourceTranslator;
  const locale = useLocale();
  const shortDf = useMemo(
    () => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }),
    [locale],
  );
  const api = useApiClient();
  const router = useRouter();

  const [expanded, setExpanded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const waiting = useMemo(
    () => filterWaitingImports(items, scope, portfolios),
    [items, scope, portfolios],
  );
  const byId = useMemo(() => new Map(portfolios.map((p) => [p.id, p])), [portfolios]);
  const codes = useMemo(() => depotCodesById(portfolios), [portfolios]);

  if (waiting.length === 0) return null;

  const compact = waiting.slice(0, COMPACT_LIMIT);
  const overflow = waiting.slice(COMPACT_LIMIT);

  async function onDiscard(id: string) {
    setBusyId(id);
    setActionError(null);
    try {
      await api.discardImport(id);
      announceImportChanged(id);
      setConfirmId(null);
      router.refresh();
    } catch {
      setActionError(t("actionError"));
    } finally {
      setBusyId(null);
    }
  }

  const renderItem = (imp: ImportRecord, isFirst: boolean, isLast: boolean) => {
    const isAi = imp.parser === "ai";
    const { sourceLabel } = sourceMeta(imp, ts);
    const title = isAi ? t("assistantTitle") : (imp.originalFilename ?? sourceLabel);
    const depot = imp.portfolioId ? byId.get(imp.portfolioId) : undefined;
    const busy = busyId === imp.id;
    const confirming = confirmId === imp.id;

    return (
      <li
        key={imp.id}
        className={cn(
          "flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between",
          isFirst && "pt-0",
          isLast && "pb-0",
        )}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-muted px-2.5 py-0.5 text-micro font-medium text-foreground">
              {isAi && <Sparkles className="size-3.5 shrink-0" aria-hidden />}
              {sourceLabel}
            </span>
            <span className="min-w-0 truncate text-body font-medium" title={title}>
              {title}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm text-muted-foreground">
            <span className="tabular">{t("drafts", { count: imp.count })}</span>
            <span aria-hidden>·</span>
            {imp.portfolioId === null ? (
              <span>{t("depotInReview")}</span>
            ) : depot ? (
              <DepotName name={depot.name} code={codes.get(depot.id)} />
            ) : null}
            {(imp.portfolioId === null || depot) && <span aria-hidden>·</span>}
            <span className="tabular whitespace-nowrap" suppressHydrationWarning>
              {shortDf.format(new Date(imp.createdAt))}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {confirming ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => onDiscard(imp.id)}
              >
                {busy && <Spinner size="xs" />}
                {t("discard")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setConfirmId(null)}
              >
                {t("cancel")}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="outline" asChild>
                <Link href={`/transactions/import/${imp.id}`}>{t("review")}</Link>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setConfirmId(imp.id)}
              >
                {t("discard")}
              </Button>
            </>
          )}
        </div>
      </li>
    );
  };

  return (
    <BentoBox
      data-testid="waiting-review"
      title={t("title")}
      aside={
        <span className="tabular text-body-sm font-medium text-muted-foreground">
          {waiting.length}
        </span>
      }
    >
      {actionError && <ErrorBanner>{actionError}</ErrorBanner>}
      <div>
        <ul className="divide-y divide-[var(--line)]">
          {compact.map((imp, i) =>
            renderItem(
              imp,
              i === 0,
              i === compact.length - 1 && (overflow.length === 0 || !expanded),
            ),
          )}
        </ul>
        {overflow.length > 0 && (
          <Collapsible open={expanded}>
            <ul className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
              {overflow.map((imp, i) => renderItem(imp, false, i === overflow.length - 1))}
            </ul>
          </Collapsible>
        )}
      </div>

      {waiting.length > COMPACT_LIMIT && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="self-start"
        >
          {expanded ? t("showFewer") : t("showAll", { count: waiting.length })}
        </Button>
      )}
    </BentoBox>
  );
}

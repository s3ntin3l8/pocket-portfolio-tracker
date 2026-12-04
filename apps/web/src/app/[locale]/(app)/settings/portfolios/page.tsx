import { DataState } from "@/components/data-state";
import { retryAfterOf } from "@/lib/data-status";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Briefcase, Plus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { PortfolioCardLink, PortfolioCardChevron } from "@/components/portfolio-card-link";
import { PortfolioSyncWatcher } from "@/components/portfolio-sync-watcher";
import { AccountHoldersManager } from "@/components/account-holders-manager";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { DepotCode } from "@/components/depot-code";
import { DepotOwnerLine } from "@/components/holdings/ranked-depots-box";
import { depotCode } from "@/lib/holdings-map/depot-code";
import { Link } from "@/i18n/navigation";
import {
  loadAccountHolders,
  loadPortfolios,
  loadTrConnection,
  loadIbkrConnection,
} from "@/lib/server-api";
import { formatMoney } from "@/lib/utils";

/**
 * The Settings "Portfolios & holders" section: the full portfolio manager (create / edit /
 * delete cards + the account-holders manager) rendered inline within the settings shell —
 * no read-only intermediate, no "Manage ›" hop. Reached from the settings rail/landing.
 */
export default async function SettingsPortfoliosPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Portfolios");
  const tf = await getTranslations("PortfolioForm");
  const te = await getTranslations("Empty");
  const ts = await getTranslations("Settings");
  const ttr = await getTranslations("TradeRepublic");
  const tibkr = await getTranslations("InteractiveBrokers");

  const [result, connection, ibkrConn, holders] = await Promise.all([
    loadPortfolios(),
    loadTrConnection(),
    loadIbkrConnection(),
    loadAccountHolders(),
  ]);

  // Depot codes are computed over the full portfolio list, so a depot has the same code here
  // as on every other page.
  const allPortfolios = result.portfolios.map((p) => p.portfolio);

  const trPortfolioId =
    connection !== null && connection.status !== "disconnected" ? connection.portfolioId : null;
  const ibkrPortfolioId =
    ibkrConn !== null && ibkrConn.status !== "disconnected" ? ibkrConn.portfolioId : null;

  return (
    <>
      <PageHeader title={ts("portfoliosLink")} backHref="/settings" />

      <div className="space-y-3">
        {result.status !== "ok" ? (
          <DataState status={result.status} retryAfter={retryAfterOf(result)} />
        ) : result.portfolios.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {result.portfolios.map(({ portfolio, netWorth }) => {
              const isTrBound = portfolio.id === trPortfolioId;
              const isTrConnected = isTrBound && connection?.status === "connected";
              const isIbkrBound = portfolio.id === ibkrPortfolioId;
              const isIbkrConnected = isIbkrBound && ibkrConn?.status === "connected";
              const isSyncing =
                (isTrBound && connection?.syncing) || (isIbkrBound && ibkrConn?.syncing);
              // A status the catalogue doesn't know yet must not render the key path
              // (or throw) — fall back to a real, translatable label (R4-F7).
              const statusLabel = isTrBound
                ? connection &&
                  (ttr.has(`status.${connection.status}`)
                    ? ttr(`status.${connection.status}`)
                    : ttr("statusOther"))
                : isIbkrBound
                  ? ibkrConn &&
                    (tibkr.has(`status.${ibkrConn.status}`)
                      ? tibkr(`status.${ibkrConn.status}`)
                      : tibkr("statusOther"))
                  : null;

              const flags: string[] = [];
              if (portfolio.cashCounted) flags.push(t("cashIn"));
              if (portfolio.documentRetention) flags.push(t("docsKept"));
              if (portfolio.taxAllowanceAnnual != null) {
                flags.push(`FSA €${Math.round(Number(portfolio.taxAllowanceAnnual))}`);
              }

              return (
                <div
                  key={portfolio.id}
                  className="relative flex flex-col rounded-box bg-card p-3.5 text-card-foreground transition-colors hover:bg-muted/40 tab:p-[1.125rem]"
                >
                  {/* Overlay link — the whole box opens the inline edit page (chevron
                      affordance, no `⋯` menu). */}
                  <PortfolioCardLink portfolioId={portfolio.id} name={portfolio.name} />
                  {/* Headless — keeps the SYNCING…/CONNECTED badge below auto-updating; the
                      manual "Sync now" trigger now lives on the edit page instead. */}
                  <PortfolioSyncWatcher
                    trSync={
                      isTrConnected ? { initialSyncing: connection?.syncing ?? false } : undefined
                    }
                    ibkrSync={
                      isIbkrConnected ? { initialSyncing: ibkrConn?.syncing ?? false } : undefined
                    }
                  />
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      {/* Logos in greyscale: colour is reserved for gain or loss and the
                          depot code (DESIGN.md "The Two Jobs Rule"). */}
                      <BrokerageIcon
                        brokerage={portfolio.brokerage}
                        className="rounded-tile grayscale"
                      />
                      <div className="min-w-0">
                        <p className="flex min-w-0 items-center gap-2">
                          <DepotCode code={depotCode(portfolio, allPortfolios)} />
                          <span className="truncate text-body font-medium">{portfolio.name}</span>
                        </p>
                        {/* Owner and country beside every depot code (DESIGN.md "The Blocks
                            Only Rule": the code never carries its meaning alone). */}
                        <p className="truncate text-body-sm text-muted-foreground">
                          <DepotOwnerLine
                            depot={{
                              accountHolder: portfolio.accountHolder ?? null,
                              country: portfolio.country ?? null,
                            }}
                          />
                        </p>
                      </div>
                    </div>
                    <PortfolioCardChevron />
                  </div>
                  {statusLabel && (
                    <div className="mt-3">
                      {/* Neutral status: a micro label in an inset outline (no colour). */}
                      <span className="inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-micro font-semibold uppercase tracking-label text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
                        {isSyncing && (
                          <span
                            aria-hidden
                            className="size-1.5 shrink-0 rounded-pill bg-foreground motion-safe:animate-pulse"
                          />
                        )}
                        {statusLabel}
                      </span>
                    </div>
                  )}
                  <p className="tabular mt-4 text-display font-light">
                    {formatMoney(Number(netWorth), portfolio.baseCurrency, locale)}
                  </p>
                  <p className="text-body-sm text-muted-foreground">{t("value")}</p>
                  {/* Footer flag strip — only rendered when at least one non-default flag is set */}
                  {flags.length > 0 && (
                    <>
                      {/* flex-1 pushes footer to the box bottom; min-h-2.5 keeps a minimum gap */}
                      <div className="min-h-2.5 flex-1" />
                      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-line pt-3">
                        {flags.map((flag) => (
                          <span key={flag} className="text-body-sm text-muted-foreground">
                            {flag}
                          </span>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}

            <Link
              href="/settings/portfolios/new"
              className="flex min-h-[170px] flex-col items-center justify-center gap-2 rounded-box p-[1.125rem] text-center text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="flex size-hit items-center justify-center rounded-pill bg-primary text-primary-foreground">
                <Plus aria-hidden className="size-5" />
              </span>
              <span className="text-body font-medium text-foreground">{tf("new")}</span>
              <span className="text-body-sm text-muted-foreground">{t("newPortfolioHint")}</span>
            </Link>
          </div>
        ) : (
          <EmptyState
            icon={Briefcase}
            title={te("noPortfolioTitle")}
            description={te("noPortfolioBody")}
            action={
              <Button asChild>
                <Link href="/settings/portfolios/new">
                  <Plus className="size-4" />
                  {tf("new")}
                </Link>
              </Button>
            }
          />
        )}

        {result.status === "ok" && <AccountHoldersManager holders={holders} />}
      </div>
    </>
  );
}

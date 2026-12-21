"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Download,
  MoreHorizontal,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import {
  DIALOG_SAFE_SIDES,
  DIALOG_SAFE_TOP,
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { InfoTip, Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TransactionSourcesSection } from "@/components/transaction-sources-section";
import { Link, useRouter } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import { cn, formatMoney, anomalyLabel, type AnomalyTranslator } from "@/lib/utils";
import { txAmount, txNetAmount, SOURCE_ICON } from "@/components/transactions-table";
import type { TxRow } from "@/components/transactions-table";
import type { PickablePortfolio } from "@/components/portfolio-picker";
import type { Anomaly } from "@portfolio/api-client";
import {
  TYPE_BADGE,
  DEFAULT_BADGE,
  SOURCE_PILL,
  DEFAULT_PILL,
} from "./transaction-detail-sheet/constants";
import {
  SectionHeading,
  HeroAmount,
  BreakdownCard,
  DetailsCard,
} from "./transaction-detail-sheet/cards";
import { OverflowMenuContent } from "./transaction-detail-sheet/overflow-menu";
import { useAfterDraftsChanged } from "@/lib/use-assistant-return-after-change";
import { useTransactionActions } from "./transaction-detail-sheet/action-hooks";
import { mergeTaxComponents } from "./transaction-detail-sheet/merge-tax-components";

// Footer actions: one-line labels, side by side where both fit, each growing from its label
// width. Where they do not (a 390px phone, the 480px desktop sheet with the longer ID labels) the
// row wraps and each button takes the full width, so a label never breaks or runs past the sheet
// edge (#1392). Each keeps the 44px pill height of the button.
const FOOTER_ROW = "mt-5 flex flex-wrap gap-2.5";
const FOOTER_BUTTON = "grow basis-auto";

interface TransactionDetailSheetProps {
  tx: TxRow | null;
  /** The worst-severity anomaly flagged on this transaction, if any. */
  anomaly?: Anomaly | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
  /** All of the user's portfolios — enables the "Reassign…" action (shown only when at
   *  least two exist). The reference has no inline row actions; single-row edit/delete/
   *  reassign/draft-resolve all live here, opened by clicking the row. */
  portfolios?: PickablePortfolio[];
  /** Open the edit sheet for this transaction. When provided, "Edit" opens a modal in
   *  place; without it, "Edit" falls back to navigating to the standalone edit page. */
  onEdit?: (tx: TxRow) => void;
  /** Queue this transaction for reassignment (opens the table's ReassignDialog). */
  onReassign?: (tx: TxRow) => void;
  /** Confirm/discard this transaction when it is a draft. */
  onResolve?: (tx: TxRow, action: "confirm" | "discard") => void;
  /** True while this row's draft is being confirmed/discarded (spinner + disable). */
  resolving?: boolean;
  /** Whether Back closes the dialog via a history marker. Pass `false` when the URL itself
   *  owns the open state (e.g. `?tx=<id>`). */
  backToClose?: boolean;
  /** The scope currency for the "≈ in" display. Defaults to IDR. */
  scopeCurrency?: string;
}

export function TransactionDetailSheet({
  tx,
  anomaly,
  open,
  onOpenChange,
  onDeleted,
  portfolios = [],
  onEdit,
  onReassign,
  onResolve,
  resolving = false,
  backToClose = true,
  scopeCurrency = "IDR",
}: TransactionDetailSheetProps) {
  const t = useTranslations("Transactions");
  const tt = useTranslations("TxType");
  const tm = useTranslations("Manage");
  const tA = useTranslations("A11y");
  const td = useTranslations("Manage.delete");
  const ta = useTranslations("Anomalies");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();
  const afterDraftsChanged = useAfterDraftsChanged();
  const [clientRate, setClientRate] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // The "⋯" tooltip is suppressed while its dropdown is open so the two popups never stack. The
  // tip keeps its own open state: a bare `open={!menuOpen}` would pin it open whenever the menu is closed.
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTipOpen, setMenuTipOpen] = useState(false);

  const { dismissing, deleting, statusBusy, dismissAnomaly, onDelete, downloadReceipt, setStatus } =
    useTransactionActions(api, router, tx, afterDraftsChanged);

  const resetConfirmDelete = () => setConfirmingDelete(false);
  const handleDelete = () => onDelete(onDeleted, onOpenChange, resetConfirmDelete);

  const m = (n: number, currency: string) => formatMoney(n, currency, locale);
  const df = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);
  const numFmt = useMemo(() => new Intl.NumberFormat(locale), [locale]);

  useEffect(() => {
    if (!tx) return;
    if (tx.displayRate != null && tx.displayRate !== "1") return;
    if (!tx.currency || !scopeCurrency || tx.currency === scopeCurrency) return;
    let cancelled = false;
    fetch(
      `/api/backend/fx-rate?from=${encodeURIComponent(tx.currency)}&to=${encodeURIComponent(scopeCurrency)}&date=${tx.executedAt.slice(0, 10)}`,
    )
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setClientRate(data.rate ?? null);
      })
      .catch(() => {
        if (!cancelled) setClientRate(null);
      });
    return () => {
      cancelled = true;
    };
  }, [tx, scopeCurrency]);

  if (!tx) return null;

  const amount = txAmount(tx);
  const netAmount = txNetAmount(tx);
  const effectiveDisplayRate =
    tx.displayRate != null && tx.displayRate !== "1" ? tx.displayRate : clientRate;
  const effectiveDisplayCurrency = tx.displayCurrency ?? scopeCurrency;
  const showApproxDisplay =
    effectiveDisplayRate != null &&
    effectiveDisplayCurrency != null &&
    effectiveDisplayCurrency !== tx.currency;
  const netAmountDisplay =
    showApproxDisplay && netAmount != null ? netAmount * Number(effectiveDisplayRate) : null;
  const qty = Number(tx.quantity);
  const badge = TYPE_BADGE[tx.type] ?? DEFAULT_BADGE;
  const BadgeIcon = badge.icon;
  const status = tx.status ?? "normal";
  const canReassign = portfolios.length > 1;
  const hasSources = (tx.sources?.length ?? 0) > 0;
  const taxComponentEntries = Object.entries(mergeTaxComponents(tx.sources ?? [])).filter(
    ([, v]) => v && Number(v) !== 0,
  );
  const showReceipt = tx.hasDocument && !tx.sources?.some((s) => s.hasDocument);
  const account = portfolios.find((p) => p.id === tx.portfolioId) ?? null;
  const accountName = account?.name ?? tx.portfolioName ?? null;

  const iconBtn =
    "flex size-[34px] shrink-0 items-center justify-center rounded-sm bg-card text-foreground shadow-hairline transition-colors hover:bg-secondary";

  const title = tx.instrument?.symbol ? `${tt(tx.type)} · ${tx.instrument.symbol}` : tt(tx.type);
  // v2 design: the header subtitle is "{date} · {portfolio}", not just the date.
  const subtitle = accountName
    ? `${df.format(new Date(tx.executedAt))} · ${accountName}`
    : df.format(new Date(tx.executedAt));

  const canSetStatus = status !== "draft";
  const hasOverflow = (canReassign && onReassign) || showReceipt || canSetStatus;

  const closeButton = (
    <button
      type="button"
      className={iconBtn}
      aria-label={tA("close")}
      onClick={() => onOpenChange(false)}
    >
      <X className="size-[18px]" strokeWidth={2.2} />
    </button>
  );

  const overflowMenu = hasOverflow && (
    <DropdownMenu modal={false} onOpenChange={setMenuOpen}>
      <Tooltip open={menuTipOpen && !menuOpen} onOpenChange={setMenuTipOpen}>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button type="button" className={iconBtn} aria-label={tm("actions")}>
              <MoreHorizontal className="size-[18px]" />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{tm("actions")}</TooltipContent>
      </Tooltip>
      <OverflowMenuContent
        tx={tx}
        canReassign={canReassign}
        showReceipt={showReceipt}
        canSetStatus={canSetStatus}
        statusLabel={status}
        statusBusy={statusBusy}
        onReassign={onReassign}
        onDownload={downloadReceipt}
        onSetStatus={setStatus}
      />
    </DropdownMenu>
  );

  const body = (
    <>
      <div className="px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-1.5">
        <HeroAmount
          netAmount={netAmount}
          currency={tx.currency}
          source={tx.source}
          isDraft={status === "draft"}
          showApproxDisplay={showApproxDisplay}
          netAmountDisplay={netAmountDisplay}
          effectiveDisplayCurrency={effectiveDisplayCurrency}
          m={m}
          locale={locale}
        />

        <SectionHeading>{t("breakdown")}</SectionHeading>
        <BreakdownCard
          type={tx.type}
          qty={qty}
          price={tx.price}
          currency={tx.currency}
          fees={tx.fees}
          tax={tx.tax}
          shares={tx.shares}
          sharesEstimated={tx.sharesEstimated}
          perShare={tx.perShare}
          nativeCurrency={tx.nativeCurrency}
          grossNative={tx.grossNative}
          amount={amount}
          netAmount={netAmount}
          m={m}
          t={t}
          numFmt={numFmt}
          locale={locale}
        />

        <SectionHeading>{t("details")}</SectionHeading>
        <DetailsCard
          executedAt={tx.executedAt}
          instrument={tx.instrument}
          currency={tx.currency}
          fxRate={tx.fxRate}
          source={tx.source}
          accountName={accountName}
          account={account}
          taxComponentEntries={taxComponentEntries}
          hasSources={hasSources}
          df={df}
          m={m}
        />

        {hasSources && (
          <div className="mt-5">
            <TransactionSourcesSection
              portfolioId={tx.portfolioId}
              txId={tx.id}
              sources={tx.sources!}
              hasFullTaxDetail={tx.hasFullTaxDetail ?? false}
              showTaxBreakdown={false}
            />
          </div>
        )}

        {hasSources && !tx.hasDocument && !tx.sources?.some((s) => s.hasDocument) && (
          <p className="mt-2 text-xs text-muted-foreground">{t("sourcesSection.notRetained")}</p>
        )}

        {/* v2 design: a "Source document" card — the whole-transaction receipt (no
            per-source attribution) gets the same visible card the per-source list does,
            rather than being buried in the overflow menu's "Download receipt" item. */}
        {showReceipt && (
          <div className="mt-5">
            <SectionHeading>{t("sourcesSection.documentTitle")}</SectionHeading>
            <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-3.5">
              <span
                className="flex size-[42px] shrink-0 items-center justify-center rounded-sm"
                style={{
                  background: (SOURCE_PILL[tx.source] ?? DEFAULT_PILL).bg,
                  color: (SOURCE_PILL[tx.source] ?? DEFAULT_PILL).fg,
                }}
              >
                {(() => {
                  const SourceIcon = SOURCE_ICON[tx.source] ?? null;
                  return SourceIcon && <SourceIcon className="size-5" strokeWidth={1.9} />;
                })()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-body-sm font-medium text-foreground">
                  {t.has(`sources.${tx.source}`) ? t(`sources.${tx.source}`) : t("sourcesOther")}
                </p>
                <p className="mt-0.5 text-xs font-medium text-text-2">
                  {t("sourcesSection.autoParsedRetained")}
                </p>
              </div>
              <InfoTip label={t("sourcesSection.download")}>
                <button
                  type="button"
                  aria-label={t("sourcesSection.download")}
                  onClick={() => void downloadReceipt()}
                  className="flex size-8 shrink-0 items-center justify-center rounded-sm border border-input bg-background text-foreground transition-colors hover:bg-secondary"
                >
                  <Download className="size-4" />
                </button>
              </InfoTip>
            </div>
          </div>
        )}

        {anomaly && (
          <div className="mt-5 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
            <div className="flex items-start gap-2">
              {anomaly.severity === "error" ? (
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-foreground" />
              ) : (
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
              )}
              <p className="text-muted-foreground">
                {anomalyLabel(anomaly, ta as AnomalyTranslator, locale)}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={dismissing}
              onClick={() => dismissAnomaly(anomaly, onOpenChange)}
            >
              {ta("dismiss")}
            </Button>
          </div>
        )}

        {status === "draft" && onResolve && (
          <div className={FOOTER_ROW}>
            <Button
              className={FOOTER_BUTTON}
              disabled={resolving}
              onClick={() => onResolve(tx, "confirm")}
            >
              {resolving ? <Spinner size="sm" /> : <Check className="size-4" />}
              {tm("status.confirmDraft")}
            </Button>
            <Button
              variant="outline"
              className={FOOTER_BUTTON}
              disabled={resolving}
              onClick={() => onResolve(tx, "discard")}
            >
              <X className="size-4" />
              {tm("status.discardDraft")}
            </Button>
          </div>
        )}

        {confirmingDelete ? (
          <div className={FOOTER_ROW}>
            <Button
              variant="destructive"
              className={FOOTER_BUTTON}
              disabled={deleting}
              onClick={handleDelete}
            >
              {deleting && <Spinner size="sm" />}
              {td("confirm")}
            </Button>
            <Button
              variant="outline"
              className={FOOTER_BUTTON}
              disabled={deleting}
              onClick={() => setConfirmingDelete(false)}
            >
              {td("cancel")}
            </Button>
          </div>
        ) : (
          <div className={FOOTER_ROW}>
            {onEdit ? (
              <Button
                variant="outline"
                className={cn(FOOTER_BUTTON, "border-border bg-card hover:bg-secondary")}
                onClick={() => onEdit(tx)}
              >
                <Pencil className="size-4" />
                {tm("edit")}
              </Button>
            ) : (
              <Button
                variant="outline"
                className={cn(FOOTER_BUTTON, "border-border bg-card hover:bg-secondary")}
                asChild
              >
                <Link href={`/transactions/${tx.id}/edit`}>
                  <Pencil className="size-4" />
                  {tm("edit")}
                </Link>
              </Button>
            )}
            <Button
              variant="outline"
              className={cn(FOOTER_BUTTON, "border-border bg-card hover:bg-secondary")}
              aria-label={td("label")}
              onClick={() => setConfirmingDelete(true)}
            >
              <Trash2 className="size-4" />
              {td("label")}
            </Button>
          </div>
        )}
      </div>
    </>
  );

  // Overlay chrome migration (#625): single tree, no more isDesktop branch — this
  // component already rendered the identical `body` (and a near-identical header) on
  // both sides of its own isDesktop split, making it the cleanest of the ten migrated
  // overlays: no mobileHeader/footer needed, just the existing sticky-header-inside-a-
  // scrolling-body layout both branches already used, now rendered once. hideClose
  // suppresses DialogContent's own floating X — this header has its own close button,
  // identical at every width, so there's no separate mobile/desktop close affordance to
  // reconcile. One documented deviation: the old desktop breakpoint was 760px ("design:
  // Transaction Detail v2.dc.html, `isDesktop = S.w >= 760`"); DialogContent's single
  // `md`/768px breakpoint now applies here too, an 8px shift from that source.
  return (
    <Dialog open={open} onOpenChange={onOpenChange} backToClose={backToClose}>
      <DialogContent
        size="sm"
        hideClose
        className={cn(
          "flex flex-col gap-0 overflow-hidden p-0 focus:outline-none",
          DIALOG_SAFE_TOP.md,
          DIALOG_SAFE_SIDES,
        )}
        // Focus the dialog, not its first button: that is "Actions", whose focus tooltip
        // would open with the sheet (and portals outside every landmark).
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        {/* The dialog pads its top by the safe-area inset in card colour; this header is page
            colour, so on phones it reaches up over that strip instead of leaving two tones. Not
            sticky: the body below scrolls on its own, and a sticky box ignores the negative margin. */}
        <div className="relative z-[2] gap-0 bg-background px-5 pb-2.5 pt-4 max-md:-mt-[env(safe-area-inset-top)] max-md:pt-[calc(1rem+env(safe-area-inset-top))]">
          <div className="flex items-center gap-3">
            <span
              className="flex size-11 shrink-0 items-center justify-center rounded-md"
              style={{ background: badge.bg, color: badge.fg }}
            >
              <BadgeIcon className="size-[22px]" strokeWidth={2.2} />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-lg font-semibold leading-none">
                {title}
              </DialogTitle>
              <p className="truncate text-xs font-medium text-text-2">{subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {overflowMenu}
              {closeButton}
            </div>
          </div>
        </div>
        <div className="overflow-y-auto">{body}</div>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { ErrorBanner } from "@/components/ui/error-banner";
import { useId, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { Sparkles } from "lucide-react";
import { applyShareCorporateAction, D } from "@portfolio/core";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { PortfolioPicker, type PickablePortfolio } from "@/components/portfolio-picker";
import { DepotName } from "@/components/transactions-table/row-parts";
import { AddHeaderLine, AddSideColumn } from "@/components/add-flow/slots";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { cn, formatQuantity } from "@/lib/utils";
import { useFocusScroll } from "@/lib/use-focus-scroll";
import { useSheetFooter, useSheetFooterChrome } from "@/components/ui/sheet";
import {
  InstrumentPicker,
  PickedInstrument,
} from "@/components/record-corporate-action/instrument-picker";
import {
  positionsOf,
  useDepotHoldings,
  type DepotPosition,
} from "@/components/record-corporate-action/use-depot-holdings";
import {
  CA_TYPES,
  useCorporateActionForm,
  type CaType,
  type RecordCorpActionClient,
} from "@/components/record-corporate-action/use-corporate-action-form";

export type { RecordCorpActionClient };

// Closed key maps, so every message key is checked at compile time.
const PILL = {
  split: "pill.split",
  bonus: "pill.bonus",
  rights: "pill.rights",
  merger: "pill.merger",
} as const;
const SUBMIT = {
  split: "submitSplit",
  bonus: "submitBonus",
  rights: "submitRights",
  merger: "mergerSubmit",
} as const;

const qty = (s: string, locale: string) => formatQuantity(Number(s), null, locale);

/**
 * The instrument event form (STRUCTURE-add §D): type pills, then per type either the
 * instrument, ratio and ex-date (split, bonus shares, rights: recorded once for the
 * instrument, admins only) or the merger's depot, from → to instruments, shares out → in, date
 * and the taxable switch (one depot, anyone). "What changes" sits in the overlay's side column
 * from 1400px and under the form below it (`AddSideColumn`); the submit button goes to the
 * panel's footer. Outside the overlay the slots render in place (or not at all), so the form
 * still works on its own.
 */
export function RecordCorporateActionForm({
  client,
  portfolioId,
  portfolios,
  depotCodes,
  onPortfolioChange,
  onSuccess,
  stickyFooter = false,
  isAdmin = false,
}: {
  client: RecordCorpActionClient;
  /** Required when type is "merger" (mergers are portfolio-scoped). */
  portfolioId?: string;
  /** Available portfolios for the merger portfolio picker. */
  portfolios?: PickablePortfolio[];
  /** Depot codes by portfolio id, drawn before a depot's name. */
  depotCodes?: Map<string, DepotCodeValue>;
  /** Called when the user picks a different portfolio in the merger picker. Required
   *  when `portfolios` is supplied — without it the picker would silently no-op and
   *  submit would fail `mergerNeedPortfolio` (#719 review). */
  onPortfolioChange: (id: string) => void;
  onSuccess?: () => void;
  /** See `AddTransactionForm` — sheet contexts only. */
  stickyFooter?: boolean;
  isAdmin?: boolean;
}) {
  const t = useTranslations("CorpAction");
  const tA11y = useTranslations("A11y");
  const locale = useLocale();
  const {
    type,
    setType,
    isMerger,
    busy,
    error,
    info,
    submit,
    query,
    results,
    discovered,
    selected,
    setSelected,
    ratio,
    setRatio,
    exDate,
    setExDate,
    runSearch,
    selectResult,
    selectDiscovered,
    from,
    setFrom,
    to,
    setTo,
    outQty,
    setOutQty,
    inQty,
    setInQty,
    executedAt,
    setExecutedAt,
    taxable,
    setTaxable,
    marketValue,
    setMarketValue,
  } = useCorporateActionForm({ client, portfolioId, onSuccess, isAdmin });

  // Scroll focused fields fully into view when the keyboard opens (#472). See
  // `AddTransactionForm` — same sheet context, same OSK-occlusion risk.
  const formRef = useRef<HTMLFormElement>(null);
  useFocusScroll(formRef);

  // See `AddTransactionForm` for why the submit button portals into SheetContent's
  // footer region instead of using `position: sticky` (#472).
  const formId = useId();
  const footerEl = useSheetFooter();
  const hasFooterChrome = useSheetFooterChrome();
  const useFooterPortal = stickyFooter && footerEl;

  const depotIds = useMemo(() => (portfolios ?? []).map((p) => p.id), [portfolios]);
  const instrumentId = isMerger ? from?.id : selected?.id;
  const byDepot = useDepotHoldings(client, depotIds, Boolean(instrumentId));
  const positions = positionsOf(byDepot, depotIds, instrumentId);
  const depot = portfolios?.find((p) => p.id === portfolioId);
  const depotName = (id: string) => portfolios?.find((p) => p.id === id)?.name ?? "";
  const depotHolder = (id: string) => portfolios?.find((p) => p.id === id)?.accountHolder ?? null;

  // Mergers are portfolio-scoped transactions (like buy/sell) and don't require admin
  // privileges. Other corporate action types (split/bonus/rights) are instrument-global
  // and require admin, so a non-admin sees the Merger pill only.
  const types: readonly CaType[] = isAdmin ? CA_TYPES : ["merger"];

  if (!isAdmin && type !== "merger") {
    return (
      <div className="rounded-tile bg-muted px-4 py-6 text-center">
        <p className="text-body-sm font-medium text-muted-foreground">{t("adminOnly")}</p>
      </div>
    );
  }

  const submitLabel = busy ? t("submitting") : t(SUBMIT[type]);
  const heldHere =
    isMerger && from && portfolioId ? (byDepot || undefined)?.get(portfolioId)?.get(from.id) : null;

  return (
    <>
      {isMerger && depot && (
        <AddHeaderLine>
          {[depot.name, depot.accountHolder].filter(Boolean).join(" · ")}
        </AddHeaderLine>
      )}
      <form
        ref={formRef}
        id={formId}
        onSubmit={submit}
        className="flex max-w-[600px] flex-col gap-4"
      >
        {/* ── Event type ───────────────────────────────────────────── */}
        <div role="group" aria-label={t("eventType")} className="flex flex-wrap gap-1.5">
          {types.map((ty) => (
            <button
              key={ty}
              type="button"
              aria-pressed={ty === type}
              onClick={() => setType(ty)}
              className={cn(
                "inline-flex min-h-hit min-w-hit items-center justify-center rounded-pill px-3.5 text-body-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                ty === type
                  ? "bg-primary text-primary-foreground"
                  : "shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-muted",
              )}
            >
              {t(PILL[ty])}
            </button>
          ))}
        </div>

        {info && (
          <div className="flex items-center gap-2 rounded-tile bg-muted px-3 py-2 text-body-sm text-muted-foreground">
            {info}
          </div>
        )}
        {error && <ErrorBanner>{error}</ErrorBanner>}

        {isMerger ? (
          <>
            {/* ── Depot (mergers are recorded for one depot) ──────────── */}
            {portfolios && portfolios.length > 1 && (
              <div className="space-y-1.5">
                <Label>{t("portfolio")}</Label>
                <PortfolioPicker
                  portfolios={portfolios}
                  value={portfolioId ?? ""}
                  onChange={onPortfolioChange}
                  ariaLabel={t("portfolio")}
                  depotCodes={depotCodes}
                  triggerClassName="min-h-14 w-full justify-between gap-3 rounded-strip bg-muted px-3.5 text-body font-medium shadow-[inset_0_0_0_1px_var(--line)]"
                />
              </div>
            )}
            <p className="text-body-sm">
              {from ? t("mergerScopeFor", { symbol: from.symbol }) : t("mergerScope")}
            </p>
            <InstrumentPicker
              label={t("mergerFrom")}
              placeholder={t("search")}
              clearLabel={t("changeInstrument")}
              selected={from}
              onSelect={setFrom}
              search={client.searchInstruments}
              context={heldHere ? t("youHoldHere", { quantity: qty(heldHere, locale) }) : undefined}
            />
            <InstrumentPicker
              label={t("mergerTo")}
              placeholder={t("search")}
              clearLabel={t("changeInstrument")}
              selected={to}
              onSelect={setTo}
              search={client.searchInstruments}
            />
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="merger-out">{t("mergerOutQty")}</Label>
                <Input
                  id="merger-out"
                  inputMode="decimal"
                  value={outQty}
                  onChange={(e) => setOutQty(e.target.value)}
                  required
                />
              </div>
              <span aria-hidden className="mt-7 flex h-hit items-center text-muted-foreground">
                →
              </span>
              <div className="space-y-1.5">
                <Label htmlFor="merger-in">{t("mergerInQty")}</Label>
                <Input
                  id="merger-in"
                  inputMode="decimal"
                  value={inQty}
                  onChange={(e) => setInQty(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="merger-date">{t("mergerDate")}</Label>
              <DatePicker
                id="merger-date"
                label={t("mergerDate")}
                value={executedAt}
                onChange={(e) => setExecutedAt(e.target.value)}
                required
              />
            </div>
            <label className="flex min-h-13 cursor-pointer items-center gap-4 border-y border-line py-2">
              <span className="grid min-w-0 flex-1">
                <span className="text-body font-medium">{t("mergerTaxable")}</span>
                <span className="text-body-sm text-muted-foreground">{t("mergerTaxableHint")}</span>
              </span>
              <Switch
                checked={taxable}
                onCheckedChange={setTaxable}
                aria-label={t("mergerTaxable")}
              />
            </label>
            {taxable && (
              <div className="space-y-1.5">
                <Label htmlFor="merger-value">{t("mergerMarketValue")}</Label>
                <Input
                  id="merger-value"
                  inputMode="decimal"
                  value={marketValue}
                  onChange={(e) => setMarketValue(e.target.value)}
                  required
                />
                <p className="text-body-sm text-muted-foreground">{t("mergerMarketValueHint")}</p>
              </div>
            )}
          </>
        ) : (
          <>
            {/* ── Instrument ───────────────────────────────────────────── */}
            <div className="space-y-1.5">
              <Label htmlFor={selected ? undefined : `${formId}-search`}>{t("instrument")}</Label>
              {selected ? (
                <PickedInstrument
                  instrument={selected}
                  clearLabel={tA11y("clearSelection")}
                  onClear={() => setSelected(null)}
                  context={heldLine(positions, locale, t)}
                />
              ) : (
                <>
                  <Input
                    id={`${formId}-search`}
                    value={query}
                    onChange={(e) => runSearch(e.target.value)}
                    placeholder={t("search")}
                    aria-label={t("search")}
                  />
                  {results.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-body-sm font-medium text-muted-foreground">
                        {t("savedResults")}
                      </p>
                      <ul className="divide-y divide-line rounded-tile shadow-[inset_0_0_0_1px_var(--line-strong)]">
                        {results.map((i) => (
                          <li key={i.id}>
                            <button
                              type="button"
                              onClick={() => selectResult(i)}
                              className="flex min-h-hit w-full items-center justify-between gap-3 px-3 py-2 text-left text-body-sm hover:bg-accent"
                            >
                              <span className="font-medium">{i.symbol}</span>
                              <span className="truncate text-muted-foreground">{i.name}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {discovered.length > 0 && (
                    <div className="space-y-1">
                      <p className="flex items-center gap-1 text-body-sm font-medium text-muted-foreground">
                        <Sparkles className="size-3" />
                        {t("discoveredResults")}
                      </p>
                      <ul className="divide-y divide-line rounded-tile shadow-[inset_0_0_0_1px_var(--line-strong)]">
                        {discovered.map((i) => (
                          <li key={`${i.market}:${i.symbol}:${i.source}`}>
                            <button
                              type="button"
                              onClick={() => void selectDiscovered(i)}
                              className="flex min-h-hit w-full items-center justify-between gap-2 px-3 py-2 text-left text-body-sm hover:bg-accent"
                            >
                              <span className="font-medium">{i.symbol}</span>
                              <span className="truncate text-muted-foreground">{i.name}</span>
                              <span className="shrink-0 text-body-sm text-muted-foreground">
                                {i.currency}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
            <p className="text-body-sm">
              {selected ? t("scopeHintFor", { symbol: selected.symbol }) : t("scopeHint")}{" "}
              <span className="text-muted-foreground">{t("adminNote")}</span>
            </p>

            {/* ── Ratio and ex-date ───────────────────────────────────── */}
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ca-ratio">{t("ratio")}</Label>
                <Input
                  id="ca-ratio"
                  inputMode="decimal"
                  value={ratio}
                  onChange={(e) => setRatio(e.target.value)}
                  aria-describedby="ca-ratio-hint"
                  required
                />
                <p id="ca-ratio-hint" className="text-body-sm text-muted-foreground">
                  {t("ratioHint")}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ca-date">{t("exDate")}</Label>
                <DatePicker
                  id="ca-date"
                  label={t("exDate")}
                  value={exDate}
                  onChange={(e) => setExDate(e.target.value)}
                  required
                />
              </div>
            </div>
          </>
        )}

        {!useFooterPortal && (
          <div
            className={cn(
              stickyFooter &&
                "sticky bottom-0 -mx-5 border-t border-border bg-background px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] scroll-mb-24",
            )}
          >
            <Button
              type="submit"
              disabled={busy}
              className="h-auto w-full py-[15px] text-body font-bold"
            >
              {busy && <Spinner size="sm" />}
              {submitLabel}
            </Button>
          </div>
        )}
      </form>

      <AddSideColumn>
        <WhatChanges
          type={type}
          ratio={ratio}
          positions={positions}
          picked={Boolean(instrumentId)}
          canRead={Boolean(client.getHoldings)}
          readFailed={byDepot === false}
          exDate={exDate}
          symbol={selected?.symbol}
          merger={
            isMerger && from && to && portfolioId
              ? {
                  depotId: portfolioId,
                  depot: depotName(portfolioId),
                  from: from.symbol,
                  to: to.symbol,
                  outQty,
                  inQty,
                  taxable,
                }
              : null
          }
          depotName={depotName}
          depotHolder={depotHolder}
          depotCodes={depotCodes}
        />
      </AddSideColumn>

      {useFooterPortal &&
        (hasFooterChrome
          ? createPortal(
              <Button
                type="submit"
                form={formId}
                disabled={busy}
                className="h-auto px-[26px] py-[13px] text-body-sm font-bold"
              >
                {busy && <Spinner size="sm" />}
                {submitLabel}
              </Button>,
              footerEl,
            )
          : createPortal(
              <div className="border-t border-border bg-background px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <Button
                  type="submit"
                  form={formId}
                  disabled={busy}
                  className="h-auto w-full py-[15px] text-body font-bold"
                >
                  {busy && <Spinner size="sm" />}
                  {submitLabel}
                </Button>
              </div>,
              footerEl,
            ))}
    </>
  );
}

type T = ReturnType<typeof useTranslations<"CorpAction">>;

/** "Held in 2 depots · 6,400 shares", or "Not held in any depot"; nothing while loading. */
function heldLine(positions: DepotPosition[] | null, locale: string, t: T) {
  if (!positions) return undefined;
  if (positions.length === 0) return t("heldNowhere");
  const total = positions.reduce((sum, p) => sum.add(D(p.quantity)), D(0));
  return t("heldIn", { depots: positions.length, quantity: qty(total.toString(), locale) });
}

/** A ratio the core can apply: a positive decimal (a comma is read as the decimal mark). */
function parseRatio(raw: string): string | null {
  const s = raw.trim().replace(",", ".");
  if (!/^\d*\.?\d+$/.test(s) || Number(s) <= 0) return null;
  return s;
}

/**
 * "What changes" (STRUCTURE-add §D): each depot holding the instrument with its quantity before
 * → after, applied with the core's own `applyShareCorporateAction` (the same rule holdings use),
 * or the merger's one depot with shares out → shares in. A hint until there is enough to show.
 */
function WhatChanges({
  type,
  ratio,
  positions,
  picked,
  canRead,
  readFailed,
  exDate,
  symbol,
  merger,
  depotName,
  depotHolder,
  depotCodes,
}: {
  type: CaType;
  ratio: string;
  positions: DepotPosition[] | null;
  picked: boolean;
  /** The client can read holdings; without it the panel never gets past its hint. */
  canRead: boolean;
  /** A depot's holdings could not be read: show no quantities rather than a wrong "not held". */
  readFailed: boolean;
  /** The ex-date as typed (YYYY-MM-DD); a past one gets a note that quantities are today's. */
  exDate: string;
  symbol?: string;
  merger: {
    depotId: string;
    depot: string;
    from: string;
    to: string;
    outQty: string;
    inQty: string;
    taxable: boolean;
  } | null;
  depotName: (id: string) => string;
  depotHolder: (id: string) => string | null;
  depotCodes?: Map<string, DepotCodeValue>;
}) {
  const t = useTranslations("CorpAction");
  const locale = useLocale();
  const r = parseRatio(ratio);

  let body: React.ReactNode;
  if (type === "merger") {
    body =
      merger && merger.outQty.trim() && merger.inQty.trim() ? (
        <>
          <ChangeRow
            name={merger.depot}
            holder={depotHolder(merger.depotId)}
            code={depotCodes?.get(merger.depotId)}
            change={`${merger.outQty.trim()} ${merger.from} → ${merger.inQty.trim()} ${merger.to}`}
          />
          <span className="text-body-sm text-muted-foreground">
            {merger.taxable
              ? t("whatChanges.mergerTaxable", { to: merger.to })
              : t("whatChanges.mergerNeutral", { to: merger.to })}
          </span>
        </>
      ) : (
        <span className="text-body-sm text-muted-foreground">{t("whatChanges.mergerHint")}</span>
      );
  } else if (type === "rights") {
    body = <span className="text-body-sm text-muted-foreground">{t("whatChanges.rights")}</span>;
  } else if (picked && readFailed) {
    body = (
      <span className="text-body-sm text-muted-foreground">{t("whatChanges.unreadable")}</span>
    );
  } else if (!picked || !r || !canRead) {
    body = <span className="text-body-sm text-muted-foreground">{t("whatChanges.hint")}</span>;
  } else if (!positions) {
    body = <Spinner size="sm" className="text-muted-foreground" />;
  } else {
    const ca = { instrumentId: "", type, ratio: r, exDate: new Date(0) };
    body = (
      <>
        <b className="text-body font-medium">
          {type === "split"
            ? t("whatChanges.split", { ratio: qty(r, locale) })
            : t("whatChanges.bonus", { ratio: qty(r, locale) })}
        </b>
        {positions.length === 0 ? (
          <span className="text-body-sm text-muted-foreground">
            {t("whatChanges.notHeld", { symbol: symbol ?? "" })}
          </span>
        ) : (
          positions.map((p) => (
            <ChangeRow
              key={p.portfolioId}
              name={depotName(p.portfolioId)}
              holder={depotHolder(p.portfolioId)}
              code={depotCodes?.get(p.portfolioId)}
              change={`${qty(p.quantity, locale)} → ${qty(
                applyShareCorporateAction(D(p.quantity), ca).toString(),
                locale,
              )}`}
            />
          ))
        )}
        {positions.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(exDate) && exDate < todayIso() && (
          <span className="text-body-sm text-muted-foreground">{t("whatChanges.past")}</span>
        )}
      </>
    );
  }

  return (
    <section
      aria-label={t("whatChanges.title")}
      aria-live="polite"
      className="grid gap-2 rounded-box bg-muted px-4 py-3.5 min-[1400px]:bg-transparent min-[1400px]:p-0"
    >
      <span className="text-body-sm text-muted-foreground">{t("whatChanges.title")}</span>
      {body}
    </section>
  );
}

/** Today as YYYY-MM-DD (UTC, like the stored dates). */
const todayIso = () => new Date().toISOString().slice(0, 10);

function ChangeRow({
  name,
  holder,
  code,
  change,
}: {
  name: string;
  /** The depot's owner, so two same-named depots stay apart. */
  holder?: string | null;
  code?: DepotCodeValue;
  change: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line pt-1.5 text-body-sm">
      <span className="grid min-w-[8rem] flex-1">
        <DepotName name={name} code={code} />
        {holder && <span className="text-muted-foreground">{holder}</span>}
      </span>
      <b className="font-medium tabular">{change}</b>
    </div>
  );
}

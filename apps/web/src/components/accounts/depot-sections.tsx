"use client";

import { useId, useState } from "react";
import { Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { AccountHolder, IbkrConnection, Portfolio, TrConnection } from "@portfolio/api-client";
import type { PortfolioInput } from "@portfolio/schema";
import { BentoBox } from "@/components/holdings/bento-box";
import {
  IbkrConnectionSection,
  TrConnectionSection,
} from "@/components/portfolio-form-dialog/sections/connection-section";
import { CountrySelect } from "@/components/portfolio-form-dialog/sections/country-select";
import { CURRENCIES } from "@/components/portfolio-form-dialog/constants";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ToggleRow } from "@/components/ui/toggle-row";
import { useSaveToast } from "@/components/ui/save-toast";
import { useApiClient } from "@/lib/api";
import { useAutoSave, useAutoSaveField } from "@/lib/use-auto-save";
import { deletePortfolioWithCleanup } from "@/lib/delete-portfolio";
import { suppressNextHistoryBack } from "@/lib/back-to-close-stack";
import { KNOWN_BROKERAGES, resolveBrokerage } from "@/lib/brokerages";
import { countryName } from "@/lib/country-name";
import { withOrigin, type FsaAllocation } from "@/lib/accounts/model";
import { useRouter } from "@/i18n/navigation";
import { ScopeLink as Link } from "@/components/scope-link";
import { FsaBar, FsaLine } from "./fsa-bar";

type Origin = "settings" | null;

/** A decimal amount of 0 or more, or empty (no allocation). */
export const FSA_AMOUNT = /^\d+(\.\d{1,2})?$/;

/** A percentage from 0 to 100, as the API accepts it. */
const isCashRate = (v: string) => /^\d+(\.\d+)?$/.test(v) && Number(v) <= 100;

/**
 * The broker connection, with every state the existing flows have (connect, awaiting approval,
 * code, connected with Sync now / Re-process / Re-import / Disconnect, expired with Renew). The
 * flows are reused as they are; this box only holds them, at `#connection`. A Trade Republic
 * child depot gets the note instead. Null for a depot without a broker connection.
 */
export function DepotConnection({
  portfolio,
  initialTr,
  initialIbkr,
}: {
  portfolio: Pick<Portfolio, "id" | "brokerage" | "portfolioType" | "cashCounted">;
  initialTr: TrConnection | null;
  initialIbkr: IbkrConnection | null;
}) {
  const t = useTranslations("PortfolioForm");
  const api = useApiClient();
  const router = useRouter();
  const key = resolveBrokerage(portfolio.brokerage ?? "")?.key;
  const isTr = key === "trade-republic";
  const isIbkr = key === "interactive-brokers";
  // `false` = the connection could not be loaded (the box says so); refetched after each change.
  const [tr, setTr] = useState<TrConnection | false>(initialTr ?? false);
  const [ibkr, setIbkr] = useState<IbkrConnection | false>(initialIbkr ?? false);
  const [previousInitialIbkr, setPreviousInitialIbkr] = useState(initialIbkr);
  // A server refresh can deliver a new binding while preserving this mounted section.
  if (previousInitialIbkr !== initialIbkr) {
    setPreviousInitialIbkr(initialIbkr);
    setIbkr(initialIbkr ?? false);
  }

  if (isTr && portfolio.portfolioType === "child") {
    return (
      <BentoBox id="connection" title={t("trSectionTitle")} className="scroll-mt-24">
        <p className="text-body-sm text-muted-foreground">{t("trChildUnsupported")}</p>
      </BentoBox>
    );
  }
  if (isTr) {
    // The connection belongs to one depot. Bound elsewhere, this depot gets a fresh connect
    // form under a note (the flow sees it as disconnected), as the portfolio form did.
    const boundElsewhere =
      tr !== false &&
      tr.status !== "disconnected" &&
      tr.portfolioId !== null &&
      tr.portfolioId !== portfolio.id;
    const flow: TrConnection | null =
      tr === false
        ? null
        : boundElsewhere
          ? { ...tr, status: "disconnected", portfolioId: null }
          : tr;
    return (
      <div id="connection" className="scroll-mt-24">
        <TrConnectionSection
          wide
          trConnection={tr}
          effectivePortfolio={{ id: portfolio.id }}
          cashCounted={portfolio.cashCounted}
          boundElsewhere={boundElsewhere}
          trInitForFlow={flow}
          client={api}
          onRefresh={() => router.refresh()}
          onFetchTrigger={() =>
            void api
              .getTrConnection()
              .then(setTr)
              .catch(() => setTr(false))
          }
        />
      </div>
    );
  }
  if (isIbkr) {
    const boundElsewhere =
      ibkr !== false &&
      ibkr.status !== "disconnected" &&
      ibkr.portfolioId !== null &&
      ibkr.portfolioId !== portfolio.id;
    return (
      <div id="connection" className="scroll-mt-24">
        <IbkrConnectionSection
          ibkrConnection={
            boundElsewhere ? { ...ibkr, status: "disconnected", portfolioId: null } : ibkr
          }
          boundElsewhere={boundElsewhere}
          effectivePortfolio={{ id: portfolio.id }}
          client={api}
          onRefresh={() => router.refresh()}
          onFetchTrigger={() =>
            void api
              .getIbkrConnection()
              .then(setIbkr)
              .catch(() => setIbkr(false))
          }
        />
      </div>
    );
  }
  return null;
}

/**
 * Accounting: the switches and the allowance field save as they change (the save rule). Cash is
 * part of this portfolio moves the depot's boundary, so every figure of the depot changes with
 * it: its explanation stays beside it, and the page refreshes after each save (and Undo).
 */
export function DepotAccounting({
  portfolio,
  showFsa,
  lead,
}: {
  portfolio: Pick<
    Portfolio,
    | "id"
    | "cashCounted"
    | "allowNegativeCash"
    | "documentRetention"
    | "taxAllowanceAnnual"
    | "cashInterestRatePct"
  >;
  showFsa: boolean;
  /** No connection box: Accounting is the page's lead box. */
  lead: boolean;
}) {
  const t = useTranslations("Accounts");
  const tf = useTranslations("PortfolioForm");
  const api = useApiClient();
  const router = useRouter();
  const uid = useId();
  const refresh = () => router.refresh();
  const patch = (input: Partial<PortfolioInput>) => api.updatePortfolio(portfolio.id, input);

  const cash = useAutoSave({
    value: portfolio.cashCounted,
    save: (v) => patch({ cashCounted: v }),
    onSaved: refresh,
  });
  const negative = useAutoSave({
    value: portfolio.allowNegativeCash,
    save: (v) => patch({ allowNegativeCash: v }),
    onSaved: refresh,
  });
  const docs = useAutoSave({
    value: portfolio.documentRetention,
    save: (v) => patch({ documentRetention: v }),
    onSaved: refresh,
  });
  const fsa = useAutoSaveField({
    value: portfolio.taxAllowanceAnnual ?? "",
    save: (v) => patch({ taxAllowanceAnnual: v.trim() === "" ? null : v.trim() }),
    validate: (v) => (v.trim() === "" || FSA_AMOUNT.test(v.trim()) ? null : t("amountInvalid")),
    onSaved: refresh,
  });
  const rate = useAutoSaveField({
    value: portfolio.cashInterestRatePct ?? "",
    save: (v) => patch({ cashInterestRatePct: v.trim() === "" ? null : v.trim() }),
    validate: (v) => (v.trim() === "" || isCashRate(v.trim()) ? null : t("cashRateInvalid")),
    onSaved: refresh,
  });

  return (
    <section
      aria-labelledby={`${uid}-title`}
      className="grid min-w-0 gap-3 rounded-box bg-card p-3.5 text-card-foreground tab:p-[1.125rem]"
    >
      <h2
        id={`${uid}-title`}
        className={
          lead
            ? "text-heading font-medium"
            : "text-body-sm font-semibold uppercase tracking-label text-muted-foreground"
        }
      >
        {t("accountingTitle")}
      </h2>
      <div className="grid divide-y divide-line [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
        <ToggleRow
          id={`${uid}-cash`}
          label={tf("cashCounted")}
          hint={tf("cashCountedHint")}
          checked={cash.value}
          onCheckedChange={(v) => void cash.commit(v)}
        />
        {cash.value && (
          <ToggleRow
            id={`${uid}-negative`}
            label={tf("allowNegativeCash")}
            hint={tf("allowNegativeCashHint")}
            checked={negative.value}
            onCheckedChange={(v) => void negative.commit(v)}
          />
        )}
        <ToggleRow
          id={`${uid}-docs`}
          label={tf("documentRetention")}
          hint={tf("documentRetentionHint")}
          checked={docs.value}
          onCheckedChange={(v) => void docs.commit(v)}
        />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-56 space-y-0.5">
            <Label htmlFor={`${uid}-rate`}>{tf("cashInterestRate")}</Label>
            <p id={`${uid}-rate-hint`} className="text-body-sm text-muted-foreground">
              {rate.error ?? t("cashRateFieldHint")}
            </p>
          </div>
          <div className="relative w-36">
            <Input
              id={`${uid}-rate`}
              inputMode="decimal"
              className="pr-8 text-right tabular"
              aria-describedby={`${uid}-rate-hint`}
              {...rate.inputProps}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-body-sm text-muted-foreground"
            >
              %
            </span>
          </div>
        </div>
        {showFsa && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-56 space-y-0.5">
              <Label htmlFor={`${uid}-fsa`}>{tf("taxAllowanceAnnual")}</Label>
              <p id={`${uid}-fsa-hint`} className="text-body-sm text-muted-foreground">
                {fsa.error ?? t("fsaFieldHint")}
              </p>
            </div>
            <div className="relative w-36">
              <span
                aria-hidden
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body-sm text-muted-foreground"
              >
                €
              </span>
              <Input
                id={`${uid}-fsa`}
                inputMode="decimal"
                className="pl-8 text-right tabular"
                placeholder="0"
                aria-describedby={`${uid}-fsa-hint`}
                {...fsa.inputProps}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

const DETAIL_KEYS = [
  "brokerage",
  "name",
  "accountHolderId",
  "accountNumber",
  "iban",
  "baseCurrency",
  "country",
  "cryptoTaxVenue",
] as const;
type Details = Pick<PortfolioInput, (typeof DETAIL_KEYS)[number]>;

const detailsOf = (p: Portfolio): Details => ({
  brokerage: p.brokerage,
  name: p.name,
  accountHolderId: p.accountHolderId,
  accountNumber: p.accountNumber,
  iban: p.iban,
  baseCurrency: p.baseCurrency,
  country: p.country,
  cryptoTaxVenue: p.cryptoTaxVenue ?? null,
});

/** The fields a form edit changed, so Save sends (and Undo restores) only those. */
export function changedDetails(before: Details, after: Details): Partial<Details> {
  const out: Partial<Details> = {};
  for (const key of DETAIL_KEYS) {
    if ((before[key] ?? null) !== (after[key] ?? null)) {
      (out as Record<string, unknown>)[key] = after[key] ?? null;
    }
  }
  return out;
}

/**
 * Depot details: one summary line and "Edit details" (read-only until asked, so the box doesn't
 * fill with fields). Editing is a form with Save and Cancel, not auto-save: the brokerage and the
 * owner decide which connection box exists, so a typo must not apply itself. Save shows the
 * toast with Undo, which puts the previous values back.
 */
export function DepotDetails({
  portfolio,
  holders,
}: {
  portfolio: Portfolio;
  holders: readonly Pick<AccountHolder, "id" | "name">[];
}) {
  const t = useTranslations("Accounts");
  const tf = useTranslations("PortfolioForm");
  const tDepot = useTranslations("DepotCode");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();
  const toast = useSaveToast();
  const uid = useId();
  const saved = detailsOf(portfolio);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Details>(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const set = <K extends keyof Details>(key: K, value: Details[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const summary = [
    portfolio.accountHolder ?? tDepot("noOwner"),
    portfolio.brokerage,
    portfolio.accountNumber,
    portfolio.baseCurrency,
    portfolio.country ? countryName(portfolio.country, locale) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.name?.trim() || busy) return;
    const next: Details = {
      ...draft,
      name: draft.name.trim(),
      brokerage: draft.brokerage?.trim() || null,
      accountNumber: draft.accountNumber?.trim() || null,
      iban: draft.iban?.trim() || null,
      country: draft.country || null,
      cryptoTaxVenue: draft.cryptoTaxVenue || null,
    };
    const changes = changedDetails(saved, next);
    if (Object.keys(changes).length === 0) {
      setEditing(false);
      return;
    }
    const previous = changedDetails(next, saved);
    setBusy(true);
    setError(false);
    try {
      await api.updatePortfolio(portfolio.id, changes);
      setEditing(false);
      router.refresh();
      const undo = () => {
        api
          .updatePortfolio(portfolio.id, previous)
          .then(() => router.refresh())
          .catch(() => toast.failed(undo));
      };
      toast.saved(undo);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <BentoBox
      title={t("detailsTitle")}
      aside={
        !editing && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setDraft(saved);
              setError(false);
              setEditing(true);
            }}
          >
            {t("editDetails")}
          </Button>
        )
      }
    >
      {!editing ? (
        <p className="text-body-sm text-muted-foreground">{summary}</p>
      ) : (
        <form onSubmit={save} className="grid gap-4">
          {error && <ErrorBanner>{t("couldNotSave")}</ErrorBanner>}
          <div className="grid gap-4 sm:grid-cols-2 desk:grid-cols-4">
            <div className="grid content-start gap-1.5">
              <Label htmlFor={`${uid}-brokerage`}>{tf("brokerage")}</Label>
              <div className="flex items-center gap-2">
                <BrokerageIcon brokerage={draft.brokerage} decorative className="grayscale" />
                <Input
                  id={`${uid}-brokerage`}
                  value={draft.brokerage ?? ""}
                  onChange={(e) => set("brokerage", e.target.value)}
                  list={`${uid}-brokerages`}
                  autoComplete="off"
                />
              </div>
              <datalist id={`${uid}-brokerages`}>
                {KNOWN_BROKERAGES.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor={`${uid}-name`}>{tf("name")}</Label>
              <Input
                id={`${uid}-name`}
                value={draft.name ?? ""}
                onChange={(e) => set("name", e.target.value)}
                required
              />
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor={`${uid}-holder`}>{tf("accountHolder")}</Label>
              {/* A depot loses its owner only when the person is deleted: no "No holder" here,
                  unless it already has none. */}
              <Select
                id={`${uid}-holder`}
                value={draft.accountHolderId ?? ""}
                onChange={(e) => set("accountHolderId", e.target.value || null)}
              >
                {draft.accountHolderId === null && <option value="">{tDepot("noOwner")}</option>}
                {holders.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor={`${uid}-number`}>{tf("accountNumber")}</Label>
              <Input
                id={`${uid}-number`}
                value={draft.accountNumber ?? ""}
                onChange={(e) => set("accountNumber", e.target.value)}
                placeholder={tf("accountNumberPlaceholder")}
              />
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor={`${uid}-iban`}>{tf("iban")}</Label>
              <Input
                id={`${uid}-iban`}
                value={draft.iban ?? ""}
                onChange={(e) => set("iban", e.target.value)}
                placeholder={tf("ibanPlaceholder")}
              />
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor={`${uid}-currency`}>{tf("currency")}</Label>
              <Select
                id={`${uid}-currency`}
                value={draft.baseCurrency ?? "EUR"}
                onChange={(e) => set("baseCurrency", e.target.value)}
              >
                {[...new Set([...CURRENCIES, draft.baseCurrency ?? "EUR"])].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            {/* Force the two hint-bearing fields onto their own desk row (col-start-1 keeps Country out of row 2) so their hints do not set the row height beside IBAN/Base currency. */}
            <div className="grid content-start gap-1.5 desk:col-start-1 desk:col-span-2">
              <CountrySelect
                id={`${uid}-country`}
                value={draft.country ?? ""}
                onChange={(v) => set("country", v || null)}
              />
            </div>
            <div className="grid content-start gap-1.5 desk:col-span-2">
              <Label htmlFor={`${uid}-crypto`}>{tf("cryptoTaxVenue")}</Label>
              <Select
                id={`${uid}-crypto`}
                value={draft.cryptoTaxVenue ?? ""}
                onChange={(e) =>
                  set(
                    "cryptoTaxVenue",
                    e.target.value === "domestic" || e.target.value === "foreign"
                      ? e.target.value
                      : null,
                  )
                }
              >
                <option value="">{tf("cryptoTaxVenueNone")}</option>
                <option value="domestic">{tf("cryptoTaxVenueDomestic")}</option>
                <option value="foreign">{tf("cryptoTaxVenueForeign")}</option>
              </Select>
              <p className="text-body-sm text-muted-foreground">{tf("cryptoTaxVenueHint")}</p>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>
              {tf("cancel")}
            </Button>
            <Button type="submit" disabled={busy || !draft.name?.trim()}>
              {busy && <Spinner size="sm" />}
              {tf("save")}
            </Button>
          </div>
        </form>
      )}
    </BentoBox>
  );
}

/**
 * The side column's Allowance box: the owner's allocation line and bar, and a button to the
 * owner's page to spread it. Without an owner it says so and links to Assign on Accounts.
 */
export function DepotAllowanceBox({
  holder,
  allocation,
  portfolioId,
  origin,
}: {
  holder: Pick<AccountHolder, "id" | "name"> | null;
  allocation: FsaAllocation | null;
  portfolioId: string;
  origin: Origin;
}) {
  const t = useTranslations("Accounts");
  if (!holder) {
    return (
      <BentoBox title={t("ownerTitle")} tone="side">
        <p className="text-body-sm text-muted-foreground">{t("noOwnerDepot")}</p>
        <Button asChild variant="outline">
          <Link href={withOrigin(`/accounts?sheet=assign&depot=${portfolioId}`, origin)}>
            {t("assign")}
          </Link>
        </Button>
      </BentoBox>
    );
  }
  const href = withOrigin(`/accounts/holder/${holder.id}`, origin);
  if (!allocation) {
    return (
      <BentoBox title={t("ownerTitle")} tone="side">
        <p className="text-body-sm">{holder.name}</p>
        <Button asChild variant="outline">
          <Link href={href}>{t("openPerson")}</Link>
        </Button>
      </BentoBox>
    );
  }
  return (
    <BentoBox title={t("allowanceTitle")} tone="side">
      <div className="grid gap-1.5">
        <p className="text-body-sm text-muted-foreground">
          {t("allowanceOf", { name: holder.name })}
        </p>
        <FsaLine allocation={allocation} />
        <FsaBar allocation={allocation} />
      </div>
      <Button asChild variant="outline">
        <Link href={href}>{t("spreadAllowance")}</Link>
      </Button>
    </BentoBox>
  );
}

/** The plain delete line at the end of the page, with its confirm. Lands on Accounts. */
export function DeleteLine({
  text,
  buttonLabel,
  title,
  subject,
  description,
  onDelete,
  doneMessage,
  landingHref,
}: {
  text: string;
  buttonLabel: string;
  title: string;
  subject: string;
  description: string;
  onDelete: () => Promise<void>;
  doneMessage: string;
  landingHref: string;
}) {
  const t = useTranslations("Accounts");
  const router = useRouter();
  const toast = useSaveToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4 tab:flex-row tab:items-center tab:justify-between">
      <p className="text-body-sm text-muted-foreground">{text}</p>
      <Button
        variant="outline"
        className="shrink-0"
        onClick={() => {
          setError(false);
          setOpen(true);
        }}
      >
        <Trash2 aria-hidden />
        {buttonLabel}
      </Button>
      <ConfirmActionDialog
        open={open}
        onOpenChange={setOpen}
        sheetOnMobile
        title={title}
        subject={subject}
        description={description}
        confirmLabel={t("deleteConfirm")}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          setError(false);
          try {
            await onDelete();
            // The close is followed by a navigation: the dialog must not pop its back-to-close
            // history entry, which would undo the push.
            suppressNextHistoryBack();
            setOpen(false);
            toast.done(doneMessage);
            router.push(landingHref);
          } catch {
            setError(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        {error && <ErrorBanner>{t("couldNotDelete")}</ErrorBanner>}
      </ConfirmActionDialog>
    </div>
  );
}

/** Delete a depot (its transactions, documents, loans and history go with it). */
export function DepotDeleteLine({
  portfolio,
  origin,
}: {
  portfolio: Pick<Portfolio, "id" | "name" | "transactionCount">;
  origin: Origin;
}) {
  const t = useTranslations("Accounts");
  const tf = useTranslations("PortfolioForm");
  const api = useApiClient();
  const count = portfolio.transactionCount ?? 0;
  return (
    <DeleteLine
      text={t("deleteDepotLine", { count })}
      buttonLabel={tf("delete")}
      title={tf("deleteTitle", { name: portfolio.name })}
      subject={portfolio.name}
      description={`${tf("deleteWarning", { count })} ${tf("deleteRelatedNote")}`}
      // The helper's refresh would re-render this (now deleted) depot's page as a 404 and win
      // over the navigation to Accounts; the navigation renders fresh data on its own.
      onDelete={() => deletePortfolioWithCleanup(api, { refresh: () => {} }, portfolio.id)}
      doneMessage={t("depotDeleted")}
      landingHref={withOrigin("/accounts", origin)}
    />
  );
}

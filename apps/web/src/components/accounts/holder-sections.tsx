"use client";

import { useId, useState } from "react";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { AccountHolder, AccountHolderType } from "@portfolio/api-client";
import { BentoBox, shareOpacity } from "@/components/holdings/bento-box";
import { DepotCode } from "@/components/depot-code";
import { HolderTypeChips } from "@/components/holder-type-chips";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { ToggleRow } from "@/components/ui/toggle-row";
import { useSaveToast } from "@/components/ui/save-toast";
import { useApiClient } from "@/lib/api";
import { useAutoSave, useAutoSaveField } from "@/lib/use-auto-save";
import { countryName } from "@/lib/country-name";
import { withOrigin, type DepotRow, type FsaAllocation } from "@/lib/accounts/model";
import { cn, formatMoneyWhole } from "@/lib/utils";
import { useRouter } from "@/i18n/navigation";
import { ScopeLink as Link } from "@/components/scope-link";
import { FsaBar } from "./fsa-bar";
import { DeleteLine, FSA_AMOUNT } from "./depot-sections";

type Origin = "settings" | null;

/** One depot's allocation, saved on Enter or blur (the save rule); the page refreshes after. */
function FsaRow({
  row,
  index,
  origin,
}: {
  row: DepotRow;
  /** Its segment in the cap bar (falling opacity), or null when it has none. */
  index: number | null;
  origin: Origin;
}) {
  const t = useTranslations("Accounts");
  const tDepot = useTranslations("DepotCode");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();
  const uid = useId();
  const p = row.portfolio;
  const field = useAutoSaveField({
    value: p.taxAllowanceAnnual ?? "",
    save: (v) =>
      api.updatePortfolio(p.id, { taxAllowanceAnnual: v.trim() === "" ? null : v.trim() }),
    validate: (v) => (v.trim() === "" || FSA_AMOUNT.test(v.trim()) ? null : t("amountInvalid")),
    onSaved: () => router.refresh(),
  });
  return (
    <li className="grid min-h-hit grid-cols-[auto_auto_minmax(0,1fr)_8rem] items-center gap-x-3 border-t border-line py-2 first:border-t-0">
      <i
        aria-hidden
        className={cn(
          "inline-block size-2.5 shrink-0 rounded-cell bg-foreground",
          index === null && "invisible",
        )}
        style={index === null ? undefined : { opacity: shareOpacity(index) }}
      />
      <DepotCode code={row.code} />
      <span className="grid min-w-0 tab:flex tab:items-baseline tab:justify-between tab:gap-3">
        <Link
          href={withOrigin(`/accounts/depot/${p.id}`, origin)}
          className="min-w-0 break-words font-medium underline-offset-4 hover:underline"
        >
          {p.name}
        </Link>
        <span className="text-body-sm text-muted-foreground">
          {p.country ? countryName(p.country, locale) : tDepot("noCountry")}
        </span>
      </span>
      {row.fsaEligible ? (
        <div className="grid gap-1">
          <div className="relative">
            <span
              aria-hidden
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body-sm text-muted-foreground"
            >
              €
            </span>
            <Input
              id={`${uid}-fsa`}
              aria-label={t("fsaFor", { name: p.name })}
              aria-describedby={field.error ? `${uid}-err` : undefined}
              inputMode="decimal"
              placeholder="0"
              className="pl-8 text-right tabular"
              {...field.inputProps}
            />
          </div>
          {field.error && (
            <p id={`${uid}-err`} className="text-body-sm text-foreground">
              {field.error}
            </p>
          )}
        </div>
      ) : (
        <span className="text-right text-body-sm text-muted-foreground">{t("noFsa")}</span>
      )}
    </li>
  );
}

/**
 * The lead box: the person's cap, what is allocated and what is left (or over), the cap bar split
 * per depot, the over-allocation warning (a warning, never a block), and every depot with its
 * editable allocation. Depots that cannot carry an FSA say "No FSA".
 */
export function HolderFsaBox({
  allocation,
  depots,
  year,
  origin,
}: {
  allocation: FsaAllocation | null;
  depots: readonly DepotRow[];
  year: number;
  origin: Origin;
}) {
  const t = useTranslations("Accounts");
  const locale = useLocale();
  const uid = useId();
  const eur = (v: string) => formatMoneyWhole(Number(v), "EUR", locale);
  const eligible = depots.filter((d) => d.fsaEligible);
  const rest = depots.filter((d) => !d.fsaEligible);
  const segmentIndex = new Map(
    (allocation?.depots ?? [])
      .filter((d) => Number(d.allocated) > 0)
      .map((d, i) => [d.portfolioId, i] as const),
  );

  if (!allocation) {
    return (
      <BentoBox title={t("depotsTitle")}>
        {depots.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">{t("noDepots")}</p>
        ) : (
          <ul className="grid">
            {depots.map((d) => (
              <li key={d.portfolio.id} className="border-t border-line first:border-t-0">
                <Link
                  href={withOrigin(`/accounts/depot/${d.portfolio.id}`, origin)}
                  className="flex min-h-hit items-center gap-3 rounded-tile py-2 hover:bg-row-hover"
                >
                  <DepotCode code={d.code} />
                  <span className="min-w-0 flex-1 truncate font-medium">{d.portfolio.name}</span>
                  <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </BentoBox>
    );
  }

  const figures = [
    { label: t("cap"), value: eur(allocation.cap) },
    { label: t("allocated"), value: eur(allocation.allocated) },
    allocation.overAllocated
      ? { label: t("over"), value: eur(allocation.over) }
      : { label: t("left"), value: eur(allocation.left) },
  ];
  return (
    <section
      aria-labelledby={`${uid}-title`}
      className="grid min-w-0 gap-3 rounded-box bg-card p-3.5 text-card-foreground tab:p-[1.125rem]"
    >
      <h2 id={`${uid}-title`} className="text-heading font-medium">
        {t("fsaTitle", { year })}
      </h2>
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {figures.map((f) => (
          <div key={f.label} className="grid">
            <dt className="text-body-sm text-muted-foreground">{f.label}</dt>
            <dd className="tabular text-display font-light">{f.value}</dd>
          </div>
        ))}
      </dl>
      <FsaBar allocation={allocation} />
      {allocation.overAllocated && (
        <div
          role="note"
          className="flex items-start gap-2 rounded-tile px-3 py-2.5 text-body-sm shadow-[inset_0_0_0_1px_var(--line-strong)]"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{t("overAlert", { cap: eur(allocation.cap), over: eur(allocation.over) })}</span>
        </div>
      )}
      <ul className="grid">
        {[...eligible, ...rest].map((d) => (
          <FsaRow
            key={d.portfolio.id}
            row={d}
            index={segmentIndex.get(d.portfolio.id) ?? null}
            origin={origin}
          />
        ))}
      </ul>
      <p className="text-body-sm text-muted-foreground">{t("fsaNote")}</p>
    </section>
  );
}

type TaxProfile = Pick<
  AccountHolder,
  "taxResidence" | "taxAllowanceAnnual" | "capitalGainsTaxRate" | "churchTax"
>;

const RATE = /^(0(\.\d+)?|1(\.0+)?)$/;

/**
 * Tax profile (DE): a form (Cancel and Save changes), valid as a whole. Save shows the toast with
 * Undo, which restores the previous profile.
 */
export function HolderTaxProfile({ holder }: { holder: Pick<AccountHolder, "id"> & TaxProfile }) {
  const t = useTranslations("Accounts");
  const th = useTranslations("AccountHolders");
  const tf = useTranslations("PortfolioForm");
  const api = useApiClient();
  const router = useRouter();
  const toast = useSaveToast();
  const uid = useId();
  const initial = {
    taxResidence: holder.taxResidence ?? "",
    taxAllowanceAnnual: holder.taxAllowanceAnnual ?? "",
    capitalGainsTaxRate: holder.capitalGainsTaxRate ?? "",
    churchTax: holder.churchTax ?? false,
  };
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const residenceInvalid = draft.taxResidence !== "" && !/^[A-Z]{2}$/.test(draft.taxResidence);
  const capInvalid = draft.taxAllowanceAnnual !== "" && !FSA_AMOUNT.test(draft.taxAllowanceAnnual);
  const rateInvalid = draft.capitalGainsTaxRate !== "" && !RATE.test(draft.capitalGainsTaxRate);
  const invalid = residenceInvalid || capInvalid || rateInvalid;

  const toInput = (d: typeof initial): TaxProfile => ({
    taxResidence: d.taxResidence || null,
    taxAllowanceAnnual: d.taxAllowanceAnnual || null,
    capitalGainsTaxRate: d.capitalGainsTaxRate || null,
    churchTax: d.churchTax,
  });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty || invalid || busy) return;
    setBusy(true);
    setError(false);
    const previous = toInput(initial);
    try {
      await api.updateAccountHolder(holder.id, toInput(draft));
      router.refresh();
      const undo = () => {
        api
          .updateAccountHolder(holder.id, previous)
          .then(() => {
            setDraft(initial);
            router.refresh();
          })
          .catch(() => toast.failed(undo));
      };
      toast.saved(undo);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const row = "grid gap-1.5 tab:grid-cols-[minmax(0,1fr)_12rem] tab:items-center tab:gap-4";
  return (
    <BentoBox title={th("taxProfileSection")} wrapTitle>
      <form onSubmit={save} className="grid gap-3">
        {error && <ErrorBanner>{t("couldNotSave")}</ErrorBanner>}
        <div className={row}>
          <div className="space-y-0.5">
            <Label htmlFor={`${uid}-residence`}>{th("taxResidence")}</Label>
            {residenceInvalid && (
              <p className="text-body-sm text-foreground">{t("residenceInvalid")}</p>
            )}
          </div>
          <Input
            id={`${uid}-residence`}
            maxLength={2}
            placeholder="DE"
            className="text-right"
            value={draft.taxResidence}
            aria-invalid={residenceInvalid || undefined}
            onChange={(e) => setDraft({ ...draft, taxResidence: e.target.value.toUpperCase() })}
          />
        </div>
        <div className={cn(row, "border-t border-line pt-3")}>
          <div className="space-y-0.5">
            <Label htmlFor={`${uid}-cap`}>{t("capLabel")}</Label>
            <p className="text-body-sm text-muted-foreground">
              {capInvalid ? t("amountInvalid") : t("capHint")}
            </p>
          </div>
          <Input
            id={`${uid}-cap`}
            inputMode="decimal"
            placeholder="1000"
            className="text-right tabular"
            value={draft.taxAllowanceAnnual}
            aria-invalid={capInvalid || undefined}
            onChange={(e) => setDraft({ ...draft, taxAllowanceAnnual: e.target.value.trim() })}
          />
        </div>
        <div className={cn(row, "border-t border-line pt-3")}>
          <div className="space-y-0.5">
            <Label htmlFor={`${uid}-rate`}>{th("capitalGainsTaxRate")}</Label>
            <p className="text-body-sm text-muted-foreground">
              {rateInvalid ? t("rateInvalid") : th("capitalGainsTaxRateHint")}
            </p>
          </div>
          <Input
            id={`${uid}-rate`}
            inputMode="decimal"
            placeholder="0.25"
            className="text-right tabular"
            value={draft.capitalGainsTaxRate}
            aria-invalid={rateInvalid || undefined}
            onChange={(e) => setDraft({ ...draft, capitalGainsTaxRate: e.target.value.trim() })}
          />
        </div>
        <div className="border-t border-line pt-3">
          <ToggleRow
            id={`${uid}-church`}
            label={th("churchTax")}
            checked={draft.churchTax}
            onCheckedChange={(v) => setDraft({ ...draft, churchTax: v })}
          />
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={!dirty || busy}
            onClick={() => setDraft(initial)}
          >
            {tf("cancel")}
          </Button>
          <Button type="submit" disabled={!dirty || invalid || busy}>
            {busy && <Spinner size="sm" />}
            {tf("save")}
          </Button>
        </div>
      </form>
    </BentoBox>
  );
}

/**
 * The side box: name, holder type and (for a child) birth year. Plain settings that save as they
 * change. People's names are edited only here.
 */
export function HolderDetailsBox({
  holder,
  className,
}: {
  holder: Pick<AccountHolder, "id" | "name" | "type" | "birthYear">;
  className?: string;
}) {
  const t = useTranslations("Accounts");
  const tf = useTranslations("PortfolioForm");
  const api = useApiClient();
  const router = useRouter();
  const uid = useId();
  const refresh = () => router.refresh();
  const name = useAutoSaveField({
    value: holder.name,
    save: (v) => api.updateAccountHolder(holder.id, { name: v.trim() }),
    validate: (v) => (v.trim() ? null : t("nameRequired")),
    onSaved: refresh,
  });
  const type = useAutoSave<AccountHolderType>({
    value: holder.type,
    save: (v) => api.updateAccountHolder(holder.id, { type: v }),
    onSaved: refresh,
  });
  const year = useAutoSaveField({
    value: holder.birthYear != null ? String(holder.birthYear) : "",
    save: (v) => api.updateAccountHolder(holder.id, { birthYear: v.trim() ? Number(v) : null }),
    validate: (v) => {
      const s = v.trim();
      if (!s) return null;
      const n = Number(s);
      return /^\d{4}$/.test(s) && n >= 1900 && n <= 2100 ? null : t("birthYearInvalid");
    },
    onSaved: refresh,
  });
  return (
    <BentoBox title={t("holderDetailsTitle")} tone="side" className={className}>
      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}-name`}>{tf("holderName")}</Label>
        <Input
          id={`${uid}-name`}
          autoComplete="off"
          aria-describedby={name.error ? `${uid}-name-err` : undefined}
          {...name.inputProps}
        />
        {name.error && (
          <p id={`${uid}-name-err`} className="text-body-sm text-foreground">
            {name.error}
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <Label id={`${uid}-type`}>{tf("holderType")}</Label>
        <HolderTypeChips
          value={type.value}
          onChange={(v) => v && void type.commit(v)}
          labelledBy={`${uid}-type`}
        />
      </div>
      {type.value === "child" && (
        <div className="grid gap-1.5">
          <Label htmlFor={`${uid}-year`}>{tf("birthYear")}</Label>
          <Input
            id={`${uid}-year`}
            inputMode="numeric"
            placeholder={tf("birthYearPlaceholder")}
            aria-describedby={`${uid}-year-hint`}
            {...year.inputProps}
          />
          <p id={`${uid}-year-hint`} className="text-body-sm text-muted-foreground">
            {year.error ?? tf("birthYearHint")}
          </p>
        </div>
      )}
    </BentoBox>
  );
}

/** Delete a person: their depots stay, without an owner, and are listed under Needs attention. */
export function HolderDeleteLine({
  holder,
  depotCount,
  origin,
}: {
  holder: Pick<AccountHolder, "id" | "name">;
  depotCount: number;
  origin: Origin;
}) {
  const t = useTranslations("Accounts");
  const th = useTranslations("AccountHolders");
  const api = useApiClient();
  const line = t("deletePersonLine", { name: holder.name, count: depotCount });
  return (
    <DeleteLine
      text={line}
      buttonLabel={t("deletePerson", { name: holder.name })}
      title={th("deleteTitle", { name: holder.name })}
      subject={holder.name}
      description={line}
      // No refresh here: it would re-render this (now deleted) person's page as a 404 and win
      // over the navigation to Accounts, which renders fresh anyway.
      onDelete={() => api.deleteAccountHolder(holder.id)}
      doneMessage={t("personDeleted")}
      landingHref={withOrigin("/accounts", origin)}
    />
  );
}

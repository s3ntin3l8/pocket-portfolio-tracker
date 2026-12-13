"use client";

import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { AccountHolder } from "@portfolio/api-client";
import { SettingsColumns, SettingsFrame } from "@/components/settings-frame/settings-frame";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { PortfolioSyncWatcher } from "@/components/portfolio-sync-watcher";
import type { AccountsModel } from "@/lib/accounts/model";
import { formatNetWorth } from "@/lib/utils";
import { AccountsHeader } from "./accounts-header";
import { AttentionStrip, HouseholdBox, PeopleBox, type OpenSheet } from "./accounts-overview";
import { AddDepotDialog, AddPersonDialog, AssignOwnerDialog } from "./accounts-dialogs";

const SHEET_KEYS = ["sheet", "person", "depot"] as const;

/**
 * Writes the open dialog into the URL (`?sheet=add-person|add-depot|assign`, with `person=` /
 * `depot=` ids), shallow, without a history entry: the URL is the view state, so a dialog can be
 * linked to and drawn by the visual check. Ids only.
 */
function writeSheet(next: Partial<Record<(typeof SHEET_KEYS)[number], string | null>>) {
  const url = new URL(window.location.href);
  for (const key of SHEET_KEYS) {
    const value = next[key] ?? null;
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  // `null` state: Next integrates the call into its router (its own state is kept), so a
  // later `router.refresh()` keeps this URL instead of restoring the previous one.
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export function AccountsPageView({
  model,
  holders,
  currency,
  fxMissingCurrencies,
  origin,
  syncing,
}: {
  model: AccountsModel;
  holders: Pick<AccountHolder, "id" | "name" | "type" | "birthYear">[];
  /** The display currency of every value, or null when the valuation failed. */
  currency: string | null;
  fxMissingCurrencies: string[];
  origin: "settings" | null;
  /** A broker sync in flight: the list refreshes when it ends. */
  syncing?: { tr: boolean; ibkr: boolean };
}) {
  const t = useTranslations("Accounts");
  const locale = useLocale();
  const params = useSearchParams();
  // The open dialog is this component's state, mirrored into the URL (so a link or a reload
  // draws it). The URL is read on arrival and again whenever another writer changes it while
  // the page is open (the "+" menu's New depot on this page); our own writes match the state.
  const fromUrl = {
    sheet: params.get("sheet"),
    person: params.get("person"),
    depot: params.get("depot"),
  };
  const urlKey = `${fromUrl.sheet}|${fromUrl.person}|${fromUrl.depot}`;
  const [open, setOpen] = useState(() => fromUrl);
  const [seenUrl, setSeenUrl] = useState(urlKey);
  if (urlKey !== seenUrl) {
    setSeenUrl(urlKey);
    if (fromUrl.sheet) setOpen(fromUrl);
  }
  const { sheet, person: personParam, depot: depotParam } = open;

  const openSheet = useCallback<OpenSheet>((next, extra) => {
    const state = { sheet: next, person: extra?.person ?? null, depot: extra?.depot ?? null };
    setOpen(state);
    writeSheet(state);
  }, []);
  const close = useCallback((isOpen: boolean) => {
    if (isOpen) return;
    setOpen({ sheet: null, person: null, depot: null });
    writeSheet({});
  }, []);

  const depotCount =
    model.people.reduce((n, p) => n + p.depots.length, 0) + model.unassigned.length;
  const assignDepot =
    model.unassigned.find((r) => r.portfolio.id === depotParam)?.portfolio ?? null;
  const backHref = origin === "settings" ? "/settings" : "/holdings";
  const backPlace = origin === "settings" ? t("backSettings") : t("backHoldings");

  return (
    <SettingsFrame
      header={
        <AccountsHeader
          backHref={backHref}
          backLabel={t("backTo", { place: backPlace })}
          eyebrow={backPlace}
          title={t("title")}
          subtitle={t("subtitle", { people: holders.length, depots: depotCount })}
          figure={
            currency && model.householdTotal !== null
              ? formatNetWorth(model.householdTotal, currency, locale)
              : null
          }
          figureCaption={t("householdTotal")}
          actions={
            <>
              <Button variant="outline" onClick={() => openSheet("add-person")}>
                <Plus aria-hidden />
                {t("addPerson")}
              </Button>
              <Button variant="outline" onClick={() => openSheet("add-depot")}>
                <Plus aria-hidden />
                {t("addDepot")}
              </Button>
            </>
          }
        />
      }
    >
      <FxMissingBanner currencies={fxMissingCurrencies} />
      <PortfolioSyncWatcher
        trSync={syncing?.tr ? { initialSyncing: true } : undefined}
        ibkrSync={syncing?.ibkr ? { initialSyncing: true } : undefined}
      />
      <AttentionStrip items={model.attention} origin={origin} openSheet={openSheet} />
      {holders.length === 0 && depotCount === 0 ? (
        <EmptyState
          headingLevel={2}
          icon={Users}
          title={t("emptyTitle")}
          description={t("emptyBody")}
          action={
            <Button onClick={() => openSheet("add-person")}>
              <Plus aria-hidden />
              {t("addPerson")}
            </Button>
          }
        />
      ) : (
        <SettingsColumns
          main={
            <PeopleBox model={model} currency={currency} origin={origin} openSheet={openSheet} />
          }
          side={<HouseholdBox model={model} currency={currency} />}
        />
      )}

      <AddPersonDialog open={sheet === "add-person"} onOpenChange={close} origin={origin} />
      <AddDepotDialog
        open={sheet === "add-depot"}
        onOpenChange={close}
        holders={holders}
        personId={personParam}
        defaultCurrency={currency ?? "EUR"}
        origin={origin}
      />
      <AssignOwnerDialog
        open={sheet === "assign"}
        onOpenChange={close}
        depot={assignDepot}
        holders={holders}
      />
    </SettingsFrame>
  );
}

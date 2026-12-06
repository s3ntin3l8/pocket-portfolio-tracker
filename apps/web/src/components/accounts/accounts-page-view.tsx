"use client";

import { useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { Plus, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { AccountHolder } from "@portfolio/api-client";
import { SettingsColumns, SettingsFrame } from "@/components/settings-frame/settings-frame";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { FxMissingBanner } from "@/components/fx-missing-banner";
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
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function AccountsPageView({
  model,
  holders,
  currency,
  fxMissingCurrencies,
  origin,
}: {
  model: AccountsModel;
  holders: Pick<AccountHolder, "id" | "name" | "type" | "birthYear">[];
  /** The display currency of every value, or null when the valuation failed. */
  currency: string | null;
  fxMissingCurrencies: string[];
  origin: "settings" | null;
}) {
  const t = useTranslations("Accounts");
  const locale = useLocale();
  const params = useSearchParams();
  const sheet = params.get("sheet");
  const personParam = params.get("person");
  const depotParam = params.get("depot");

  const openSheet = useCallback<OpenSheet>((next, extra) => {
    writeSheet({ sheet: next, person: extra?.person ?? null, depot: extra?.depot ?? null });
  }, []);
  const close = useCallback((open: boolean) => {
    if (!open) writeSheet({});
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
      <AttentionStrip items={model.attention} origin={origin} openSheet={openSheet} />
      {holders.length === 0 && depotCount === 0 ? (
        <EmptyState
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

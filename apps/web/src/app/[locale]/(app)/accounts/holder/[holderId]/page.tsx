import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DataState } from "@/components/data-state";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { SettingsColumns, SettingsFrame } from "@/components/settings-frame/settings-frame";
import { AccountsHeader, Monogram } from "@/components/accounts/accounts-header";
import { holderTypeKey } from "@/components/accounts/format";
import {
  HolderDeleteLine,
  HolderDetailsBox,
  HolderFsaBox,
  HolderTaxProfile,
} from "@/components/accounts/holder-sections";
import { accountsOrigin, buildAccountsModel, withOrigin } from "@/lib/accounts/model";
import { retryAfterOf } from "@/lib/data-status";
import { loadAccounts } from "@/lib/server-api";
import { formatNetWorth } from "@/lib/utils";

/**
 * A person's page: the Freistellungsauftrag spread across their depots (the lead), the German
 * tax profile, their name, type and birth year in the side column, and delete. Linkable (the Tax
 * page's FSA warning and Accounts' "Fix" point here), which is why it is a page, not a sheet.
 */
export default async function HolderPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; holderId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale, holderId } = await params;
  setRequestLocale(locale);
  const origin = accountsOrigin((await searchParams).from);
  const t = await getTranslations("Accounts");
  const tf = await getTranslations("PortfolioForm");
  const data = await loadAccounts();
  if (data.status !== "ok")
    return <DataState status={data.status} retryAfter={retryAfterOf(data)} />;

  const model = buildAccountsModel(data);
  const person = model.people.find((p) => p.holder.id === holderId);
  if (!person) notFound();
  const h = person.holder;
  const type = tf(holderTypeKey(h.type));
  const count = person.depots.length;

  return (
    <SettingsFrame
      header={
        <AccountsHeader
          backHref={withOrigin("/accounts", origin)}
          backLabel={t("backTo", { place: t("backAccounts") })}
          eyebrow={t("backAccounts")}
          lead={<Monogram name={h.name} />}
          title={h.name}
          subtitle={
            h.type === "child" && h.birthYear != null
              ? t("personMetaChild", { type, year: h.birthYear, count })
              : t("personMeta", { type, count })
          }
          figure={
            person.total !== null && data.displayCurrency
              ? formatNetWorth(person.total, data.displayCurrency, locale)
              : null
          }
          figureCaption={t("acrossDepots", { count })}
        />
      }
    >
      <FxMissingBanner currencies={data.fxMissingCurrencies} />
      <SettingsColumns
        main={
          <>
            <HolderFsaBox
              allocation={person.fsa}
              depots={person.depots}
              year={new Date().getFullYear()}
              origin={origin}
            />
            {/* Phones and tablets: name and type come before the tax profile (the side column
                stacks under the main one there, so it is drawn here and hidden from 1200px). */}
            <HolderDetailsBox key={`${h.id}-stacked`} holder={h} className="desk:hidden" />
            <HolderTaxProfile key={h.id} holder={h} />
          </>
        }
        side={<HolderDetailsBox key={h.id} holder={h} className="max-desk:hidden" />}
      />
      <HolderDeleteLine holder={h} depotCount={count} origin={origin} />
    </SettingsFrame>
  );
}

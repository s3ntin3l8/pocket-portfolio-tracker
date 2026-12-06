import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DataState } from "@/components/data-state";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { DepotCode } from "@/components/depot-code";
import { SettingsColumns, SettingsFrame } from "@/components/settings-frame/settings-frame";
import { AccountsHeader } from "@/components/accounts/accounts-header";
import {
  DepotAccounting,
  DepotAllowanceBox,
  DepotConnection,
  DepotDeleteLine,
  DepotDetails,
} from "@/components/accounts/depot-sections";
import { accountsOrigin, buildAccountsModel, withOrigin } from "@/lib/accounts/model";
import { resolveBrokerage } from "@/lib/brokerages";
import { countryName } from "@/lib/country-name";
import { retryAfterOf } from "@/lib/data-status";
import { loadAccounts } from "@/lib/server-api";
import { formatNetWorth } from "@/lib/utils";

/**
 * A depot's own settings: its broker connection (all states, the existing flows), accounting,
 * details and delete; the side column holds the owner's allowance with a link to spread it.
 */
export default async function DepotPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; portfolioId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale, portfolioId } = await params;
  setRequestLocale(locale);
  const origin = accountsOrigin((await searchParams).from);
  const t = await getTranslations("Accounts");
  const tDepot = await getTranslations("DepotCode");
  const data = await loadAccounts();
  if (data.status !== "ok")
    return <DataState status={data.status} retryAfter={retryAfterOf(data)} />;

  const portfolio = data.portfolios.find((p) => p.id === portfolioId);
  if (!portfolio) notFound();
  const model = buildAccountsModel(data);
  const person = model.people.find((p) => p.holder.id === portfolio.accountHolderId) ?? null;
  const row =
    person?.depots.find((d) => d.portfolio.id === portfolio.id) ??
    model.unassigned.find((d) => d.portfolio.id === portfolio.id)!;
  const key = resolveBrokerage(portfolio.brokerage ?? "")?.key;
  const hasConnection = key === "trade-republic" || key === "interactive-brokers";
  const value =
    row.value !== null && data.displayCurrency
      ? formatNetWorth(row.value, data.displayCurrency, locale)
      : null;
  const country = portfolio.country ? countryName(portfolio.country, locale) : tDepot("noCountry");

  return (
    <SettingsFrame
      header={
        <AccountsHeader
          backHref={withOrigin("/accounts", origin)}
          backLabel={t("backTo", { place: t("backAccounts") })}
          eyebrow={t("backAccounts")}
          lead={
            portfolio.brokerage ? (
              <BrokerageIcon brokerage={portfolio.brokerage} decorative className="size-11" />
            ) : undefined
          }
          title={portfolio.name}
          subtitle={
            <span className="flex min-w-0 items-center gap-2">
              <DepotCode code={row.code} />
              <span className="truncate">
                {portfolio.accountHolder ?? tDepot("noOwner")} · {country}
              </span>
            </span>
          }
          figure={value}
          figureCaption={t("transactions", { count: portfolio.transactionCount ?? 0 })}
        />
      }
    >
      <FxMissingBanner currencies={data.fxMissingCurrencies} />
      <SettingsColumns
        main={
          <>
            {hasConnection && (
              <DepotConnection portfolio={portfolio} initialTr={data.tr} initialIbkr={data.ibkr} />
            )}
            <DepotAccounting
              portfolio={portfolio}
              showFsa={data.taxRegime === "DE"}
              lead={!hasConnection}
            />
            <DepotDetails
              portfolio={portfolio}
              holders={data.holders.map(({ id, name }) => ({ id, name }))}
            />
          </>
        }
        side={
          <DepotAllowanceBox
            holder={person ? { id: person.holder.id, name: person.holder.name } : null}
            allocation={person?.fsa ?? null}
            portfolioId={portfolio.id}
            origin={origin}
          />
        }
      />
      <DepotDeleteLine portfolio={portfolio} origin={origin} />
    </SettingsFrame>
  );
}

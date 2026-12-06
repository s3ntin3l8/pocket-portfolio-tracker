import { setRequestLocale } from "next-intl/server";
import { DataState } from "@/components/data-state";
import { AccountsPageView } from "@/components/accounts/accounts-page-view";
import { accountsOrigin, buildAccountsModel } from "@/lib/accounts/model";
import { retryAfterOf } from "@/lib/data-status";
import { loadAccounts } from "@/lib/server-api";

/**
 * Accounts: the household's people and their depots, what needs attention, and the way to add
 * either. Not a top-nav item; reached from the scope switcher, Holdings and Settings. Back goes
 * to Holdings, or to Settings with `?from=settings`.
 */
export default async function AccountsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const origin = accountsOrigin((await searchParams).from);
  const data = await loadAccounts();
  if (data.status !== "ok")
    return <DataState status={data.status} retryAfter={retryAfterOf(data)} />;

  const model = buildAccountsModel(data);
  return (
    <AccountsPageView
      model={model}
      holders={data.holders.map(({ id, name, type, birthYear }) => ({ id, name, type, birthYear }))}
      currency={data.displayCurrency}
      fxMissingCurrencies={data.fxMissingCurrencies}
      origin={origin}
      syncing={{
        tr: Boolean(data.tr?.syncing && data.tr.status === "connected"),
        ibkr: Boolean(data.ibkr?.syncing && data.ibkr.status === "connected"),
      }}
    />
  );
}
